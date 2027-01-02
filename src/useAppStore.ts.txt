import { create } from 'zustand';
import { BenchmarkRunner } from '../benchmark/BenchmarkRunner';
import { DocumentImportService } from '../documents/DocumentImportService';
import { DocumentRepository } from '../documents/DocumentRepository';
import { DocumentStorage } from '../documents/DocumentStorage';
import { DeviceProfiler } from '../hardware/DeviceProfiler';
import { IInferenceEngine, LoadedModelState } from '../inference/InferenceEngine';
import { LlamaRnEngine } from '../inference/LlamaRnEngine';
import { splitThinkingAndContent } from '../inference/reasoningParser';
import { DownloadManager } from '../models/DownloadManager';
import { HuggingFaceClient } from '../models/HuggingFaceClient';
import { ModelLibrary } from '../models/ModelLibrary';
import {
  DocumentPickerAdapter,
  getModelsDirectoryPath,
  importGgufViaPicker,
  importMmprojViaPicker,
  NativeDocumentPickerAdapter,
  RnfsDownloadTransport,
  RnfsModelFileSystem,
  removeLocalFileIfExists,
} from '../models/NativeModelTransfer';
import {
  canFitVisionOverhead,
  checkProjectorCompatibility,
  MAX_IMAGES_PER_MESSAGE,
} from '../models/VisionSupport';
import { ModelOptimizer } from '../optimization/ModelOptimizer';
import { DEFAULT_APP_SETTINGS, LocalDatabase } from '../storage/LocalDatabase';
import { OpSqlitePersistence } from '../storage/OpSqlitePersistence';
import { SecureTokenStore } from '../storage/SecureTokenStore';
import {
  AppSettings,
  BenchmarkRecord,
  ChatMessage,
  Conversation,
  DeviceProfile,
  DownloadTask,
  HuggingFaceGgufFile,
  HuggingFaceModelSummary,
  ImageAttachment,
  InferenceConfig,
  InstalledModel,
  LocalDocument,
  InstalledProjector,
  OptimizationPlan,
  OptimizationTier,
  Persona,
} from '../types';

export type VisionRuntimeStatus = 'idle' | 'initializing' | 'ready' | 'processing' | 'error';

export interface AppState {
  initialized: boolean;
  deviceProfile: DeviceProfile | null;
  installedModels: InstalledModel[];
  loadedModel: LoadedModelState | null;
  loadedModelMeta: InstalledModel | null;
  activeOptimizationPlan: OptimizationPlan | null;
  loadingProgress: number | null;
  lastError: string | null;

  // Stage 8B-1 Vision state
  visionEnabled: boolean;
  visionStatus: VisionRuntimeStatus;
  pendingAttachments: ImageAttachment[];

  // Stage 8B-2 Milestone 1 Local Document state (metadata & links only)
  documents: LocalDocument[];
  attachedDocumentIds: string[];
  documentRefCounts: Record<string, number>;
  isImportingDocuments: boolean;
  documentError: string | null;
  documentWarning: string | null;

  // Chat state
  conversations: Conversation[];
  activeConversationId: string | null;
  messages: ChatMessage[];
  personas: Persona[];
  isGenerating: boolean;
  streamingText: string;
  streamingReasoning: string;
  isStreamingThinking: boolean;
  liveTokensPerSec: number | null;

  // Discovery & Downloads
  hfSearchResults: HuggingFaceModelSummary[];
  hfRepoFiles: Record<string, HuggingFaceGgufFile[]>;
  downloads: DownloadTask[];
  hasHfToken: boolean;

  // Benchmarks & Settings
  benchmarks: BenchmarkRecord[];
  benchmarkStatus: string | null;
  settings: AppSettings;

  // Services
  engine: IInferenceEngine;
  db: LocalDatabase;
  optimizer: ModelOptimizer;
  tokenStore: SecureTokenStore;
  modelLibrary: ModelLibrary;
  downloadManager: DownloadManager;
  documentPicker: DocumentPickerAdapter;
  documentStorage: DocumentStorage;
  documentRepository: DocumentRepository;
  documentImportService: DocumentImportService;

  // Actions
  bootstrap: (profiler?: DeviceProfiler) => Promise<void>;
  refreshDeviceProfile: (profiler: DeviceProfiler) => Promise<void>;
  computeOptimizationPlan: (model: InstalledModel) => OptimizationPlan | null;
  loadModelWithTier: (
    model: InstalledModel,
    tier: OptimizationTier,
    customOverrides?: Partial<InferenceConfig>,
    allowUnsafeOverride?: boolean,
  ) => Promise<void>;
  unloadCurrentModel: () => Promise<void>;

  // Stage 8B-1 attachment & projector actions
  addPendingAttachment: (attachment: ImageAttachment) => boolean;
  removePendingAttachment: (attachmentId: string) => void;
  clearPendingAttachments: () => void;
  attachMmprojToModel: (
    modelId: string,
    projector: InstalledProjector,
    options?: { allowUnverifiedPair?: boolean },
  ) => Promise<{ ok: boolean; reason: string }>;
  importMmprojForModel: (modelId: string) => Promise<InstalledProjector | null>;
  removeMmprojFromModel: (modelId: string) => Promise<void>;
  initializeVisionForLoadedModel: () => Promise<boolean>;
  releaseVisionForLoadedModel: () => Promise<void>;

  createConversation: (personaId?: string) => Promise<Conversation>;
  selectConversation: (conversationId: string) => void;
  deleteConversation: (conversationId: string) => Promise<void>;
  updateConversationSettings: (
    conversationId: string,
    patch: Partial<Pick<Conversation, 'title' | 'systemPrompt' | 'generationOverrides'>>,
  ) => Promise<void>;

  sendMessage: (userText: string, attachments?: ImageAttachment[]) => Promise<void>;
  stopGeneration: () => Promise<void>;
  editMessageAndRegenerate: (messageId: string, newContent: string) => Promise<void>;
  regenerateLastResponse: (assistantMessageId?: string) => Promise<void>;

  importLocalGgufFromPicker: () => Promise<InstalledModel | null>;
  searchHuggingFace: (query: string) => Promise<void>;
  fetchHuggingFaceFiles: (repoId: string) => Promise<void>;
  startHfFileDownload: (file: HuggingFaceGgufFile) => Promise<DownloadTask | null>;
  pauseDownload: (taskId: string) => Promise<void>;
  resumeDownload: (taskId: string) => Promise<void>;
  cancelDownload: (taskId: string) => Promise<void>;
  saveHuggingFaceToken: (token: string) => Promise<void>;
  removeInstalledModel: (modelId: string) => Promise<void>;
  registerInstalledModel: (model: InstalledModel) => Promise<void>;

  runModelBenchmark: (
    model: InstalledModel,
    tier: OptimizationTier,
    profiler: DeviceProfiler,
    includeQualityPrompts?: boolean,
  ) => Promise<BenchmarkRecord | null>;

  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  exportBackup: () => string;
  importBackup: (rawJson: string) => Promise<void>;
  // Stage 8B-2 Milestone 1 document actions
  refreshDocuments: () => Promise<void>;
  importDocumentsFromPicker: () => Promise<void>;
  attachDocumentToConversation: (documentId: string) => Promise<void>;
  detachDocumentFromConversation: (documentId: string) => Promise<void>;
  deleteDocument: (documentId: string) => Promise<{ deleted: boolean; reason?: string }>;
  clearDocumentError: () => void;
  clearDocumentWarning: () => void;

  clearError: () => void;
}

const defaultPersistence = new OpSqlitePersistence({ dbName: 'localmind.db' });
const defaultEngine = new LlamaRnEngine();
const defaultDb = new LocalDatabase(defaultPersistence);
const defaultDocumentStorage = new DocumentStorage();
const defaultDocumentRepository = new DocumentRepository(defaultPersistence);
const defaultDocumentImportService = new DocumentImportService(
  defaultDocumentStorage,
  defaultDocumentRepository,
);
const defaultOptimizer = new ModelOptimizer();
const defaultTokenStore = new SecureTokenStore();
const defaultModelLibrary = new ModelLibrary(new RnfsModelFileSystem());
const defaultDownloadManager = new DownloadManager(
  new RnfsDownloadTransport(),
  () => defaultTokenStore.getHuggingFaceToken(),
);
const defaultDocumentPicker = new NativeDocumentPickerAdapter();

let messageIdSeq = 0;
let lastMessageTimestampMs = 0;

function nextMessageId(suffix: 'u' | 'a'): string {
  messageIdSeq += 1;
  return `msg-${Date.now()}-${messageIdSeq}-${suffix}`;
}

function nextMessageTimestamp(): string {
  const now = Date.now();
  lastMessageTimestampMs = now > lastMessageTimestampMs ? now : lastMessageTimestampMs + 1;
  return new Date(lastMessageTimestampMs).toISOString();
}

let documentRefreshSeq = 0;

function splitErrorAndCleanupWarning(message: string): {
  error: string;
  warning: string | null;
} {
  const match = message.match(/\s*\[Cleanup warning:\s*([^\]]+)\]\s*$/i);
  if (!match) {
    return { error: message, warning: null };
  }
  const primary = message.slice(0, match.index).trim();
  return {
    error: primary || message,
    warning: match[1].trim(),
  };
}

export const useAppStore = create<AppState>((set, get) => {
  // Keep Zustand download state synchronized with DownloadManager progress events
  defaultDownloadManager.subscribe((updatedTask) => {
    set((prev) => {
      const others = prev.downloads.filter((d) => d.id !== updatedTask.id);
      return { downloads: [updatedTask, ...others] };
    });
  });

  const generateAssistantReply = async (
    conv: Conversation,
    mediaPaths?: string[],
  ): Promise<void> => {
    const { db, engine } = get();
    const convId = conv.id;
    const history = db.listMessages(convId);
    const hasMedia = Boolean(mediaPaths && mediaPaths.length > 0);

    set({
      messages: history,
      isGenerating: true,
      streamingText: '',
      streamingReasoning: '',
      isStreamingThinking: false,
      liveTokensPerSec: null,
      lastError: null,
      ...(hasMedia ? { visionStatus: 'processing' as const } : {}),
    });

    try {
      const promptMessages = [
        ...(conv.systemPrompt ? [{ role: 'system' as const, content: conv.systemPrompt }] : []),
        ...history.map((m) => ({ role: m.role, content: m.content })),
      ];

      const res = await engine.complete({
        messages: promptMessages,
        ...(hasMedia ? { mediaPaths } : {}),
        temperature: conv.generationOverrides?.temperature,
        topK: conv.generationOverrides?.topK,
        topP: conv.generationOverrides?.topP,
        minP: conv.generationOverrides?.minP,
        repeatPenalty: conv.generationOverrides?.repeatPenalty,
        maxTokens: conv.generationOverrides?.maxTokens,
        onToken: (ev) => {
          const split = splitThinkingAndContent(ev.accumulatedText, ev.reasoningContent, {
            isStreaming: true,
          });
          set({
            streamingText: split.content,
            streamingReasoning: split.reasoning,
            isStreamingThinking:
              Boolean(ev.isThinking) ||
              split.isThinking ||
              (split.hasReasoning && split.content.length === 0),
            liveTokensPerSec: Number(ev.liveTokensPerSecond.toFixed(1)),
          });
        },
      });

      const finalSplit = splitThinkingAndContent(res.content, res.reasoningContent, {
        isStreaming: false,
      });
      const hasContent = finalSplit.content.trim().length > 0;
      const hasReasoning = finalSplit.reasoning.trim().length > 0;

      if (res.stoppedByUser && !hasContent && !hasReasoning) {
        set({
          messages: db.listMessages(convId),
          isGenerating: false,
          streamingText: '',
          streamingReasoning: '',
          isStreamingThinking: false,
          liveTokensPerSec: null,
          ...(hasMedia ? { visionStatus: get().visionEnabled ? 'ready' : 'idle' } : {}),
        });
        return;
      }

      const assistantMsg: ChatMessage = {
        id: nextMessageId('a'),
        conversationId: convId,
        role: 'assistant',
        content: finalSplit.content,
        reasoningContent: finalSplit.reasoning || undefined,
        createdAt: nextMessageTimestamp(),
        metrics: {
          metricSource: 'measured',
          promptTokens: res.timings.promptTokens,
          generatedTokens: res.timings.predictedTokens,
          promptTokensPerSecond: Number(res.timings.promptTokensPerSecond.toFixed(1)),
          generationTokensPerSecond: Number(res.timings.generationTokensPerSecond.toFixed(1)),
          durationMs: res.timings.predictedMs,
        },
      };

      await db.saveMessage(assistantMsg);
      set({
        messages: db.listMessages(convId),
        isGenerating: false,
        streamingText: '',
        streamingReasoning: '',
        isStreamingThinking: false,
        liveTokensPerSec: assistantMsg.metrics?.generationTokensPerSecond ?? null,
        ...(hasMedia ? { visionStatus: get().visionEnabled ? 'ready' : 'idle' } : {}),
      });
    } catch (err) {
      set({
        messages: db.listMessages(convId),
        isGenerating: false,
        streamingText: '',
        streamingReasoning: '',
        isStreamingThinking: false,
        liveTokensPerSec: null,
        lastError: err instanceof Error ? err.message : String(err),
        ...(hasMedia ? { visionStatus: get().visionEnabled ? 'ready' : 'error' } : {}),
      });
    }
  };

  return {
    initialized: false,
    deviceProfile: null,
    installedModels: [],
    loadedModel: null,
    loadedModelMeta: null,
    activeOptimizationPlan: null,
    loadingProgress: null,
    lastError: null,

    visionEnabled: false,
    visionStatus: 'idle',
    pendingAttachments: [],
    documents: [],
    attachedDocumentIds: [],
    documentRefCounts: {},
    isImportingDocuments: false,
    documentError: null,
    documentWarning: null,

    conversations: [],
    activeConversationId: null,
    messages: [],
    personas: [],
    isGenerating: false,
    streamingText: '',
    streamingReasoning: '',
    isStreamingThinking: false,
    liveTokensPerSec: null,

    hfSearchResults: [],
    hfRepoFiles: {},
    downloads: [],
    hasHfToken: false,

    benchmarks: [],
    benchmarkStatus: null,
    settings: { ...DEFAULT_APP_SETTINGS },

    engine: defaultEngine,
    db: defaultDb,
    optimizer: defaultOptimizer,
    tokenStore: defaultTokenStore,
    modelLibrary: defaultModelLibrary,
    downloadManager: defaultDownloadManager,
    documentPicker: defaultDocumentPicker,
    documentStorage: defaultDocumentStorage,
    documentRepository: defaultDocumentRepository,
    documentImportService: defaultDocumentImportService,

    bootstrap: async (profiler) => {
      const { db, tokenStore, modelLibrary } = get();
      await db.init();
      const token = await tokenStore.getHuggingFaceToken();
      const persistedModels = db.listModels();
      modelLibrary.hydrate(persistedModels);

      const conversations = db.listConversations();
      const activeId = conversations[0]?.id ?? null;

      set({
        initialized: true,
        installedModels: persistedModels,
        conversations,
        activeConversationId: activeId,
        messages: activeId ? db.listMessages(activeId) : [],
        personas: db.listPersonas(),
        benchmarks: db.listBenchmarks(),
        settings: db.getSettings(),
        hasHfToken: Boolean(token),
      });

      try {
        await get().refreshDocuments();
      } catch {
        // Non-fatal in headless test environments without native SQLite
      }

      if (profiler) {
        await get().refreshDeviceProfile(profiler);
      }
    },

    refreshDeviceProfile: async (profiler) => {
      try {
        const profile = await profiler.profileDevice();
        set({ deviceProfile: profile });
      } catch (err) {
        set({ lastError: err instanceof Error ? err.message : String(err) });
      }
    },

    computeOptimizationPlan: (model) => {
      const { deviceProfile, optimizer } = get();
      if (!deviceProfile) return null;
      const plan = optimizer.generatePlan(model, deviceProfile);
      set({ activeOptimizationPlan: plan });
      return plan;
    },

    loadModelWithTier: async (
      model,
      tier,
      customOverrides,
      allowUnsafeOverride = false,
    ) => {
      const { deviceProfile, optimizer, engine, settings } = get();
      set({ lastError: null, loadingProgress: 0, visionEnabled: false, visionStatus: 'idle' });

      try {
        let config: InferenceConfig;
        if (deviceProfile) {
          const plan = optimizer.generatePlan(model, deviceProfile);
          set({ activeOptimizationPlan: plan });

          const selectedProfile = plan.profiles[tier];
          config = {
            ...selectedProfile.inferenceConfig,
            ...settings.advancedOverrides,
            ...customOverrides,
            modelPath: model.filePath,
          };

          const validation = optimizer.validateCustomConfig(model, deviceProfile, config);
          if (!validation.safeToLoad && !allowUnsafeOverride) {
            set({
              loadingProgress: null,
              lastError:
                validation.warning ??
                plan.incompatibilityReason ??
                'Selected configuration exceeds safe device memory ceiling.',
            });
            return;
          }
        } else {
          config = {
            modelPath: model.filePath,
            backend: 'cpu_arm64_neon',
            contextLength: 2048,
            maxTokens: 512,
            gpuLayers: 0,
            threads: 4,
            batchSize: 256,
            microBatchSize: 128,
            kvCacheTypeK: 'f16',
            kvCacheTypeV: 'f16',
            flashAttention: 'auto',
            useMmap: true,
            useMlock: false,
            ctxShift: true,
            temperature: 0.7,
            topK: 40,
            topP: 0.9,
            minP: 0.05,
            repeatPenalty: 1.1,
            ...settings.advancedOverrides,
            ...customOverrides,
          };
        }

        const loaded = await engine.loadModel(config, (progress) => {
          set({ loadingProgress: progress });
        });

        set({
          loadedModel: loaded,
          loadedModelMeta: model,
          loadingProgress: null,
          visionEnabled: false,
          visionStatus: 'idle',
        });
      } catch (err) {
        set({
          loadingProgress: null,
          visionEnabled: false,
          visionStatus: 'error',
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
    },

    unloadCurrentModel: async () => {
      await get().engine.unloadModel();
      set({
        loadedModel: null,
        loadedModelMeta: null,
        liveTokensPerSec: null,
        visionEnabled: false,
        visionStatus: 'idle',
      });
    },

    addPendingAttachment: (attachment) => {
      const current = get().pendingAttachments;
      if (current.length >= MAX_IMAGES_PER_MESSAGE) {
        set({
          lastError: `Stage 8B-1 supports up to ${MAX_IMAGES_PER_MESSAGE} image per message for mobile memory safety. Remove the existing image first.`,
        });
        return false;
      }
      set({ pendingAttachments: [...current, attachment], lastError: null });
      return true;
    },

    removePendingAttachment: (attachmentId) => {
      set((prev) => ({
        pendingAttachments: prev.pendingAttachments.filter((a) => a.id !== attachmentId),
      }));
    },

    clearPendingAttachments: () => set({ pendingAttachments: [] }),

    attachMmprojToModel: async (modelId, projector, options = {}) => {
      const { db, installedModels, loadedModelMeta, deviceProfile, activeOptimizationPlan } = get();
      const target = installedModels.find((m) => m.id === modelId);
      if (!target) {
        return { ok: false, reason: 'Target model was not found in the local library.' };
      }

      const compat = checkProjectorCompatibility(target, projector);
      if (!compat.compatible && !options.allowUnverifiedPair) {
        set({ lastError: compat.reason });
        return { ok: false, reason: compat.reason };
      }

      if (deviceProfile) {
        const textFootprint =
          activeOptimizationPlan?.modelId === modelId
            ? activeOptimizationPlan.profiles[activeOptimizationPlan.recommendedTier].memoryEstimate
                .totalModelFootprintBytes
            : target.fileSizeBytes;
        const fitCheck = canFitVisionOverhead(textFootprint, projector.fileSizeBytes, deviceProfile);
        if (!fitCheck.fits) {
          set({ lastError: fitCheck.message });
          return { ok: false, reason: fitCheck.message };
        }
      }

      const linkedProjector: InstalledProjector = {
        ...projector,
        attachedModelId: modelId,
      };
      const updatedModel: InstalledModel = {
        ...target,
        mmproj: linkedProjector,
      };
      const updatedList = installedModels.map((m) => (m.id === modelId ? updatedModel : m));
      await db.saveModels(updatedList);
      set({
        installedModels: updatedList,
        ...(loadedModelMeta?.id === modelId ? { loadedModelMeta: updatedModel } : {}),
        lastError: null,
      });
      return { ok: true, reason: compat.reason };
    },

    importMmprojForModel: async (modelId) => {
      const { documentPicker, isGenerating, engine, installedModels } = get();
      if (isGenerating || engine.isGenerating()) {
        set({
          lastError: 'Stop active generation before attaching or replacing a multimodal projector.',
        });
        return null;
      }
      set({ lastError: null });
      try {
        const projector = await importMmprojViaPicker(documentPicker, modelId);
        if (!projector) return null;
        const result = await get().attachMmprojToModel(modelId, projector);
        if (!result.ok) {
          // Clean up rejected copied file unless another installed model references it
          const referenced = installedModels.some((m) => m.mmproj?.filePath === projector.filePath);
          if (!referenced) {
            await removeLocalFileIfExists(projector.filePath);
          }
          return null;
        }
        return projector;
      } catch (err) {
        set({ lastError: err instanceof Error ? err.message : String(err) });
        return null;
      }
    },

    removeMmprojFromModel: async (modelId) => {
      const { db, installedModels, loadedModelMeta, isGenerating, engine } = get();
      if (isGenerating || engine.isGenerating()) {
        set({
          lastError: 'Stop active generation before removing a multimodal projector.',
        });
        return;
      }
      const target = installedModels.find((m) => m.id === modelId);
      const removedPath = target?.mmproj?.filePath;

      if (loadedModelMeta?.id === modelId) {
        await get().releaseVisionForLoadedModel();
      }
      const updatedList = installedModels.map((m) =>
        m.id === modelId ? { ...m, mmproj: undefined } : m,
      );
      await db.saveModels(updatedList);
      set({
        installedModels: updatedList,
        ...(loadedModelMeta?.id === modelId
          ? { loadedModelMeta: { ...loadedModelMeta, mmproj: undefined } }
          : {}),
      });

      if (removedPath) {
        const stillReferenced = updatedList.some((m) => m.mmproj?.filePath === removedPath);
        if (!stillReferenced) {
          await removeLocalFileIfExists(removedPath);
        }
      }
    },

    initializeVisionForLoadedModel: async () => {
      const { engine, loadedModel, loadedModelMeta, visionEnabled, isGenerating } = get();
      if (!loadedModel || !loadedModelMeta) {
        set({
          visionEnabled: false,
          visionStatus: 'error',
          lastError: 'Load a GGUF model before initializing vision support.',
        });
        return false;
      }
      if (!loadedModelMeta.mmproj) {
        set({
          visionEnabled: false,
          visionStatus: 'error',
          lastError: `No mmproj projector is attached to "${loadedModelMeta.name}". Import the matching mmproj GGUF in Model Library.`,
        });
        return false;
      }
      // Fast path: already initialized on a ctxShift: false context — avoid unnecessary reload.
      if (visionEnabled && loadedModel.visionSupported && !loadedModel.config.ctxShift) {
        return true;
      }
      if (typeof engine.initMultimodal !== 'function') {
        set({
          visionEnabled: false,
          visionStatus: 'error',
          lastError: 'Current inference engine does not support local multimodal vision.',
        });
        return false;
      }

      set({ visionStatus: 'initializing', lastError: null });

      let activeLoadedState = loadedModel;
      // Upstream llama.rn requires ctx_shift: false for multimodal vision because
      // context shifting can invalidate media-token positions.
      if (activeLoadedState.config.ctxShift) {
        try {
          if (isGenerating || engine.isGenerating()) {
            await engine.stopGeneration();
          }
          const correctedConfig = {
            ...activeLoadedState.config,
            ctxShift: false,
          };
          await engine.unloadModel();
          activeLoadedState = await engine.loadModel(correctedConfig);
          set({
            loadedModel: activeLoadedState,
            visionEnabled: false,
            visionStatus: 'initializing',
          });
        } catch (err) {
          set({
            loadedModel: null,
            loadedModelMeta: null,
            visionEnabled: false,
            visionStatus: 'error',
            lastError: `Failed to reload model with context shifting disabled for vision: ${
              err instanceof Error ? err.message : String(err)
            }`,
          });
          return false;
        }
      }

      try {
        const res = await engine.initMultimodal({
          mmprojPath: loadedModelMeta.mmproj.filePath,
          useGpu: activeLoadedState.gpuActive,
        });
        if (!res.enabled || !res.vision) {
          set({
            visionEnabled: false,
            visionStatus: 'error',
            loadedModel: engine.getLoadedState() ?? activeLoadedState,
            lastError: 'Multimodal projector did not enable vision support on this device.',
          });
          return false;
        }
        set({
          visionEnabled: true,
          visionStatus: 'ready',
          loadedModel: engine.getLoadedState() ?? activeLoadedState,
        });
        return true;
      } catch (err) {
        set({
          visionEnabled: false,
          visionStatus: 'error',
          loadedModel: engine.getLoadedState() ?? activeLoadedState,
          lastError: err instanceof Error ? err.message : String(err),
        });
        return false;
      }
    },

    releaseVisionForLoadedModel: async () => {
      const { engine, loadedModel } = get();
      if (typeof engine.releaseMultimodal === 'function') {
        try {
          await engine.releaseMultimodal();
        } catch {
          // Best-effort cleanup
        }
      }
      set({
        visionEnabled: false,
        visionStatus: 'idle',
        ...(loadedModel ? { loadedModel: engine.getLoadedState() ?? loadedModel } : {}),
      });
    },

    createConversation: async (personaId) => {
      const { db, personas, loadedModelMeta } = get();
      const persona = personas.find((p) => p.id === personaId) ?? personas[0];
      const now = new Date().toISOString();
      const conv: Conversation = {
        id: `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: 'New Conversation',
        modelId: loadedModelMeta?.id,
        personaId: persona?.id,
        systemPrompt:
          persona?.systemPrompt ??
          'You are LocalMind AI, a helpful assistant running completely offline on this device.',
        generationOverrides: persona?.defaultTemperature
          ? { temperature: persona.defaultTemperature }
          : undefined,
        createdAt: now,
        updatedAt: now,
      };
      await db.saveConversation(conv);
      await get().engine.clearContext(false);
      set({
        conversations: db.listConversations(),
        activeConversationId: conv.id,
        messages: [],
        pendingAttachments: [],
      });
      return conv;
    },

    selectConversation: (conversationId) => {
      const { db } = get();
      set({
        activeConversationId: conversationId,
        messages: db.listMessages(conversationId),
        documentError: null,
        documentWarning: null,
      });
      void get().refreshDocuments();
    },

    deleteConversation: async (conversationId) => {
      const { db, activeConversationId } = get();
      const doomedPaths = new Set<string>();
      for (const msg of db.listMessages(conversationId)) {
        for (const att of msg.attachments ?? []) {
          if (att.localPath) {
            doomedPaths.add(att.localPath);
          }
        }
      }

      await db.deleteConversation(conversationId);
      try {
        await get().documentRepository.removeAllLinksForConversation(conversationId);
      } catch {
        // Non-fatal if document tables are unavailable in mock environments
      }
      const remaining = db.listConversations();

      if (doomedPaths.size > 0) {
        const stillReferenced = new Set<string>();
        for (const conv of remaining) {
          for (const msg of db.listMessages(conv.id)) {
            for (const att of msg.attachments ?? []) {
              if (att.localPath) {
                stillReferenced.add(att.localPath);
              }
            }
          }
        }
        for (const candidate of doomedPaths) {
          if (!stillReferenced.has(candidate)) {
            await removeLocalFileIfExists(candidate);
          }
        }
      }

      const nextId =
        activeConversationId === conversationId ? remaining[0]?.id ?? null : activeConversationId;
      set({
        conversations: remaining,
        activeConversationId: nextId,
        messages: nextId ? db.listMessages(nextId) : [],
      });
      try {
        await get().refreshDocuments();
      } catch {
        // Non-fatal in mock environments
      }
    },

    updateConversationSettings: async (conversationId, patch) => {
      const { db, conversations } = get();
      const existing = conversations.find((c) => c.id === conversationId);
      if (!existing) return;
      const updated: Conversation = {
        ...existing,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      await db.saveConversation(updated);
      set({ conversations: db.listConversations() });
    },

    sendMessage: async (userText, explicitAttachments) => {
      const trimmed = userText.trim();
      const state = get();
      const attachmentsToSend = explicitAttachments ?? state.pendingAttachments;

      if (!trimmed && attachmentsToSend.length === 0) return;
      if (state.isGenerating) return;
      if (!state.loadedModel) {
        set({ lastError: 'Load a GGUF model from the Models tab before sending a message.' });
        return;
      }

      if (attachmentsToSend.length > MAX_IMAGES_PER_MESSAGE) {
        set({
          lastError: `Up to ${MAX_IMAGES_PER_MESSAGE} image can be sent per message for mobile memory safety.`,
        });
        return;
      }

      let mediaPaths: string[] | undefined;
      if (attachmentsToSend.length > 0) {
        const visionOk = await get().initializeVisionForLoadedModel();
        if (!visionOk) {
          return;
        }
        mediaPaths = attachmentsToSend.map((a) => a.localPath);
      }

      const fresh = get();
      let convId = fresh.activeConversationId;
      let conv = fresh.conversations.find((c) => c.id === convId);
      if (!conv) {
        conv = await fresh.createConversation();
        convId = conv.id;
      }

      const messageContent = trimmed || 'Describe the attached image.';
      const metadataOnlyAttachments: ImageAttachment[] | undefined =
        attachmentsToSend.length > 0
          ? attachmentsToSend.map((a) => ({
              id: a.id,
              kind: 'image' as const,
              name: a.name,
              localPath: a.localPath,
              mimeType: a.mimeType,
              sizeBytes: a.sizeBytes,
              createdAt: a.createdAt,
            }))
          : undefined;

      const userMsg: ChatMessage = {
        id: nextMessageId('u'),
        conversationId: convId!,
        role: 'user',
        content: messageContent,
        ...(metadataOnlyAttachments ? { attachments: metadataOnlyAttachments } : {}),
        createdAt: nextMessageTimestamp(),
      };

      await fresh.db.saveMessage(userMsg);
      set({ pendingAttachments: [] });

      if (conv.title === 'New Conversation') {
        await fresh.updateConversationSettings(conv.id, {
          title: messageContent.slice(0, 48),
        });
        conv = get().conversations.find((c) => c.id === convId) ?? conv;
      }

      await generateAssistantReply(conv, mediaPaths);
    },

    stopGeneration: async () => {
      await get().engine.stopGeneration();
      set({
        isGenerating: false,
        isStreamingThinking: false,
        visionStatus: get().visionEnabled ? 'ready' : 'idle',
      });
    },

    editMessageAndRegenerate: async (messageId, newContent) => {
      const trimmed = newContent.trim();
      if (!trimmed) return;

      const state = get();
      if (state.isGenerating) return;
      if (!state.activeConversationId) return;
      if (!state.loadedModel) {
        set({ lastError: 'Load a GGUF model from the Models tab before regenerating a response.' });
        return;
      }

      const conv = state.conversations.find((c) => c.id === state.activeConversationId);
      if (!conv) return;

      const msgs = state.db.listMessages(state.activeConversationId);
      const target = msgs.find((m) => m.id === messageId);
      if (!target || target.role !== 'user') return;

      await state.db.truncateMessagesAfter(state.activeConversationId, messageId);
      await state.db.saveMessage({
        ...target,
        content: trimmed,
        updatedAt: new Date().toISOString(),
      });

      const mediaPaths = target.attachments?.map((a) => a.localPath);
      if (mediaPaths && mediaPaths.length > 0) {
        const visionOk = await get().initializeVisionForLoadedModel();
        if (!visionOk) return;
      }

      await generateAssistantReply(conv, mediaPaths);
    },

    regenerateLastResponse: async (assistantMessageId) => {
      const state = get();
      if (state.isGenerating) return;
      if (!state.activeConversationId) return;
      if (!state.loadedModel) {
        set({ lastError: 'Load a GGUF model from the Models tab before regenerating a response.' });
        return;
      }

      const conv = state.conversations.find((c) => c.id === state.activeConversationId);
      if (!conv) return;

      const msgs = state.db.listMessages(state.activeConversationId);
      let targetUser: ChatMessage | undefined;

      if (assistantMessageId) {
        const assistantIdx = msgs.findIndex(
          (m) => m.id === assistantMessageId && m.role === 'assistant',
        );
        if (assistantIdx === -1) return;
        for (let i = assistantIdx - 1; i >= 0; i -= 1) {
          if (msgs[i].role === 'user') {
            targetUser = msgs[i];
            break;
          }
        }
      } else {
        targetUser = [...msgs].reverse().find((m) => m.role === 'user');
      }

      if (!targetUser) return;

      await state.db.truncateMessagesAfter(state.activeConversationId, targetUser.id);
      const mediaPaths = targetUser.attachments?.map((a) => a.localPath);
      if (mediaPaths && mediaPaths.length > 0) {
        const visionOk = await get().initializeVisionForLoadedModel();
        if (!visionOk) return;
      }

      await generateAssistantReply(conv, mediaPaths);
    },

    importLocalGgufFromPicker: async () => {
      const { documentPicker, modelLibrary } = get();
      set({ lastError: null });
      try {
        const imported = await importGgufViaPicker(documentPicker, modelLibrary);
        if (!imported) return null;
        await get().registerInstalledModel(imported);
        return imported;
      } catch (err) {
        set({ lastError: err instanceof Error ? err.message : String(err) });
        return null;
      }
    },

    searchHuggingFace: async (query) => {
      const { settings, tokenStore } = get();
      if (!settings.allowNetworkForDownloads) {
        set({ lastError: 'Network access for model downloads is disabled in Privacy Settings.' });
        return;
      }
      try {
        const client = new HuggingFaceClient({
          getToken: () => tokenStore.getHuggingFaceToken(),
        });
        const results = await client.searchGgufModels(query);
        set({ hfSearchResults: results, lastError: null });
      } catch (err) {
        set({ lastError: err instanceof Error ? err.message : String(err) });
      }
    },

    fetchHuggingFaceFiles: async (repoId) => {
      const { settings, tokenStore, hfRepoFiles } = get();
      if (!settings.allowNetworkForDownloads) {
        set({ lastError: 'Network access for model downloads is disabled in Privacy Settings.' });
        return;
      }
      try {
        const client = new HuggingFaceClient({
          getToken: () => tokenStore.getHuggingFaceToken(),
        });
        const files = await client.listRepositoryGgufFiles(repoId);
        set({ hfRepoFiles: { ...hfRepoFiles, [repoId]: files }, lastError: null });
      } catch (err) {
        set({ lastError: err instanceof Error ? err.message : String(err) });
      }
    },

    startHfFileDownload: async (file) => {
      const { settings, downloadManager, modelLibrary } = get();
      if (!settings.allowNetworkForDownloads) {
        set({ lastError: 'Network access for model downloads is disabled in Privacy Settings.' });
        return null;
      }

      const safeFilename = file.filename.replace(/[^\w.-]/g, '_');
      const destinationPath = `${getModelsDirectoryPath()}/${safeFilename}`;
      const taskId = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      set({ lastError: null });
      const result = await downloadManager.startDownload({
        id: taskId,
        repoId: file.repoId,
        filename: file.filename,
        url: file.downloadUrl,
        destinationPath,
        expectedBytes: file.sizeBytes,
        expectedSha256: file.lfsSha256,
      });

      if (result.status === 'completed') {
        try {
          const imported = await modelLibrary.importLocalGguf({
            id: `hf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            filePath: destinationPath,
            source: 'huggingface',
            hfRepoId: file.repoId,
            hfFilename: file.filename,
            sha256: file.lfsSha256,
          });
          await get().registerInstalledModel(imported);
        } catch (err) {
          set({ lastError: err instanceof Error ? err.message : String(err) });
        }
      } else if (result.status === 'failed' && result.error) {
        set({ lastError: result.error });
      }

      return result;
    },

    pauseDownload: async (taskId) => {
      await get().downloadManager.pauseDownload(taskId);
    },

    resumeDownload: async (taskId) => {
      const { downloadManager, modelLibrary } = get();
      const result = await downloadManager.resumeDownload(taskId);
      if (result.status === 'completed') {
        const imported = await modelLibrary.importLocalGguf({
          id: `hf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          filePath: result.destinationPath,
          source: 'huggingface',
          hfRepoId: result.repoId,
          hfFilename: result.filename,
          sha256: result.expectedSha256,
        });
        await get().registerInstalledModel(imported);
      }
    },

    cancelDownload: async (taskId) => {
      await get().downloadManager.cancelDownload(taskId);
    },

    saveHuggingFaceToken: async (token) => {
      await get().tokenStore.saveHuggingFaceToken(token);
      set({ hasHfToken: token.trim().length > 0 });
    },

    registerInstalledModel: async (model) => {
      const { db, installedModels } = get();
      const updated = [model, ...installedModels.filter((m) => m.id !== model.id)];
      await db.saveModels(updated);
      set({ installedModels: updated });
    },

    removeInstalledModel: async (modelId) => {
      const { db, installedModels, loadedModelMeta, modelLibrary } = get();
      if (loadedModelMeta?.id === modelId) {
        await get().unloadCurrentModel();
      }
      await modelLibrary.deleteModel(modelId).catch(() => false);
      const updated = installedModels.filter((m) => m.id !== modelId);
      await db.saveModels(updated);
      set({ installedModels: updated });
    },

    runModelBenchmark: async (model, tier, profiler, includeQualityPrompts = false) => {
      const { deviceProfile, optimizer, engine, db } = get();
      const activeDevice = deviceProfile ?? (await profiler.profileDevice());
      const plan = optimizer.generatePlan(model, activeDevice);
      const config = plan.profiles[tier].inferenceConfig;

      const runner = new BenchmarkRunner(engine, profiler);
      set({ benchmarkStatus: 'Starting benchmark...', lastError: null });
      try {
        const record = await runner.runBenchmark(model, activeDevice, config, {
          includeQualityPrompts,
          onStatusChange: (status) => set({ benchmarkStatus: status }),
        });
        await db.addBenchmark(record);
        set({
          benchmarks: db.listBenchmarks(),
          benchmarkStatus: null,
        });
        return record;
      } catch (err) {
        set({
          benchmarkStatus: null,
          lastError: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    },

    updateSettings: async (patch) => {
      const updated = await get().db.saveSettings(patch);
      set({ settings: updated });
    },

    exportBackup: () => get().db.exportBackupJson(),

    importBackup: async (rawJson) => {
      const { db } = get();
      await db.importBackupJson(rawJson);
      set({
        conversations: db.listConversations(),
        benchmarks: db.listBenchmarks(),
      });
    },

    refreshDocuments: async () => {
      const reqSeq = ++documentRefreshSeq;
      const { documentRepository, activeConversationId } = get();
      const [documents, refCounts, attached] = await Promise.all([
        documentRepository.listDocuments(),
        documentRepository.getReferenceCounts(),
        activeConversationId
          ? documentRepository.listDocumentsForConversation(activeConversationId)
          : Promise.resolve([]),
      ]);
      if (reqSeq !== documentRefreshSeq || get().activeConversationId !== activeConversationId) {
        return;
      }
      set({
        documents,
        documentRefCounts: refCounts,
        attachedDocumentIds: attached.map((d) => d.id),
      });
    },

    importDocumentsFromPicker: async () => {
      if (get().isImportingDocuments) return;
      const { documentImportService, documentPicker, activeConversationId } = get();
      const initiatingConversationId = activeConversationId;
      set({ isImportingDocuments: true, documentError: null, documentWarning: null });
      try {
        const result = await documentImportService.importFromPicker(documentPicker, {
          attachToConversationId: initiatingConversationId ?? undefined,
        });
        await get().refreshDocuments();

        if (get().activeConversationId !== initiatingConversationId) {
          return;
        }

        const errorParts: string[] = [];
        const warningParts: string[] = [];
        for (const err of result.errors) {
          const split = splitErrorAndCleanupWarning(err.message);
          errorParts.push(`${err.fileName}: ${split.error}`);
          if (split.warning) {
            warningParts.push(`${err.fileName}: ${split.warning}`);
          }
        }
        for (const warn of result.warnings ?? []) {
          warningParts.push(`${warn.fileName}: ${warn.message}`);
        }

        if (errorParts.length > 0 || warningParts.length > 0) {
          set({
            documentError: errorParts.length > 0 ? errorParts.join(' • ') : null,
            documentWarning: warningParts.length > 0 ? warningParts.join(' • ') : null,
          });
        }
      } catch (err) {
        if (get().activeConversationId === initiatingConversationId) {
          const raw = err instanceof Error ? err.message : String(err);
          const split = splitErrorAndCleanupWarning(raw);
          set({
            documentError: split.error,
            documentWarning: split.warning,
          });
        }
      } finally {
        set({ isImportingDocuments: false });
      }
    },

    attachDocumentToConversation: async (documentId) => {
      const { documentRepository, activeConversationId } = get();
      const initiatingConversationId = activeConversationId;
      if (!initiatingConversationId) {
        set({ documentError: 'Create or select a conversation before attaching a document.' });
        return;
      }
      try {
        await documentRepository.attachToConversation(initiatingConversationId, documentId);
        await get().refreshDocuments();
      } catch (err) {
        if (get().activeConversationId === initiatingConversationId) {
          set({ documentError: err instanceof Error ? err.message : String(err) });
        }
      }
    },

    detachDocumentFromConversation: async (documentId) => {
      const { documentRepository, activeConversationId } = get();
      const initiatingConversationId = activeConversationId;
      if (!initiatingConversationId) return;
      try {
        await documentRepository.detachFromConversation(initiatingConversationId, documentId);
        await get().refreshDocuments();
      } catch (err) {
        if (get().activeConversationId === initiatingConversationId) {
          set({ documentError: err instanceof Error ? err.message : String(err) });
        }
      }
    },

    deleteDocument: async (documentId) => {
      const { documentRepository, documentStorage, activeConversationId } = get();
      const initiatingConversationId = activeConversationId;
      try {
        const outcome = await documentRepository.deleteDocumentSafely(documentId, documentStorage);
        if (!outcome.deleted) {
          if (get().activeConversationId === initiatingConversationId) {
            set({ documentError: outcome.reason ?? 'Could not delete document.' });
          }
          return outcome;
        }
        await get().refreshDocuments();
        if (get().activeConversationId === initiatingConversationId) {
          const delWarning = (outcome as { warning?: string }).warning ?? null;
          set({ documentError: null, documentWarning: delWarning });
        }
        return outcome;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (get().activeConversationId === initiatingConversationId) {
          set({ documentError: message });
        }
        return { deleted: false, reason: message };
      }
    },

    clearDocumentError: () => set({ documentError: null }),

    clearDocumentWarning: () => set({ documentWarning: null }),

    clearError: () => set({ lastError: null }),
  };
});
