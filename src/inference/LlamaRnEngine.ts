import type { LlamaContext, ContextParams, NativeBackendDeviceInfo } from 'llama.rn';
import {
  DEFAULT_IMAGE_MAX_TOKENS,
  DEFAULT_IMAGE_MIN_TOKENS,
  normalizeLocalMediaPath,
} from '../models/VisionSupport';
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
  MultimodalInitOptions,
  MultimodalSupportStatus,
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

  if (lower.includes('mmproj') && (lower.includes('not found') || lower.includes('no such file'))) {
    return new InferenceError(
      'MISSING_PROJECTOR',
      `Multimodal projector file could not be opened: ${msg}`,
      true,
      'Re-import the matching mmproj GGUF file in Model Library.',
    );
  }

  if (lower.includes('multimodal') && (lower.includes('not enabled') || lower.includes('init'))) {
    return new InferenceError(
      'MULTIMODAL_INIT_FAILED',
      `Multimodal vision initialization failed: ${msg}`,
      true,
      'Verify the projector matches the loaded model and try releasing/reloading the model.',
    );
  }

  if (lower.includes('image') && (lower.includes('invalid') || lower.includes('decode') || lower.includes('unsupported'))) {
    return new InferenceError(
      'INVALID_IMAGE',
      `Attached image could not be decoded by llama.rn: ${msg}`,
      true,
      'Try a standard JPG or PNG image under 15 MB.',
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
 * KV cache resets, multimodal vision projector lifecycle, and native micro-benchmarking.
 */
export class LlamaRnEngine implements IInferenceEngine {
  readonly engineName = 'llama.rn (llama.cpp JSI)';

  private binding: LlamaRnModuleBinding | null;
  private fileExistsCheck?: (filePath: string) => Promise<boolean>;
  private context: LlamaContext | null = null;
  private loadedState: LoadedModelState | null = null;
  private generating = false;
  private cancelRequested = false;

  constructor(
    binding?: LlamaRnModuleBinding,
    options: { fileExists?: (filePath: string) => Promise<boolean> } = {},
  ) {
    this.binding = binding ?? null;
    this.fileExistsCheck = options.fileExists;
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
        multimodalEnabled: false,
        visionSupported: false,
      };
      return this.loadedState;
    } catch (err) {
      // Automatic cleanup on failed load to prevent leaked native allocations
      await this.safeReleaseOnError();
      throw classifyNativeError(err);
    }
  }

  async initMultimodal(options: MultimodalInitOptions): Promise<MultimodalSupportStatus> {
    if (!this.context || !this.loadedState) {
      throw new InferenceError(
        'NOT_LOADED',
        'Load a compatible GGUF model before initializing vision support.',
        true,
      );
    }
    if (!options.mmprojPath || options.mmprojPath.trim().length === 0) {
      throw new InferenceError(
        'MISSING_PROJECTOR',
        'No multimodal projector (mmproj) path was provided.',
        true,
        'Import the matching mmproj GGUF file for this model in Model Library.',
      );
    }

    try {
      const useGpu = options.useGpu ?? this.loadedState.gpuActive;
      const ok = await this.context.initMultimodal({
        path: options.mmprojPath,
        use_gpu: useGpu,
        image_min_tokens: options.imageMinTokens ?? DEFAULT_IMAGE_MIN_TOKENS,
        image_max_tokens: options.imageMaxTokens ?? DEFAULT_IMAGE_MAX_TOKENS,
      });

      if (!ok) {
        throw new InferenceError(
          'MULTIMODAL_INIT_FAILED',
          'llama.rn returned false while initializing the multimodal projector.',
          true,
          'Confirm the mmproj file matches the loaded vision model.',
        );
      }

      const enabled = await this.context.isMultimodalEnabled();
      const support = await this.context.getMultimodalSupport();

      this.loadedState = {
        ...this.loadedState,
        multimodalEnabled: Boolean(enabled),
        visionSupported: Boolean(support?.vision),
        mmprojPath: options.mmprojPath,
      };

      if (!support?.vision) {
        await this.releaseMultimodal();
        throw new InferenceError(
          'MULTIMODAL_NOT_SUPPORTED',
          'The attached projector initialized, but does not advertise vision support.',
          true,
          'Attach a vision-capable mmproj GGUF file.',
        );
      }

      return {
        enabled: Boolean(enabled),
        vision: Boolean(support.vision),
        audio: Boolean(support.audio),
      };
    } catch (err) {
      await this.safeReleaseMultimodal();
      throw classifyNativeError(err);
    }
  }

  async isMultimodalEnabled(): Promise<boolean> {
    if (!this.context) return false;
    try {
      return Boolean(await this.context.isMultimodalEnabled());
    } catch {
      return false;
    }
  }

  async getMultimodalSupport(): Promise<{ vision: boolean; audio: boolean }> {
    if (!this.context) {
      return { vision: false, audio: false };
    }
    try {
      const support = await this.context.getMultimodalSupport();
      return {
        vision: Boolean(support?.vision),
        audio: Boolean(support?.audio),
      };
    } catch {
      return { vision: false, audio: false };
    }
  }

  async releaseMultimodal(): Promise<void> {
    if (this.context) {
      try {
        await this.context.releaseMultimodal();
      } catch {
        // Ignore if multimodal was not initialized
      }
    }
    if (this.loadedState) {
      this.loadedState = {
        ...this.loadedState,
        multimodalEnabled: false,
        visionSupported: false,
        mmprojPath: undefined,
      };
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

    const mediaPaths = (request.mediaPaths ?? [])
      .filter((p) => p && p.trim().length > 0)
      .map((p) => normalizeLocalMediaPath(p));
    if (mediaPaths.length > 0) {
      if (!this.loadedState.visionSupported) {
        throw new InferenceError(
          'MISSING_PROJECTOR',
          'Vision support is not initialized for the currently loaded model.',
          true,
          'Attach a matching mmproj GGUF projector and initialize vision before sending images.',
        );
      }
      if (this.loadedState.config.ctxShift) {
        throw new InferenceError(
          'MULTIMODAL_INIT_FAILED',
          'Vision inference requires ctx_shift to be disabled for the active model context.',
          true,
          'Reload the model with context shifting disabled before sending images.',
        );
      }
      const checkExists =
        this.fileExistsCheck ??
        (this.binding === null
          ? async (p: string) => {
              try {
                // eslint-disable-next-line @typescript-eslint/no-var-requires
                const RNFS = require('react-native-fs') as typeof import('react-native-fs');
                return await RNFS.exists(p);
              } catch {
                return false;
              }
            }
          : null);
      if (checkExists) {
        for (const path of mediaPaths) {
          const exists = await checkExists(path);
          if (!exists) {
            throw new InferenceError(
              'INVALID_IMAGE',
              `Attached image file could not be found at "${path}".`,
              true,
              'Re-attach the image from your photo library or files before sending.',
            );
          }
        }
      }
    }

    this.generating = true;
    this.cancelRequested = false;
    const startedAt = Date.now();
    let tokensGenerated = 0;
    let accumulated = '';
    const cfg = this.loadedState.config;

    try {
      // llama.rn@0.13.1 getFormattedChat() only inserts the <__media__> marker
      // when image attachments are passed as OpenAI-style `image_url` content parts.
      let lastUserIndex = -1;
      if (mediaPaths.length > 0) {
        for (let i = request.messages.length - 1; i >= 0; i -= 1) {
          if (request.messages[i].role === 'user') {
            lastUserIndex = i;
            break;
          }
        }
      }
      const formattedMessages = request.messages.map((m, idx) => {
        if (mediaPaths.length > 0 && idx === lastUserIndex) {
          return {
            role: m.role,
            content: [
              ...mediaPaths.map((url) => ({ type: 'image_url', image_url: { url } })),
              { type: 'text', text: m.content },
            ],
          };
        }
        return { role: m.role, content: m.content };
      });

      const result = await this.context.completion(
        {
          messages: formattedMessages,
          jinja: true,
          ...(mediaPaths.length > 0 ? { media_paths: mediaPaths } : {}),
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
    await this.safeReleaseMultimodal();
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

  private async safeReleaseMultimodal(): Promise<void> {
    if (this.context && this.loadedState?.multimodalEnabled) {
      try {
        await this.context.releaseMultimodal();
      } catch {
        // Best-effort cleanup
      }
    }
    if (this.loadedState) {
      this.loadedState = {
        ...this.loadedState,
        multimodalEnabled: false,
        visionSupported: false,
        mmprojPath: undefined,
      };
    }
  }

  private async safeReleaseOnError(): Promise<void> {
    await this.safeReleaseMultimodal();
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
