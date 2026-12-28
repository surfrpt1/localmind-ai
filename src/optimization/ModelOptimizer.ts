import { suggestSmallerQuantization } from '../models/QuantizationCatalog';
import {
  DeviceProfile,
  FlashAttentionMode,
  InferenceBackendId,
  InferenceConfig,
  InstalledModel,
  KvCacheType,
  ModelOptimizationProfile,
  OptimizationPlan,
  OptimizationTier,
  PerformanceCategory,
  StabilityRisk,
} from '../types';
import { estimateTheoreticalMemory } from './MemoryEstimator';

const MIB = 1024 * 1024;
const CONTEXT_STEPS = [512, 1024, 2048, 4096, 8192, 16384, 32768];

function pickContextBelowOrEqual(target: number, modelMax: number): number {
  const capped = Math.min(target, modelMax);
  let chosen = CONTEXT_STEPS[0];
  for (const step of CONTEXT_STEPS) {
    if (step <= capped) chosen = step;
  }
  return chosen;
}

function classifyStabilityRisk(
  headroomBytes: number,
  memoryPressure: DeviceProfile['memoryPressure'],
): StabilityRisk {
  if (headroomBytes < 0) return 'UNSAFE';
  if (memoryPressure === 'CRITICAL' || headroomBytes < 250 * MIB) return 'HIGH';
  if (memoryPressure === 'HIGH' || headroomBytes < 650 * MIB) return 'MODERATE';
  return 'LOW';
}

function pickOptimalThreads(device: DeviceProfile, tier: OptimizationTier): number {
  const cores = device.cpuCoreCount;
  if (cores === null || cores <= 0) {
    // Conservative fallback when OS does not expose logical core count
    return tier === 'SAFE' ? 2 : tier === 'BALANCED' ? 4 : 6;
  }
  if (tier === 'SAFE') {
    return Math.max(2, Math.min(4, Math.floor(cores * 0.5)));
  }
  if (tier === 'BALANCED') {
    return Math.max(2, Math.min(6, Math.floor(cores * 0.65)));
  }
  return Math.max(2, Math.min(8, Math.max(cores - 1, Math.floor(cores * 0.8))));
}

function resolveGpuLayers(
  device: DeviceProfile,
  backend: InferenceBackendId,
  totalLayers: number,
  tier: OptimizationTier,
  weightsFitComfortably: boolean,
): number {
  if (backend === 'cpu_arm64_neon' || backend === 'cpu_generic') {
    return 0;
  }
  if (tier === 'SAFE') {
    if (backend === 'metal') {
      return weightsFitComfortably ? Math.floor(totalLayers * 0.75) : Math.floor(totalLayers * 0.4);
    }
    return weightsFitComfortably ? Math.floor(totalLayers * 0.5) : 0;
  }
  if (tier === 'BALANCED') {
    return weightsFitComfortably ? totalLayers : Math.floor(totalLayers * 0.65);
  }
  // PERFORMANCE
  return totalLayers;
}

/**
 * Balanced Model Optimization Engine.
 * Dynamically generates SAFE, BALANCED, and PERFORMANCE configurations for any
 * GGUF model on any profiled device. Never invents tok/s predictions and never
 * silently downgrades quality/context without surfacing an explicit adaptive suggestion.
 */
export class ModelOptimizer {
  generatePlan(model: InstalledModel, device: DeviceProfile): OptimizationPlan {
    const meta = model.metadata;
    const generatedAt = new Date().toISOString();

    if (!meta.isSupportedByRuntime) {
      const dummy = this.buildProfile(model, device, 'SAFE', false);
      return {
        modelId: model.id,
        deviceProfileId: device.profileId,
        generatedAt,
        compatible: false,
        canAutoLoad: false,
        incompatibilityReason:
          meta.compatibilityNotes[0] ??
          `Architecture "${meta.architecture}" is not supported by the current llama.rn runtime.`,
        recommendedTier: 'SAFE',
        profiles: {
          SAFE: dummy,
          BALANCED: this.buildProfile(model, device, 'BALANCED', false),
          PERFORMANCE: this.buildProfile(model, device, 'PERFORMANCE', false),
        },
      };
    }

    const safe = this.buildProfile(model, device, 'SAFE', false);
    const balanced = this.buildProfile(model, device, 'BALANCED', false);
    const performance = this.buildProfile(model, device, 'PERFORMANCE', false);

    // Choose the best practical default tier
    const recommendedTier: OptimizationTier =
      !balanced.memoryEstimate.fitsWithinRuntimeCeiling || balanced.stabilityRisk === 'HIGH'
        ? 'SAFE'
        : 'BALANCED';

    safe.recommended = recommendedTier === 'SAFE';
    balanced.recommended = recommendedTier === 'BALANCED';
    performance.recommended = false;

    const compatible =
      safe.memoryEstimate.fitsWithinRuntimeCeiling ||
      balanced.memoryEstimate.fitsWithinRuntimeCeiling;

    let adaptiveSuggestion: OptimizationPlan['adaptiveSuggestion'];
    if (!safe.memoryEstimate.fitsWithinRuntimeCeiling) {
      const smallerCtx = this.findLargestFittingContext(model, device, safe.backend, 'f16');
      const smallerQuant = suggestSmallerQuantization(model.quantization);
      adaptiveSuggestion = {
        required: true,
        reason:
          'This model exceeds safe runtime memory headroom on your device even in SAFE mode. Reduce context length or select a smaller quantization before loading.',
        suggestedContextLength: smallerCtx ?? undefined,
        suggestedQuantization: smallerQuant,
      };
    }

    const recommendedProfile = recommendedTier === 'SAFE' ? safe : balanced;
    const canAutoLoad =
      compatible &&
      recommendedProfile.memoryEstimate.fitsWithinRuntimeCeiling &&
      recommendedProfile.stabilityRisk !== 'UNSAFE';

    const footprintGiB = (safe.memoryEstimate.totalModelFootprintBytes / 1024 ** 3).toFixed(2);
    const ceilingGiB = (device.runtimeMemoryLimitBytes / 1024 ** 3).toFixed(2);

    return {
      modelId: model.id,
      deviceProfileId: device.profileId,
      generatedAt,
      compatible,
      canAutoLoad,
      incompatibilityReason: compatible
        ? undefined
        : `Model requires ~${footprintGiB} GiB (theoretical) in SAFE mode, exceeding this device's ~${ceilingGiB} GiB safe runtime ceiling.`,
      recommendedTier,
      profiles: {
        SAFE: safe,
        BALANCED: balanced,
        PERFORMANCE: performance,
      },
      adaptiveSuggestion,
    };
  }

  /**
   * Pre-load safety validator for user-overridden custom configurations.
   * Never mutates the user's config silently; returns a warning and concrete suggestion
   * so the UI can notify the user before attempting an unsafe load.
   */
  validateCustomConfig(
    model: InstalledModel,
    device: DeviceProfile,
    customConfig: InferenceConfig,
  ): {
    safeToLoad: boolean;
    stabilityRisk: StabilityRisk;
    memoryEstimate: ReturnType<typeof estimateTheoreticalMemory>;
    warning?: string;
    suggestedContextLength?: number;
    suggestedQuantization?: InstalledModel['quantization'];
  } {
    const memoryEstimate = estimateTheoreticalMemory({
      device,
      metadata: model.metadata,
      contextLength: customConfig.contextLength,
      batchSize: customConfig.batchSize,
      gpuLayers: customConfig.gpuLayers,
      backend: customConfig.backend,
      kvCacheTypeK: customConfig.kvCacheTypeK,
      kvCacheTypeV: customConfig.kvCacheTypeV,
      useMmap: customConfig.useMmap,
    });

    const stabilityRisk = classifyStabilityRisk(
      memoryEstimate.remainingHeadroomBytes,
      device.memoryPressure,
    );

    if (!memoryEstimate.fitsWithinRuntimeCeiling) {
      const suggestedContextLength = this.findLargestFittingContext(
        model,
        device,
        customConfig.backend,
        customConfig.kvCacheTypeK,
      );
      return {
        safeToLoad: false,
        stabilityRisk: 'UNSAFE',
        memoryEstimate,
        warning:
          'Selected context and offload settings exceed estimated safe runtime memory. Loading may trigger an OS out-of-memory termination.',
        suggestedContextLength: suggestedContextLength ?? undefined,
        suggestedQuantization: suggestSmallerQuantization(model.quantization),
      };
    }

    return {
      safeToLoad: true,
      stabilityRisk,
      memoryEstimate,
      warning:
        stabilityRisk === 'HIGH'
          ? 'Memory headroom is tight (<250 MiB theoretical). Close background apps or lower context length for better stability.'
          : undefined,
    };
  }

  private findLargestFittingContext(
    model: InstalledModel,
    device: DeviceProfile,
    backend: InferenceBackendId,
    kvType: KvCacheType,
  ): number | null {
    for (let i = CONTEXT_STEPS.length - 1; i >= 0; i--) {
      const ctx = CONTEXT_STEPS[i];
      if (ctx > model.metadata.maxContextLength) continue;
      const est = estimateTheoreticalMemory({
        device,
        metadata: model.metadata,
        contextLength: ctx,
        batchSize: 256,
        gpuLayers: 0,
        backend,
        kvCacheTypeK: kvType,
        kvCacheTypeV: kvType,
        useMmap: true,
      });
      if (est.fitsWithinRuntimeCeiling) {
        return ctx;
      }
    }
    return null;
  }

  private buildProfile(
    model: InstalledModel,
    device: DeviceProfile,
    tier: OptimizationTier,
    recommended: boolean,
  ): ModelOptimizationProfile {
    const meta = model.metadata;
    const backend: InferenceBackendId =
      tier === 'SAFE' && device.recommendedBackend === 'hexagon_experimental'
        ? 'cpu_arm64_neon'
        : device.recommendedBackend;

    const weightsRatio = model.fileSizeBytes / Math.max(1, device.runtimeMemoryLimitBytes);
    const weightsFitComfortably = weightsRatio < 0.72;

    const targetCtx =
      tier === 'SAFE' ? 2048 : tier === 'BALANCED' ? 4096 : 8192;
    let contextLength = pickContextBelowOrEqual(targetCtx, meta.maxContextLength);
    // Quantized V-cache fails llama_init_from_model on several Metal/mobile architectures; remains available via Settings overrides.
    const kvCacheTypeK: KvCacheType =
      'f16';
    const kvCacheTypeV: KvCacheType =
      'f16';

    const batchSize = tier === 'SAFE' ? 256 : tier === 'BALANCED' ? 512 : 1024;
    const microBatchSize = tier === 'SAFE' ? 128 : tier === 'BALANCED' ? 256 : 512;
    const threads = pickOptimalThreads(device, tier);
    const totalLayers = meta.layerCount;
    const gpuLayers = resolveGpuLayers(
      device,
      backend,
      totalLayers,
      tier,
      weightsFitComfortably,
    );

    const usesGpu = gpuLayers > 0 && (backend === 'metal' || backend === 'opencl');
    const flashAttention: FlashAttentionMode = usesGpu
      ? tier === 'PERFORMANCE'
        ? 'on'
        : 'auto'
      : 'off';

    // Adaptive context sizing during profile synthesis (always disclosed in warnings/rationale)
    const warnings: string[] = [];
    let memoryEstimate = estimateTheoreticalMemory({
      device,
      metadata: meta,
      contextLength,
      batchSize,
      gpuLayers,
      backend,
      kvCacheTypeK,
      kvCacheTypeV,
      useMmap: true,
    });

    if (!memoryEstimate.fitsWithinRuntimeCeiling && contextLength > 1024) {
      const fitted = this.findLargestFittingContext(model, device, backend, kvCacheTypeK);
      if (fitted && fitted < contextLength) {
        warnings.push(
          `Context length automatically capped to ${fitted} tokens (from ${contextLength}) to preserve OS memory headroom.`,
        );
        contextLength = fitted;
        memoryEstimate = estimateTheoreticalMemory({
          device,
          metadata: meta,
          contextLength,
          batchSize,
          gpuLayers,
          backend,
          kvCacheTypeK,
          kvCacheTypeV,
          useMmap: true,
        });
      }
    }

    const stabilityRisk = classifyStabilityRisk(
      memoryEstimate.remainingHeadroomBytes,
      device.memoryPressure,
    );

    if (stabilityRisk === 'UNSAFE') {
      warnings.push(
        'Theoretical memory footprint exceeds safe runtime ceiling; consider a smaller quantization.',
      );
    } else if (stabilityRisk === 'HIGH') {
      warnings.push(
        'Low theoretical memory headroom; background multitasking may cause OS eviction.',
      );
    }

    const expectedPerformanceCategory: PerformanceCategory =
      tier === 'SAFE'
        ? 'CONSERVATIVE'
        : tier === 'BALANCED'
          ? usesGpu
            ? 'FAST'
            : 'BALANCED'
          : usesGpu
            ? 'MAXIMUM_SPEED'
            : 'FAST';

    const inferenceConfig: InferenceConfig = {
      modelPath: model.filePath,
      backend,
      contextLength,
      maxTokens: tier === 'SAFE' ? 512 : tier === 'BALANCED' ? 1024 : 2048,
      gpuLayers,
      threads,
      batchSize,
      microBatchSize,
      kvCacheTypeK,
      kvCacheTypeV,
      flashAttention,
      useMmap: true,
      useMlock: false,
      ctxShift: true,
      temperature: 0.7,
      topK: 40,
      topP: 0.9,
      minP: 0.05,
      repeatPenalty: 1.1,
    };

    const rationale =
      tier === 'SAFE'
        ? 'Prioritizes OS stability with conservative GPU allocation, compact FP16 KV cache, and maximum headroom.'
        : tier === 'BALANCED'
          ? 'Balances model intelligence, practical context length, and hardware acceleration with FP16 KV cache.'
          : 'Maximizes throughput with full GPU offload, FP16 KV cache, and larger prompt-processing batches when memory allows.';

    return {
      tier,
      label: tier === 'SAFE' ? 'Safe' : tier === 'BALANCED' ? 'Balanced' : 'Performance',
      recommended,
      modelSizeBytes: model.fileSizeBytes,
      quantization: model.quantization,
      backend,
      contextLength,
      gpuLayers,
      totalLayers,
      gpuOffloadPercent: Math.round((gpuLayers / Math.max(1, totalLayers)) * 100),
      threads,
      batchSize,
      microBatchSize,
      kvCacheTypeK,
      kvCacheTypeV,
      flashAttention,
      useMmap: true,
      memoryEstimate,
      expectedPerformanceCategory,
      stabilityRisk,
      rationale,
      warnings,
      inferenceConfig,
    };
  }
}
