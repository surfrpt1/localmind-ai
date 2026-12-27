import { estimateKvCacheBytes } from '../src/optimization/MemoryEstimator';
import { ModelOptimizer } from '../src/optimization/ModelOptimizer';
import { DeviceProfile, InstalledModel } from '../src/types';

const GIB = 1024 * 1024 * 1024;

const ipadAir5M1: DeviceProfile = {
  profileId: 'ios:iPad13,16:8gb',
  collectedAt: '2026-12-27T00:00:00Z',
  platform: 'ios',
  osVersion: '18.2',
  manufacturer: 'Apple',
  deviceModel: 'iPad Air (5th generation)',
  deviceId: 'iPad13,16',
  chipset: 'Apple M1',
  cpuArchitecture: 'arm64',
  cpuCoreCount: 8,
  cpuCapabilities: ['neon', 'fp16', 'dotprod', 'i8mm'],
  gpuName: 'Apple M1 8-core GPU',
  totalRamBytes: 8 * GIB,
  availableRamBytes: 5.8 * GIB,
  runtimeMemoryLimitBytes: Math.floor(8 * GIB * 0.72),
  availableStorageBytes: 120 * GIB,
  isTablet: true,
  memoryPressure: 'NORMAL',
  backends: [
    {
      id: 'metal',
      displayName: 'Apple Metal GPU',
      available: true,
      verifiedByRuntime: true,
      experimental: false,
    },
    {
      id: 'cpu_arm64_neon',
      displayName: 'ARM64 CPU',
      available: true,
      verifiedByRuntime: true,
      experimental: false,
    },
  ],
  recommendedBackend: 'metal',
};

const qwen3bQ4: InstalledModel = {
  id: 'qwen-3b-q4',
  name: 'Qwen2.5-3B-Instruct',
  family: 'qwen2',
  filePath: '/models/qwen2.5-3b-instruct-q4_k_m.gguf',
  fileSizeBytes: Math.floor(1.93 * GIB),
  quantization: 'Q4_K_M',
  source: 'huggingface',
  importedAt: '2026-12-27T00:00:00Z',
  metadata: {
    version: 3,
    tensorCount: 434,
    architecture: 'qwen2',
    modelName: 'Qwen2.5-3B-Instruct',
    fileSizeBytes: Math.floor(1.93 * GIB),
    quantization: 'Q4_K_M',
    layerCount: 36,
    embeddingLength: 2048,
    attentionHeadCount: 16,
    attentionHeadCountKv: 2,
    maxContextLength: 32768,
    isSupportedByRuntime: true,
    compatibilityNotes: [],
  },
};

const oversized14bQ8: InstalledModel = {
  id: 'big-14b-q8',
  name: 'Qwen2.5-14B-Instruct',
  family: 'qwen2',
  filePath: '/models/qwen2.5-14b-q8_0.gguf',
  fileSizeBytes: Math.floor(14.8 * GIB),
  quantization: 'Q8_0',
  source: 'local_import',
  importedAt: '2026-12-27T00:00:00Z',
  metadata: {
    version: 3,
    tensorCount: 579,
    architecture: 'qwen2',
    modelName: 'Qwen2.5-14B-Instruct',
    fileSizeBytes: Math.floor(14.8 * GIB),
    quantization: 'Q8_0',
    layerCount: 48,
    embeddingLength: 5120,
    attentionHeadCount: 40,
    attentionHeadCountKv: 8,
    maxContextLength: 32768,
    isSupportedByRuntime: true,
    compatibilityNotes: [],
  },
};

describe('ModelOptimizer & MemoryEstimator', () => {
  test('computes GQA KV cache accurately and scales with cache type', () => {
    const f16Kv = estimateKvCacheBytes(qwen3bQ4.metadata, 4096, 'f16', 'f16');
    const q8Kv = estimateKvCacheBytes(qwen3bQ4.metadata, 4096, 'q8_0', 'q8_0');
    const q4Kv = estimateKvCacheBytes(qwen3bQ4.metadata, 4096, 'q4_0', 'q4_0');

    // 36 layers * 4096 ctx * 2 kv_heads * 128 head_dim * 4 bytes (f16 K+V) = 150,994,944 bytes (~144 MiB)
    expect(f16Kv).toBe(36 * 4096 * 2 * 128 * 4);
    expect(q8Kv).toBeLessThan(f16Kv);
    expect(q4Kv).toBeLessThan(q8Kv);
  });

  test('generates SAFE, BALANCED, and PERFORMANCE profiles on iPad Air 5 M1 with BALANCED recommended', () => {
    const optimizer = new ModelOptimizer();
    const plan = optimizer.generatePlan(qwen3bQ4, ipadAir5M1);

    expect(plan.compatible).toBe(true);
    expect(plan.recommendedTier).toBe('BALANCED');
    expect(plan.profiles.BALANCED.recommended).toBe(true);
    expect(plan.profiles.BALANCED.memoryEstimate.metricSource).toBe('theoretical');
    expect(plan.profiles.BALANCED.backend).toBe('metal');
    expect(plan.profiles.BALANCED.gpuLayers).toBe(36);
    expect(plan.profiles.SAFE.contextLength).toBeLessThanOrEqual(plan.profiles.BALANCED.contextLength);
    expect(plan.profiles.BALANCED.contextLength).toBeLessThanOrEqual(plan.profiles.PERFORMANCE.contextLength);
  });

  test('flags oversized model as incompatible and produces adaptive suggestion without silent downgrade', () => {
    const optimizer = new ModelOptimizer();
    const plan = optimizer.generatePlan(oversized14bQ8, ipadAir5M1);

    expect(plan.compatible).toBe(false);
    expect(plan.adaptiveSuggestion?.required).toBe(true);
    expect(plan.adaptiveSuggestion?.suggestedQuantization).toBe('Q6_K');
  });

  test('validates user custom overrides and warns before unsafe load', () => {
    const optimizer = new ModelOptimizer();
    const plan = optimizer.generatePlan(qwen3bQ4, ipadAir5M1);
    const unsafeCustom = {
      ...plan.profiles.PERFORMANCE.inferenceConfig,
      contextLength: 131072,
      kvCacheTypeK: 'f32' as const,
      kvCacheTypeV: 'f32' as const,
    };

    const check = optimizer.validateCustomConfig(qwen3bQ4, ipadAir5M1, unsafeCustom);
    expect(check.safeToLoad).toBe(false);
    expect(check.stabilityRisk).toBe('UNSAFE');
    expect(check.warning).toContain('exceed estimated safe runtime memory');
    expect(check.suggestedContextLength).toBeDefined();
  });
});
