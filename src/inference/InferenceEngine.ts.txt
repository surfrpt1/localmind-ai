import {
  ChatMessage,
  CompletionTimings,
  InferenceBackendId,
  InferenceConfig,
  ModelOptimizationProfile,
} from '../types';

export interface LoadedModelState {
  modelPath: string;
  activeBackend: InferenceBackendId;
  gpuActive: boolean;
  reasonNoGpu?: string;
  config: InferenceConfig;
  loadTimeMs: number;
  loadedAt: string;
  multimodalEnabled?: boolean;
  visionSupported?: boolean;
  mmprojPath?: string;
}

export interface StreamTokenEvent {
  token: string;
  accumulatedText: string;
  reasoningContent?: string;
  isThinking?: boolean;
  tokensGeneratedSoFar: number;
  elapsedMs: number;
  liveTokensPerSecond: number;
}

export interface CompletionRequest {
  messages: Array<Pick<ChatMessage, 'role' | 'content'>>;
  /** Optional local image file paths passed to llama.rn `media_paths`. */
  mediaPaths?: string[];
  maxTokens?: number;
  temperature?: number;
  topK?: number;
  topP?: number;
  minP?: number;
  repeatPenalty?: number;
  stopSequences?: string[];
  jsonSchema?: object;
  grammar?: string;
  onToken?: (event: StreamTokenEvent) => void;
}

export interface CompletionResponse {
  content: string;
  reasoningContent?: string;
  stoppedByUser: boolean;
  contextFull: boolean;
  timings: CompletionTimings;
}

export interface MultimodalInitOptions {
  mmprojPath: string;
  useGpu?: boolean;
  imageMinTokens?: number;
  imageMaxTokens?: number;
}

export interface MultimodalSupportStatus {
  enabled: boolean;
  vision: boolean;
  audio: boolean;
}

export interface NativeBenchmarkOutput {
  metricSource: 'measured';
  promptTokensPerSec: number;
  generationTokensPerSec: number;
  promptTimeMs: number;
  generationTimeMs: number;
  gpuLayers: number;
  threads: number;
}

export interface RuntimeBackendDevice {
  backend: string;
  type: string;
  deviceName: string;
  maxMemoryBytes: number;
}

/**
 * Common backend-agnostic inference contract.
 * Chat, Benchmarking, and Optimization layers depend strictly on this interface
 * so additional native backends can be added without modifying UI or state code.
 */
export interface IInferenceEngine {
  readonly engineName: string;

  getLoadedState(): LoadedModelState | null;
  isGenerating(): boolean;

  queryRuntimeBackends(): Promise<RuntimeBackendDevice[]>;
  inspectModelInfo(modelPath: string): Promise<Record<string, unknown>>;

  loadModel(
    config: InferenceConfig,
    onProgress?: (progressPercent: number) => void,
  ): Promise<LoadedModelState>;

  loadWithProfile(
    profile: ModelOptimizationProfile,
    onProgress?: (progressPercent: number) => void,
  ): Promise<LoadedModelState>;

  initMultimodal?(options: MultimodalInitOptions): Promise<MultimodalSupportStatus>;
  isMultimodalEnabled?(): Promise<boolean>;
  getMultimodalSupport?(): Promise<{ vision: boolean; audio: boolean }>;
  releaseMultimodal?(): Promise<void>;

  complete(request: CompletionRequest): Promise<CompletionResponse>;
  stopGeneration(): Promise<void>;
  clearContext(clearBuffers?: boolean): Promise<void>;
  runNativeBenchmark(
    promptTokens?: number,
    genTokens?: number,
    repetitions?: number,
  ): Promise<NativeBenchmarkOutput>;
  unloadModel(): Promise<void>;
  dispose(): Promise<void>;
}
