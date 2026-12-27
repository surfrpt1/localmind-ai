import { BenchmarkRunner } from '../src/benchmark/BenchmarkRunner';
import { DeviceProfiler } from '../src/hardware/DeviceProfiler';
import { LlamaRnEngine, LlamaRnModuleBinding } from '../src/inference/LlamaRnEngine';
import { InstalledModel } from '../src/types';

const GIB = 1024 * 1024 * 1024;

describe('BenchmarkRunner', () => {
  test('measures load time, native pp/tg speed, peak RAM, and compares quantizations', async () => {
    const mockCtx: any = {
      id: 1,
      gpu: true,
      reasonNoGPU: '',
      devices: ['Metal'],
      model: {},
      systemInfo: 'Apple M1',
      bench: jest.fn(async () => ({
        nKvMax: 4096,
        nBatch: 512,
        nUBatch: 256,
        flashAttn: 1,
        isPpShared: 0,
        nGpuLayers: 36,
        nThreads: 6,
        nThreadsBatch: 6,
        pp: 256,
        tg: 128,
        pl: 0,
        nKv: 256,
        tPp: 610,
        speedPp: 419.67,
        tTg: 2950,
        speedTg: 43.39,
        t: 3560,
        speed: 107.8,
      })),
      clearCache: jest.fn(async () => {}),
      completion: jest.fn(async () => ({
        text: 'Answer',
        content: 'Answer',
        reasoning_content: '',
        tokens_predicted: 20,
        tokens_evaluated: 30,
        truncated: false,
        stopped_eos: true,
        stopped_word: '',
        stopped_limit: 0,
        context_full: false,
        interrupted: false,
        tokens_cached: 50,
        timings: {
          cache_n: 50,
          prompt_n: 30,
          prompt_ms: 80,
          prompt_per_token_ms: 2.6,
          prompt_per_second: 375,
          predicted_n: 20,
          predicted_ms: 480,
          predicted_per_token_ms: 24,
          predicted_per_second: 41.6,
        },
      })),
      stopCompletion: jest.fn(async () => {}),
      release: jest.fn(async () => {}),
    };

    const binding: LlamaRnModuleBinding = {
      initLlama: jest.fn(async () => mockCtx),
      loadLlamaModelInfo: jest.fn(async () => ({})),
      getBackendDevicesInfo: jest.fn(async () => [
        { backend: 'Metal', type: 'gpu', deviceName: 'Apple M1', maxMemorySize: 5.5 * GIB },
      ]),
      releaseAllLlama: jest.fn(async () => {}),
    };

    const profiler = new DeviceProfiler({
      collectFacts: async () => ({
        platform: 'ios',
        osVersion: '18.2',
        manufacturer: 'Apple',
        deviceModel: 'iPad Air (5th generation)',
        deviceId: 'iPad13,16',
        chipset: 'Apple M1',
        cpuArchitecture: 'arm64',
        cpuCoreCount: 8,
        cpuCapabilities: ['neon', 'fp16'],
        gpuName: 'Apple M1',
        totalRamBytes: 8 * GIB,
        usedRamBytes: 2.4 * GIB,
        availableStorageBytes: 100 * GIB,
        isTablet: true,
      }),
      queryRuntimeBackends: async () => [
        { backend: 'Metal', type: 'gpu', deviceName: 'Apple M1', maxMemoryBytes: 5.5 * GIB },
      ],
      captureMemorySnapshot: async () => ({
        metricSource: 'measured',
        rssBytes: 4.1 * GIB,
        availableRamBytes: 3.9 * GIB,
        capturedAt: new Date().toISOString(),
      }),
    });

    const engine = new LlamaRnEngine(binding);
    const device = await profiler.profileDevice();
    const runner = new BenchmarkRunner(engine, profiler);

    const model: InstalledModel = {
      id: 'qwen-3b-q4',
      name: 'Qwen2.5-3B-Instruct',
      family: 'qwen2',
      filePath: '/models/qwen-3b-q4_k_m.gguf',
      fileSizeBytes: 1.93 * GIB,
      quantization: 'Q4_K_M',
      source: 'local_import',
      importedAt: '2026-12-27T00:00:00Z',
      metadata: {
        version: 3,
        tensorCount: 434,
        architecture: 'qwen2',
        modelName: 'Qwen2.5-3B-Instruct',
        fileSizeBytes: 1.93 * GIB,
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

    const rec = await runner.runBenchmark(
      model,
      device,
      {
        modelPath: model.filePath,
        backend: 'metal',
        contextLength: 4096,
        maxTokens: 256,
        gpuLayers: 36,
        threads: 6,
        batchSize: 512,
        microBatchSize: 256,
        kvCacheTypeK: 'q8_0',
        kvCacheTypeV: 'q8_0',
        flashAttention: 'on',
        useMmap: true,
        useMlock: false,
        ctxShift: true,
        temperature: 0.7,
        topK: 40,
        topP: 0.9,
        minP: 0.05,
        repeatPenalty: 1.1,
      },
      { includeQualityPrompts: true },
    );

    expect(rec.metricSource).toBe('measured');
    expect(rec.generationTokensPerSec).toBe(43.39);
    expect(rec.promptProcessingTokensPerSec).toBe(419.67);
    expect(rec.peakMemoryBytes).toBe(4.1 * GIB);
    expect(rec.contextStabilityPassed).toBe(true);
    expect(rec.qualityOutputs).toHaveLength(4);

    const compared = BenchmarkRunner.compareRecords([
      rec,
      { ...rec, id: 'bench-2', quantization: 'Q8_0', generationTokensPerSec: 24.1 },
    ]);
    expect(compared[0].quantization).toBe('Q4_K_M');
    expect(compared[1].quantization).toBe('Q8_0');
  });
});
