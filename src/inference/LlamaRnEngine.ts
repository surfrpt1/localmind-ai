import type { LlamaContext, ContextParams, NativeBackendDeviceInfo } from 'llama.rn';
import {
  InferenceBackendId,
  InferenceConfig,
  InferenceError,
  ModelOptimizationProfile,
} from '../types';
import {
  CompletionRequest,
  CompletionResponse,
  IInferenceEngine,
  LoadedModelState,
  NativeBenchmarkOutput,
  RuntimeBackendDevice,
} from './InferenceEngine';
import { extractStreamChannels, splitThinkingAndContent } from './reasoningParser';

export interface LlamaRnModuleBinding {
  initLlama: (
    params: ContextParams,
    onProgress?: (progress: number) => void,
  ) => Promise<LlamaContext>;
  loadLlamaModelInfo: (model: string) => Promise<Record<string, unknown>>;
  getBackendDevicesInfo: () => Promise<NativeBackendDeviceInfo[]>;
  releaseAllLlama: () => Promise<void>;
}

function classifyNativeError(err: unknown): InferenceError {
  if (err instanceof InferenceError) {
    return err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (
    lower.includes('out of memory') ||
    lower.includes('oom') ||
    lower.includes('bad_alloc') ||
    lower.includes('failed to allocate') ||
    lower.includes('insufficient memory') ||
    lower.includes('jetsam')
  ) {
    return new InferenceError(
      'OUT_OF_MEMORY',
      `Model load or inference exceeded available device memory: ${msg}`,
      true,
      'Reduce context length, offload fewer GPU layers, or switch to the SAFE profile / a smaller quantization (e.g. Q4_K_M).',
    );
  }

  if (lower.includes('no such file') || lower.includes('not found') || lower.includes('enoent')) {
    return new InferenceError(
      'MODEL_NOT_FOUND',
      `GGUF model file could not be opened: ${msg}`,
      true,
      'Verify the GGUF file still exists in local storage or re-import it.',
    );
  }

  if (lower.includes('invalid magic') || lower.includes('corrupt') || lower.includes('gguf')) {
    return new InferenceError(
      'MODEL_CORRUPT',
      `GGUF file appears corrupted or incomplete: ${msg}`,
      true,
      'Verify the file SHA-256 checksum or re-download the model.',
    );
  }

  if (lower.includes('unknown model architecture') || lower.includes('unsupported arch')) {
    return new InferenceError(
      'UNSUPPORTED_ARCHITECTURE',
      `Model architecture is not supported by this llama.rn runtime: ${msg}`,
      false,
      'Choose a supported GGUF family (Qwen, Llama, Gemma, Mistral, Phi, DeepSeek, SmolLM).',
    );
  }

  if (lower.includes('context') && (lower.includes('full') || lower.includes('exceed'))) {
    return new InferenceError(
      'CONTEXT_EXCEEDED',
      `Prompt exceeded the configured context window: ${msg}`,
      true,
      'Start a new conversation, shorten the prompt, or increase context length in Advanced Settings.',
    );
  }

  return new InferenceError('UNKNOWN', msg, true);
}

function resolveActiveBackend(
  requested: InferenceBackendId,
  ctx: LlamaContext,
): InferenceBackendId {
  if (!ctx.gpu) {
    return requested === 'cpu_generic' ? 'cpu_generic' : 'cpu_arm64_neon';
  }
  const devicesJoined = (ctx.devices ?? []).join(' ').toLowerCase();
  if (devicesJoined.includes('metal')) return 'metal';
  if (devicesJoined.includes('opencl') || devicesJoined.includes('adreno')) return 'opencl';
  if (devicesJoined.includes('htp') || devicesJoined.includes('hexagon')) {
    return 'hexagon_experimental';
  }
  return requested;
}

/**
 * Production llama.cpp inference engine backed by llama.rn@0.13.1 (JSI).
 * Manages single-context lifecycle, streaming tokens, cancellation, OOM recovery,
 * KV cache resets, and native micro-benchmarking.
 */
export class LlamaRnEngine implements IInferenceEngine {
  readonly engineName = 'llama.rn (llama.cpp JSI)';

  private binding: LlamaRnModuleBinding | null;
  private context: LlamaContext | null = null;
  private loadedState: LoadedModelState | null = null;
  private generating = false;
  private cancelRequested = false;

  constructor(binding?: LlamaRnModuleBinding) {
    this.binding = binding ?? null;
  }

  private getBinding(): LlamaRnModuleBinding {
    if (this.binding) {
      return this.binding;
    }
    // Lazy-load native JSI module on mobile runtime
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('llama.rn') as LlamaRnModuleBinding;
    this.binding = mod;
    return mod;
  }

  getLoadedState(): LoadedModelState | null {
    return this.loadedState;
  }

  isGenerating(): boolean {
    return this.generating;
  }

  async queryRuntimeBackends(): Promise<RuntimeBackendDevice[]> {
    try {
      const devices = await this.getBinding().getBackendDevicesInfo();
      return (devices ?? []).map((d) => ({
        backend: d.backend,
        type: d.type,
        deviceName: d.deviceName,
        maxMemoryBytes: d.maxMemorySize,
      }));
    } catch {
      return [];
    }
  }

  async inspectModelInfo(modelPath: string): Promise<Record<string, unknown>> {
    try {
      return await this.getBinding().loadLlamaModelInfo(modelPath);
    } catch (err) {
      throw classifyNativeError(err);
    }
  }

  async loadWithProfile(
    profile: ModelOptimizationProfile,
    onProgress?: (progressPercent: number) => void,
  ): Promise<LoadedModelState> {
    return this.loadModel(profile.inferenceConfig, onProgress);
  }

  async loadModel(
    config: InferenceConfig,
    onProgress?: (progressPercent: number) => void,
  ): Promise<LoadedModelState> {
    if (this.generating) {
      await this.stopGeneration();
    }
    if (this.context) {
      await this.unloadModel();
    }

    const startTime = Date.now();
    const params: ContextParams = {
      model: config.modelPath,
      n_ctx: config.contextLength,
      n_batch: config.batchSize,
      n_ubatch: config.microBatchSize,
      n_threads: config.threads,
      n_gpu_layers: config.gpuLayers,
      cache_type_k: config.kvCacheTypeK,
      cache_type_v: config.kvCacheTypeV,
      flash_attn_type: config.flashAttention,
      use_mmap: config.useMmap,
      use_mlock: config.useMlock,
      ctx_shift: config.ctxShift,
      use_progress_callback: Boolean(onProgress),
      chat_template: config.chatTemplateOverride,
    };

    if (config.devices && config.devices.length > 0) {
      params.devices = config.devices;
    } else if (config.backend === 'cpu_arm64_neon' || config.backend === 'cpu_generic') {
      params.n_gpu_layers = 0;
      params.no_gpu_devices = true;
    }

    try {
      const ctx = await this.getBinding().initLlama(params, onProgress);
      const loadTimeMs = Math.max(1, Date.now() - startTime);
      this.context = ctx;
      this.loadedState = {
        modelPath: config.modelPath,
        activeBackend: resolveActiveBackend(config.backend, ctx),
        gpuActive: Boolean(ctx.gpu),
        reasonNoGpu: ctx.reasonNoGPU || undefined,
        config: { ...config },
        loadTimeMs,
        loadedAt: new Date().toISOString(),
      };
      return this.loadedState;
    } catch (err) {
      // Automatic cleanup on failed load to prevent leaked native allocations
      await this.safeReleaseOnError();
      throw classifyNativeError(err);
    }
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    if (!this.context || !this.loadedState) {
      throw new InferenceError(
        'NOT_LOADED',
        'No model is currently loaded. Load a GGUF model before starting generation.',
        true,
      );
    }
    if (this.generating) {
      throw new InferenceError(
        'ALREADY_GENERATING',
        'A generation request is already active. Stop it before starting a new turn.',
        true,
      );
    }

    this.generating = true;
    this.cancelRequested = false;
    const startedAt = Date.now();
    let tokensGenerated = 0;
    let accumulated = '';
    const cfg = this.loadedState.config;

    try {
      const result = await this.context.completion(
        {
          messages: request.messages.map((m) => ({ role: m.role, content: m.content })),
          jinja: true,
          n_predict: request.maxTokens ?? cfg.maxTokens,
          temperature: request.temperature ?? cfg.temperature,
          top_k: request.topK ?? cfg.topK,
          top_p: request.topP ?? cfg.topP,
          min_p: request.minP ?? cfg.minP,
          penalty_repeat: request.repeatPenalty ?? cfg.repeatPenalty,
          stop: request.stopSequences,
          n_threads: cfg.threads,
          grammar: request.grammar,
          json_schema: request.jsonSchema ? JSON.stringify(request.jsonSchema) : undefined,
        },
        (tokenData) => {
          tokensGenerated += 1;
          const piece = tokenData.token ?? '';
          const channels = extractStreamChannels({
            token: piece,
            structuredContent: tokenData.content,
            accumulatedText: tokenData.accumulated_text,
            structuredReasoning: tokenData.reasoning_content,
            previousRawAccumulated: accumulated,
          });
          accumulated = channels.rawAccumulated;
          const elapsedMs = Math.max(1, Date.now() - startedAt);
          if (request.onToken) {
            request.onToken({
              token: piece,
              accumulatedText: channels.content,
              reasoningContent: channels.reasoning || undefined,
              isThinking: channels.isThinking,
              tokensGeneratedSoFar: tokensGenerated,
              elapsedMs,
              liveTokensPerSecond: (tokensGenerated * 1000) / elapsedMs,
            });
          }
        },
      );

      const timings = result.timings;
      const separated = splitThinkingAndContent(
        result.content !== undefined ? result.content : result.text,
        result.reasoning_content,
        { isStreaming: false },
      );
      return {
        content: separated.content,
        reasoningContent: separated.reasoning || undefined,
        stoppedByUser: this.cancelRequested || Boolean(result.interrupted),
        contextFull: Boolean(result.context_full),
        timings: {
          metricSource: 'measured',
          promptTokens: timings?.prompt_n ?? result.tokens_evaluated ?? 0,
          promptMs: timings?.prompt_ms ?? 0,
          promptTokensPerSecond: timings?.prompt_per_second ?? 0,
          predictedTokens: timings?.predicted_n ?? result.tokens_predicted ?? tokensGenerated,
          predictedMs: timings?.predicted_ms ?? Math.max(1, Date.now() - startedAt),
          generationTokensPerSecond:
            timings?.predicted_per_second ??
            (tokensGenerated * 1000) / Math.max(1, Date.now() - startedAt),
          cacheTokens: timings?.cache_n ?? result.tokens_cached ?? 0,
        },
      };
    } catch (err) {
      const classified = classifyNativeError(err);
      if (classified.code === 'OUT_OF_MEMORY') {
        await this.safeReleaseOnError();
      }
      throw classified;
    } finally {
      this.generating = false;
      this.cancelRequested = false;
    }
  }

  async stopGeneration(): Promise<void> {
    if (!this.context || !this.generating) {
      return;
    }
    this.cancelRequested = true;
    await this.context.stopCompletion();
  }

  async clearContext(clearBuffers = false): Promise<void> {
    if (!this.context) {
      return;
    }
    await this.context.clearCache(clearBuffers);
  }

  async runNativeBenchmark(
    promptTokens = 512,
    genTokens = 128,
    repetitions = 1,
  ): Promise<NativeBenchmarkOutput> {
    if (!this.context || !this.loadedState) {
      throw new InferenceError('NOT_LOADED', 'Load a model before running a benchmark.', true);
    }
    if (this.generating) {
      throw new InferenceError(
        'ALREADY_GENERATING',
        'Cannot run benchmark while a chat completion is in progress.',
        true,
      );
    }

    const res = await this.context.bench(promptTokens, genTokens, 0, repetitions);
    return {
      metricSource: 'measured',
      promptTokensPerSec: res.speedPp,
      generationTokensPerSec: res.speedTg,
      promptTimeMs: res.tPp,
      generationTimeMs: res.tTg,
      gpuLayers: res.nGpuLayers,
      threads: res.nThreads,
    };
  }

  async unloadModel(): Promise<void> {
    if (this.generating) {
      await this.stopGeneration();
    }
    if (this.context) {
      try {
        await this.context.release();
      } finally {
        this.context = null;
        this.loadedState = null;
      }
    }
  }

  async dispose(): Promise<void> {
    await this.unloadModel();
    try {
      await this.getBinding().releaseAllLlama();
    } catch {
      // Ignore if native runtime was never initialized
    }
  }

  private async safeReleaseOnError(): Promise<void> {
    if (this.context) {
      try {
        await this.context.release();
      } catch {
        // Best-effort cleanup
      }
    }
    this.context = null;
    this.loadedState = null;
  }
}
