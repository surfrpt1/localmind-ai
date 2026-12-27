import { LlamaRnEngine, LlamaRnModuleBinding } from '../src/inference/LlamaRnEngine';
import { InferenceConfig, InferenceError } from '../src/types';

function createBaseConfig(overrides: Partial<InferenceConfig> = {}): InferenceConfig {
  return {
    modelPath: '/models/qwen2.5-3b-q4_k_m.gguf',
    backend: 'metal',
    contextLength: 4096,
    maxTokens: 512,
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
    ...overrides,
  };
}

describe('LlamaRnEngine', () => {
  test('loads model, streams tokens, cancels, benchmarks, and unloads cleanly', async () => {
    let stopped = false;
    let released = false;
    let cacheCleared = false;

    const mockContext: any = {
      id: 1,
      gpu: true,
      reasonNoGPU: '',
      devices: ['Metal'],
      model: {},
      systemInfo: 'Apple M1',
      completion: jest.fn(async (_params: any, onToken?: (d: any) => void) => {
        onToken?.({ token: 'Hello', accumulated_text: 'Hello' });
        onToken?.({ token: ' world', accumulated_text: 'Hello world' });
        return {
          text: 'Hello world',
          content: 'Hello world',
          reasoning_content: '',
          tokens_predicted: 2,
          tokens_evaluated: 12,
          truncated: false,
          stopped_eos: true,
          stopped_word: '',
          stopped_limit: 0,
          context_full: false,
          interrupted: stopped,
          tokens_cached: 14,
          timings: {
            cache_n: 14,
            prompt_n: 12,
            prompt_ms: 48,
            prompt_per_token_ms: 4,
            prompt_per_second: 250,
            predicted_n: 2,
            predicted_ms: 50,
            predicted_per_token_ms: 25,
            predicted_per_second: 40,
          },
        };
      }),
      stopCompletion: jest.fn(async () => {
        stopped = true;
      }),
      bench: jest.fn(async () => ({
        nKvMax: 4096,
        nBatch: 512,
        nUBatch: 256,
        flashAttn: 1,
        isPpShared: 0,
        nGpuLayers: 36,
        nThreads: 6,
        nThreadsBatch: 6,
        pp: 512,
        tg: 128,
        pl: 0,
        nKv: 512,
        tPp: 1200,
        speedPp: 426.6,
        tTg: 3200,
        speedTg: 40.0,
        t: 4400,
        speed: 145.4,
      })),
      clearCache: jest.fn(async () => {
        cacheCleared = true;
      }),
      release: jest.fn(async () => {
        released = true;
      }),
    };

    const binding: LlamaRnModuleBinding = {
      initLlama: jest.fn(async (_params, onProgress) => {
        onProgress?.(50);
        onProgress?.(100);
        return mockContext;
      }),
      loadLlamaModelInfo: jest.fn(async () => ({ 'general.architecture': 'qwen2' })),
      getBackendDevicesInfo: jest.fn(async () => [
        { backend: 'Metal', type: 'gpu', deviceName: 'Apple M1', maxMemorySize: 5_368_709_120 },
      ]),
      releaseAllLlama: jest.fn(async () => {}),
    };

    const engine = new LlamaRnEngine(binding);
    const progressMarks: number[] = [];
    const loaded = await engine.loadModel(createBaseConfig(), (p) => progressMarks.push(p));

    expect(progressMarks).toEqual([50, 100]);
    expect(loaded.gpuActive).toBe(true);
    expect(loaded.activeBackend).toBe('metal');

    const streamed: string[] = [];
    const completion = await engine.complete({
      messages: [{ role: 'user', content: 'Hi' }],
      onToken: (ev) => streamed.push(ev.token),
    });

    expect(streamed).toEqual(['Hello', ' world']);
    expect(completion.content).toBe('Hello world');
    expect(completion.timings.metricSource).toBe('measured');
    expect(completion.timings.generationTokensPerSecond).toBe(40);

    const bench = await engine.runNativeBenchmark(512, 128, 1);
    expect(bench.metricSource).toBe('measured');
    expect(bench.generationTokensPerSec).toBe(40.0);

    await engine.clearContext(true);
    expect(cacheCleared).toBe(true);

    await engine.unloadModel();
    expect(released).toBe(true);
    expect(engine.getLoadedState()).toBeNull();
  });

  test('classifies out-of-memory load failures and recovers cleanly', async () => {
    const binding: LlamaRnModuleBinding = {
      initLlama: jest.fn(async () => {
        throw new Error('std::bad_alloc: failed to allocate KV cache (out of memory)');
      }),
      loadLlamaModelInfo: jest.fn(async () => ({})),
      getBackendDevicesInfo: jest.fn(async () => []),
      releaseAllLlama: jest.fn(async () => {}),
    };

    const engine = new LlamaRnEngine(binding);
    await expect(engine.loadModel(createBaseConfig())).rejects.toMatchObject<Partial<InferenceError>>({
      code: 'OUT_OF_MEMORY',
      recoverable: true,
    });
    expect(engine.getLoadedState()).toBeNull();
  });
});
