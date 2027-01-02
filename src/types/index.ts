// Core domain types for LocalMind AI

export type PlatformOS = 'ios' | 'android';

export type InferenceBackendId =
  | 'metal'
  | 'opencl'
  | 'hexagon_experimental'
  | 'cpu_arm64_neon'
  | 'cpu_generic';

export type QuantizationType =
  | 'Q2_K'
  | 'Q3_K_S'
  | 'Q3_K_M'
  | 'Q3_K_L'
  | 'Q4_0'
  | 'Q4_K_S'
  | 'Q4_K_M'
  | 'Q5_0'
  | 'Q5_K_S'
  | 'Q5_K_M'
  | 'Q6_K'
  | 'Q8_0'
  | 'F16'
  | 'UNKNOWN';

export type KvCacheType =
  | 'f16'
  | 'f32'
  | 'q8_0'
  | 'q4_0'
  | 'q4_1'
  | 'iq4_nl'
  | 'q5_0'
  | 'q5_1';

export type FlashAttentionMode = 'auto' | 'on' | 'off';

export type OptimizationTier = 'SAFE' | 'BALANCED' | 'PERFORMANCE';

export type StabilityRisk = 'LOW' | 'MODERATE' | 'HIGH' | 'UNSAFE';

export type PerformanceCategory =
  | 'CONSERVATIVE'
  | 'BALANCED'
  | 'FAST'
  | 'MAXIMUM_SPEED';

export type MemoryPressureLevel = 'NORMAL' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export type BackendVerificationStatus =
  | 'runtime_verified'
  | 'theoretical_only'
  | 'experimental_unverified'
  | 'unavailable';

export interface BackendCapability {
  id: InferenceBackendId;
  displayName: string;
  available: boolean;
  verifiedByRuntime: boolean;
  verificationStatus?: BackendVerificationStatus;
  experimental: boolean;
  deviceName?: string;
  maxMemoryBytes?: number;
  reasonUnavailable?: string;
}

export interface DeviceProfile {
  profileId: string;
  collectedAt: string;
  platform: PlatformOS;
  osVersion: string;
  manufacturer: string;
  deviceModel: string;
  deviceId: string;
  chipset: string;
  cpuArchitecture: string;
  cpuCoreCount: number | null;
  cpuCapabilities: string[];
  gpuName: string;
  totalRamBytes: number;
  availableRamBytes: number | null;
  runtimeMemoryLimitBytes: number;
  availableStorageBytes: number;
  isTablet: boolean;
  memoryPressure: MemoryPressureLevel;
  backends: BackendCapability[];
  recommendedBackend: InferenceBackendId;
}

export interface GgufMetadata {
  version: number;
  tensorCount: number;
  architecture: string;
  modelName: string;
  fileSizeBytes: number;
  parameterCountEstimate?: number;
  quantization: QuantizationType;
  fileTypeCode?: number;
  layerCount: number;
  embeddingLength: number;
  attentionHeadCount: number;
  attentionHeadCountKv: number;
  maxContextLength: number;
  vocabSize?: number;
  chatTemplate?: string;
  isSupportedByRuntime: boolean;
  compatibilityNotes: string[];
}

export interface InstalledProjector {
  id: string;
  name: string;
  filePath: string;
  fileSizeBytes: number;
  quantization: QuantizationType;
  sha256?: string;
  source: 'local_import' | 'huggingface';
  hfRepoId?: string;
  hfFilename?: string;
  importedAt: string;
  attachedModelId?: string;
}

export interface InstalledModel {
  id: string;
  name: string;
  family: string;
  filePath: string;
  fileSizeBytes: number;
  quantization: QuantizationType;
  sha256?: string;
  source: 'local_import' | 'huggingface';
  hfRepoId?: string;
  hfFilename?: string;
  importedAt: string;
  metadata: GgufMetadata;
  /** Optional paired multimodal projector (mmproj) metadata for local vision models. */
  mmproj?: InstalledProjector;
}

export interface ImageAttachment {
  id: string;
  kind: 'image';
  name: string;
  /** Durable local file path (never base64 binary data). */
  localPath: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  /** Set at render time when the underlying local file is missing or deleted. */
  missing?: boolean;
}

export interface TheoreticalMemoryEstimate {
  metricSource: 'theoretical';
  weightsBytes: number;
  kvCacheBytes: number;
  computeBuffersBytes: number;
  gpuOverheadBytes: number;
  osReserveBytes: number;
  appReserveBytes: number;
  totalModelFootprintBytes: number;
  totalSystemCommittedBytes: number;
  remainingHeadroomBytes: number;
  fitsWithinRuntimeCeiling: boolean;
}

export interface MeasuredMemorySnapshot {
  metricSource: 'measured';
  rssBytes: number | null;
  availableRamBytes: number | null;
  capturedAt: string;
}

export interface InferenceConfig {
  modelPath: string;
  backend: InferenceBackendId;
  devices?: string[];
  contextLength: number;
  maxTokens: number;
  gpuLayers: number;
  threads: number;
  batchSize: number;
  microBatchSize: number;
  kvCacheTypeK: KvCacheType;
  kvCacheTypeV: KvCacheType;
  flashAttention: FlashAttentionMode;
  useMmap: boolean;
  useMlock: boolean;
  ctxShift: boolean;
  temperature: number;
  topK: number;
  topP: number;
  minP: number;
  repeatPenalty: number;
  chatTemplateOverride?: string;
}

export interface ModelOptimizationProfile {
  tier: OptimizationTier;
  label: string;
  recommended: boolean;
  modelSizeBytes: number;
  quantization: QuantizationType;
  backend: InferenceBackendId;
  contextLength: number;
  gpuLayers: number;
  totalLayers: number;
  gpuOffloadPercent: number;
  threads: number;
  batchSize: number;
  microBatchSize: number;
  kvCacheTypeK: KvCacheType;
  kvCacheTypeV: KvCacheType;
  flashAttention: FlashAttentionMode;
  useMmap: boolean;
  memoryEstimate: TheoreticalMemoryEstimate;
  expectedPerformanceCategory: PerformanceCategory;
  stabilityRisk: StabilityRisk;
  rationale: string;
  warnings: string[];
  inferenceConfig: InferenceConfig;
}

export interface OptimizationPlan {
  modelId: string;
  deviceProfileId: string;
  generatedAt: string;
  compatible: boolean;
  canAutoLoad: boolean;
  incompatibilityReason?: string;
  recommendedTier: OptimizationTier;
  profiles: Record<OptimizationTier, ModelOptimizationProfile>;
  adaptiveSuggestion?: {
    required: boolean;
    reason: string;
    suggestedContextLength?: number;
    suggestedQuantization?: QuantizationType;
  };
}

export type InferenceErrorCode =
  | 'OUT_OF_MEMORY'
  | 'MODEL_NOT_FOUND'
  | 'MODEL_CORRUPT'
  | 'UNSUPPORTED_ARCHITECTURE'
  | 'BACKEND_UNAVAILABLE'
  | 'CONTEXT_EXCEEDED'
  | 'ALREADY_GENERATING'
  | 'NOT_LOADED'
  | 'CANCELLED'
  | 'MULTIMODAL_NOT_SUPPORTED'
  | 'MISSING_PROJECTOR'
  | 'INVALID_IMAGE'
  | 'MULTIMODAL_INIT_FAILED'
  | 'UNKNOWN';

export class InferenceError extends Error {
  readonly code: InferenceErrorCode;
  readonly recoverable: boolean;
  readonly suggestedAction?: string;

  constructor(
    code: InferenceErrorCode,
    message: string,
    recoverable = true,
    suggestedAction?: string,
  ) {
    super(message);
    this.name = 'InferenceError';
    this.code = code;
    this.recoverable = recoverable;
    this.suggestedAction = suggestedAction;
  }
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  reasoningContent?: string;
  /** Durable local attachment references (metadata only, never base64). */
  attachments?: ImageAttachment[];
  createdAt: string;
  updatedAt?: string;
  metrics?: {
    metricSource: 'measured';
    promptTokens: number;
    generatedTokens: number;
    promptTokensPerSecond: number;
    generationTokensPerSecond: number;
    durationMs: number;
  };
}

export interface Persona {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  defaultTemperature?: number;
  createdAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  modelId?: string;
  personaId?: string;
  systemPrompt: string;
  generationOverrides?: Partial<Pick<
    InferenceConfig,
    'temperature' | 'topK' | 'topP' | 'minP' | 'repeatPenalty' | 'maxTokens'
  >>;
  createdAt: string;
  updatedAt: string;
}

export interface CompletionTimings {
  metricSource: 'measured';
  promptTokens: number;
  promptMs: number;
  promptTokensPerSecond: number;
  predictedTokens: number;
  predictedMs: number;
  generationTokensPerSecond: number;
  cacheTokens: number;
}

export interface BenchmarkRecord {
  id: string;
  createdAt: string;
  deviceProfileId: string;
  deviceModel: string;
  modelId: string;
  modelName: string;
  quantization: QuantizationType;
  backend: InferenceBackendId;
  contextLength: number;
  gpuLayers: number;
  threads: number;
  metricSource: 'measured';
  loadTimeMs: number;
  promptProcessingTokensPerSec: number;
  generationTokensPerSec: number;
  peakMemoryBytes: number | null;
  backendUtilizationNote: string;
  contextStabilityPassed: boolean;
  qualityOutputs?: Array<{
    promptId: string;
    category: string;
    promptText: string;
    responseText: string;
    generationTokensPerSec: number;
  }>;
}

export interface HuggingFaceModelSummary {
  repoId: string;
  author: string;
  modelName: string;
  downloads: number;
  likes: number;
  gated: boolean;
  lastModified: string;
  tags: string[];
}

export interface HuggingFaceGgufFile {
  repoId: string;
  filename: string;
  sizeBytes: number;
  quantization: QuantizationType;
  downloadUrl: string;
  lfsSha256?: string;
}

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface DownloadTask {
  id: string;
  repoId: string;
  filename: string;
  url: string;
  destinationPath: string;
  expectedBytes: number;
  downloadedBytes: number;
  expectedSha256?: string;
  status: DownloadStatus;
  error?: string;
  startedAt: string;
  updatedAt: string;
}

export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  autoOptimizeOnLoad: boolean;
  defaultTier: OptimizationTier;
  allowNetworkForDownloads: boolean;
  telemetryEnabled: false; // Strictly false — offline-first privacy invariant
  keepScreenAwakeDuringInference: boolean;
  advancedOverrides: Partial<InferenceConfig>;
}

// Stage 8B-2 Milestone 1: Local Documents (metadata & conversation links only)
export type DocumentFormat = 'pdf' | 'docx' | 'txt' | 'md' | 'csv' | 'json';

export type DocumentImportStatus = 'imported' | 'failed';

export interface LocalDocument {
  id: string;
  title: string;
  fileName: string;
  format: DocumentFormat;
  extension: string;
  mimeType: string;
  filePath: string;
  fileSizeBytes: number;
  sha256: string;
  status: DocumentImportStatus;
  errorMessage?: string;
  importedAt: string;
  updatedAt: string;
}

export interface ConversationDocumentLink {
  conversationId: string;
  documentId: string;
  attachedAt: string;
}
