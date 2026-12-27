import { DeviceProfiler } from '../hardware/DeviceProfiler';
import { IInferenceEngine } from '../inference/InferenceEngine';
import {
  BenchmarkRecord,
  DeviceProfile,
  InferenceConfig,
  InstalledModel,
} from '../types';
import { STANDARDIZED_EVAL_PROMPTS } from './BenchmarkPrompts';

export interface BenchmarkRunOptions {
  promptTokens?: number;
  genTokens?: number;
  repetitions?: number;
  includeQualityPrompts?: boolean;
  onStatusChange?: (status: string) => void;
}

export interface QuantizationComparisonRow {
  modelName: string;
  quantization: string;
  backend: string;
  loadTimeMs: number;
  promptTokensPerSec: number;
  generationTokensPerSec: number;
  peakMemoryBytes: number | null;
  contextLength: number;
  contextStabilityPassed: boolean;
}

/**
 * Repeatable on-device benchmarking engine.
 * Every recorded number is directly measured via llama.rn native timings and OS memory probes.
 * Never fabricates or estimates tokens-per-second figures.
 */
export class BenchmarkRunner {
  constructor(
    private readonly engine: IInferenceEngine,
    private readonly profiler: DeviceProfiler,
  ) {}

  async runBenchmark(
    model: InstalledModel,
    device: DeviceProfile,
    config: InferenceConfig,
    options: BenchmarkRunOptions = {},
  ): Promise<BenchmarkRecord> {
    const pp = options.promptTokens ?? 256;
    const tg = options.genTokens ?? 128;
    const nr = options.repetitions ?? 1;

    options.onStatusChange?.(`Loading ${model.name} (${model.quantization})...`);
    const loaded = await this.engine.loadModel(config);

    const postLoadMem = await this.profiler.captureMemorySnapshot();
    let peakMemoryBytes = postLoadMem.rssBytes;

    options.onStatusChange?.(`Running llama.cpp micro-benchmark (pp=${pp}, tg=${tg})...`);
    const nativeBench = await this.engine.runNativeBenchmark(pp, tg, nr);

    const postBenchMem = await this.profiler.captureMemorySnapshot();
    if (postBenchMem.rssBytes !== null) {
      peakMemoryBytes =
        peakMemoryBytes !== null
          ? Math.max(peakMemoryBytes, postBenchMem.rssBytes)
          : postBenchMem.rssBytes;
    }

    let contextStabilityPassed = true;
    const qualityOutputs: BenchmarkRecord['qualityOutputs'] = [];

    if (options.includeQualityPrompts) {
      for (const evalItem of STANDARDIZED_EVAL_PROMPTS) {
        options.onStatusChange?.(`Evaluating quality prompt: ${evalItem.title}...`);
        await this.engine.clearContext(false);
        const result = await this.engine.complete({
          messages: [{ role: 'user', content: evalItem.prompt }],
          maxTokens: evalItem.maxTokens,
          temperature: 0.2,
        });
        if (result.contextFull) {
          contextStabilityPassed = false;
        }
        qualityOutputs.push({
          promptId: evalItem.id,
          category: evalItem.category,
          promptText: evalItem.prompt,
          responseText: result.content,
          generationTokensPerSec: result.timings.generationTokensPerSecond,
        });

        const snap = await this.profiler.captureMemorySnapshot();
        if (snap.rssBytes !== null) {
          peakMemoryBytes =
            peakMemoryBytes !== null ? Math.max(peakMemoryBytes, snap.rssBytes) : snap.rssBytes;
        }
      }
    }

    const backendUtilizationNote = loaded.gpuActive
      ? `${loaded.activeBackend} active (${nativeBench.gpuLayers}/${model.metadata.layerCount} layers offloaded)`
      : `${loaded.activeBackend} CPU-only (${loaded.reasonNoGpu ?? 'GPU offload disabled'})`;

    return {
      id: `bench-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      deviceProfileId: device.profileId,
      deviceModel: device.deviceModel,
      modelId: model.id,
      modelName: model.name,
      quantization: model.quantization,
      backend: loaded.activeBackend,
      contextLength: config.contextLength,
      gpuLayers: nativeBench.gpuLayers,
      threads: nativeBench.threads,
      metricSource: 'measured',
      loadTimeMs: loaded.loadTimeMs,
      promptProcessingTokensPerSec: Number(nativeBench.promptTokensPerSec.toFixed(2)),
      generationTokensPerSec: Number(nativeBench.generationTokensPerSec.toFixed(2)),
      peakMemoryBytes,
      backendUtilizationNote,
      contextStabilityPassed,
      qualityOutputs: qualityOutputs.length > 0 ? qualityOutputs : undefined,
    };
  }

  /**
   * Compares measured benchmark records across different quantizations or models
   * on the same device, sorted by measured generation speed descending.
   */
  static compareRecords(records: BenchmarkRecord[]): QuantizationComparisonRow[] {
    return [...records]
      .sort((a, b) => b.generationTokensPerSec - a.generationTokensPerSec)
      .map((r) => ({
        modelName: r.modelName,
        quantization: r.quantization,
        backend: r.backend,
        loadTimeMs: r.loadTimeMs,
        promptTokensPerSec: r.promptProcessingTokensPerSec,
        generationTokensPerSec: r.generationTokensPerSec,
        peakMemoryBytes: r.peakMemoryBytes,
        contextLength: r.contextLength,
        contextStabilityPassed: r.contextStabilityPassed,
      }));
  }
}
