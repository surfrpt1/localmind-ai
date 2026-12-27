import { create } from 'zustand';
import { BenchmarkRunner } from '../benchmark/BenchmarkRunner';
import { DeviceProfiler } from '../hardware/DeviceProfiler';
import { IInferenceEngine, LoadedModelState } from '../inference/InferenceEngine';
import { LlamaRnEngine } from '../inference/LlamaRnEngine';
import { HuggingFaceClient } from '../models/HuggingFaceClient';
import { ModelOptimizer } from '../optimization/ModelOptimizer';
import { DEFAULT_APP_SETTINGS, LocalDatabase } from '../storage/LocalDatabase';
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
  InferenceConfig,
  InstalledModel,
  OptimizationPlan,
  OptimizationTier,
  Persona,
} from '../types';

export interface AppState {
  initialized: boolean;
  deviceProfile: DeviceProfile | null;
  installedModels: InstalledModel[];
  loadedModel: LoadedModelState | null;
  loadedModelMeta: InstalledModel | null;
  activeOptimizationPlan: OptimizationPlan | null;
  loadingProgress: number | null;
  lastError: string | null;

  // Chat state
  conversations: Conversation[];
  activeConversationId: string | null;
  messages: ChatMessage[];
  personas: Persona[];
  isGenerating: boolean;
  streamingText: string;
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

  // Actions
  bootstrap: (profiler?: DeviceProfiler) => Promise<void>;
  refreshDeviceProfile: (profiler: DeviceProfiler) => Promise<void>;
  computeOptimizationPlan: (model: InstalledModel) => OptimizationPlan | null;
  loadModelWithTier: (
    model: InstalledModel,
    tier: OptimizationTier,
    customOverrides?: Partial<InferenceConfig>,
  ) => Promise<void>;
  unloadCurrentModel: () => Promise<void>;

  createConversation: (personaId?: string) => Promise<Conversation>;
  selectConversation: (conversationId: string) => void;
  deleteConversation: (conversationId: string) => Promise<void>;
  updateConversationSettings: (
    conversationId: string,
    patch: Partial<Pick<Conversation, 'title' | 'systemPrompt' | 'generationOverrides'>>,
  ) => Promise<void>;

  sendMessage: (userText: string) => Promise<void>;
  stopGeneration: () => Promise<void>;
  editMessageAndRegenerate: (messageId: string, newContent: string) => Promise<void>;
  regenerateLastResponse: () => Promise<void>;

  searchHuggingFace: (query: string) => Promise<void>;
  fetchHuggingFaceFiles: (repoId: string) => Promise<void>;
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
  clearError: () => void;
}

const defaultEngine = new LlamaRnEngine();
const defaultDb = new LocalDatabase();
const defaultOptimizer = new ModelOptimizer();
const defaultTokenStore = new SecureTokenStore();

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  deviceProfile: null,
  installedModels: [],
  loadedModel: null,
  loadedModelMeta: null,
  activeOptimizationPlan: null,
  loadingProgress: null,
  lastError: null,

  conversations: [],
  activeConversationId: null,
  messages: [],
  personas: [],
  isGenerating: false,
  streamingText: '',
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

  bootstrap: async (profiler) => {
    const { db, tokenStore } = get();
    await db.init();
    const token = await tokenStore.getHuggingFaceToken();
    const conversations = db.listConversations();
    const activeId = conversations[0]?.id ?? null;

    set({
      initialized: true,
      installedModels: db.listModels(),
      conversations,
      activeConversationId: activeId,
      messages: activeId ? db.listMessages(activeId) : [],
      personas: db.listPersonas(),
      benchmarks: db.listBenchmarks(),
      settings: db.getSettings(),
      hasHfToken: Boolean(token),
    });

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

  loadModelWithTier: async (model, tier, customOverrides) => {
    const { deviceProfile, optimizer, engine, settings } = get();
    set({ lastError: null, loadingProgress: 0 });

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
          kvCacheTypeK: 'q8_0',
          kvCacheTypeV: 'q8_0',
          flashAttention: 'off',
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
      });
    } catch (err) {
      set({
        loadingProgress: null,
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  unloadCurrentModel: async () => {
    await get().engine.unloadModel();
    set({ loadedModel: null, loadedModelMeta: null, liveTokensPerSec: null });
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
    });
    return conv;
  },

  selectConversation: (conversationId) => {
    const { db } = get();
    set({
      activeConversationId: conversationId,
      messages: db.listMessages(conversationId),
    });
  },

  deleteConversation: async (conversationId) => {
    const { db, activeConversationId } = get();
    await db.deleteConversation(conversationId);
    const remaining = db.listConversations();
    const nextId =
      activeConversationId === conversationId ? remaining[0]?.id ?? null : activeConversationId;
    set({
      conversations: remaining,
      activeConversationId: nextId,
      messages: nextId ? db.listMessages(nextId) : [],
    });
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

  sendMessage: async (userText) => {
    const trimmed = userText.trim();
    if (!trimmed) return;

    const state = get();
    if (!state.loadedModel) {
      set({ lastError: 'Load a GGUF model from the Models tab before sending a message.' });
      return;
    }

    let convId = state.activeConversationId;
    let conv = state.conversations.find((c) => c.id === convId);
    if (!conv) {
      conv = await state.createConversation();
      convId = conv.id;
    }

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-u`,
      conversationId: convId!,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    await state.db.saveMessage(userMsg);
    if (conv.title === 'New Conversation') {
      await state.updateConversationSettings(conv.id, {
        title: trimmed.slice(0, 48),
      });
    }

    const history = state.db.listMessages(convId!);
    set({
      messages: history,
      isGenerating: true,
      streamingText: '',
      liveTokensPerSec: null,
      lastError: null,
    });

    try {
      const promptMessages = [
        ...(conv.systemPrompt ? [{ role: 'system' as const, content: conv.systemPrompt }] : []),
        ...history.map((m) => ({ role: m.role, content: m.content })),
      ];

      const res = await state.engine.complete({
        messages: promptMessages,
        temperature: conv.generationOverrides?.temperature,
        topK: conv.generationOverrides?.topK,
        topP: conv.generationOverrides?.topP,
        minP: conv.generationOverrides?.minP,
        repeatPenalty: conv.generationOverrides?.repeatPenalty,
        maxTokens: conv.generationOverrides?.maxTokens,
        onToken: (ev) => {
          set({
            streamingText: ev.accumulatedText,
            liveTokensPerSec: Number(ev.liveTokensPerSecond.toFixed(1)),
          });
        },
      });

      const assistantMsg: ChatMessage = {
        id: `msg-${Date.now()}-a`,
        conversationId: convId!,
        role: 'assistant',
        content: res.content,
        reasoningContent: res.reasoningContent,
        createdAt: new Date().toISOString(),
        metrics: {
          metricSource: 'measured',
          promptTokens: res.timings.promptTokens,
          generatedTokens: res.timings.predictedTokens,
          promptTokensPerSecond: Number(res.timings.promptTokensPerSecond.toFixed(1)),
          generationTokensPerSecond: Number(res.timings.generationTokensPerSecond.toFixed(1)),
          durationMs: res.timings.predictedMs,
        },
      };

      await state.db.saveMessage(assistantMsg);
      set({
        messages: state.db.listMessages(convId!),
        isGenerating: false,
        streamingText: '',
        liveTokensPerSec: assistantMsg.metrics?.generationTokensPerSecond ?? null,
      });
    } catch (err) {
      set({
        isGenerating: false,
        streamingText: '',
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  stopGeneration: async () => {
    await get().engine.stopGeneration();
    set({ isGenerating: false });
  },

  editMessageAndRegenerate: async (messageId, newContent) => {
    const { activeConversationId, db } = get();
    if (!activeConversationId) return;
    const msgs = db.listMessages(activeConversationId);
    const target = msgs.find((m) => m.id === messageId);
    if (!target || target.role !== 'user') return;

    await db.truncateMessagesAfter(activeConversationId, messageId);
    // Remove target itself and re-send with updated content
    const remaining = db.listMessages(activeConversationId).filter((m) => m.id !== messageId);
    await db.saveMessage({ ...target, content: newContent, updatedAt: new Date().toISOString() });
    set({ messages: [...remaining] });
    await get().sendMessage(newContent);
  },

  regenerateLastResponse: async () => {
    const { activeConversationId, db } = get();
    if (!activeConversationId) return;
    const msgs = db.listMessages(activeConversationId);
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    await db.truncateMessagesAfter(activeConversationId, lastUser.id);
    set({ messages: db.listMessages(activeConversationId) });
    await get().sendMessage(lastUser.content);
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
    const { db, installedModels, loadedModelMeta } = get();
    if (loadedModelMeta?.id === modelId) {
      await get().unloadCurrentModel();
    }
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

  clearError: () => set({ lastError: null }),
}));
