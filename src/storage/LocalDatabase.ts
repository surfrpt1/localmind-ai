import {
  AppSettings,
  BenchmarkRecord,
  ChatMessage,
  Conversation,
  InstalledModel,
  Persona,
} from '../types';

export interface LocalBackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  conversations: Conversation[];
  messages: ChatMessage[];
  personas: Persona[];
  benchmarks: BenchmarkRecord[];
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  autoOptimizeOnLoad: true,
  defaultTier: 'BALANCED',
  allowNetworkForDownloads: true,
  telemetryEnabled: false,
  keepScreenAwakeDuringInference: true,
  advancedOverrides: {},
};

export const DEFAULT_PERSONAS: Persona[] = [
  {
    id: 'persona-balanced',
    name: 'LocalMind Assistant',
    description: 'Clear, direct general-purpose assistant running 100% locally.',
    systemPrompt:
      'You are LocalMind AI, a helpful, concise, and accurate assistant running completely offline on the user’s device.',
    defaultTemperature: 0.7,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'persona-coder',
    name: 'Systems & Code Engineer',
    description: 'Focused on clean, verifiable code with low temperature.',
    systemPrompt:
      'You are a senior software engineer. Provide clean, idiomatic, bug-free code and concise technical explanations.',
    defaultTemperature: 0.25,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'persona-writer',
    name: 'Editorial Writer',
    description: 'Polished prose for essays, notes, and structured summaries.',
    systemPrompt:
      'You are a skilled editor and writer. Write clear, engaging, well-structured prose without filler.',
    defaultTemperature: 0.8,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export interface KeyValuePersistence {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/**
 * In-memory persistence driver (used in unit tests or before SQLite mounts).
 */
export class InMemoryKeyValuePersistence implements KeyValuePersistence {
  private store = new Map<string, string>();
  async getItem(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }
  async setItem(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }
}

/**
 * Offline-first local database storing conversations, messages, personas,
 * installed model metadata, benchmark results, and settings strictly on-device.
 * Never transmits any user prompt or conversation over the network.
 */
export class LocalDatabase {
  private conversations: Conversation[] = [];
  private messages: ChatMessage[] = [];
  private personas: Persona[] = [...DEFAULT_PERSONAS];
  private models: InstalledModel[] = [];
  private benchmarks: BenchmarkRecord[] = [];
  private settings: AppSettings = { ...DEFAULT_APP_SETTINGS };

  constructor(
    private readonly persistence: KeyValuePersistence = new InMemoryKeyValuePersistence(),
  ) {}

  async init(): Promise<void> {
    const loadJson = async <T>(key: string, fallback: T): Promise<T> => {
      const raw = await this.persistence.getItem(key);
      if (!raw) return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    };

    this.conversations = await loadJson('lm_conversations', []);
    this.messages = await loadJson('lm_messages', []);
    this.personas = await loadJson('lm_personas', [...DEFAULT_PERSONAS]);
    this.models = await loadJson('lm_models', []);
    this.benchmarks = await loadJson('lm_benchmarks', []);
    const savedSettings = await loadJson<Partial<AppSettings>>('lm_settings', {});
    this.settings = {
      ...DEFAULT_APP_SETTINGS,
      ...savedSettings,
      telemetryEnabled: false, // Enforce privacy invariant
    };
  }

  private async persist(key: string, data: unknown): Promise<void> {
    await this.persistence.setItem(key, JSON.stringify(data));
  }

  // Conversations & Messages
  listConversations(): Conversation[] {
    return [...this.conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async saveConversation(conv: Conversation): Promise<void> {
    const idx = this.conversations.findIndex((c) => c.id === conv.id);
    if (idx >= 0) this.conversations[idx] = { ...conv };
    else this.conversations.push({ ...conv });
    await this.persist('lm_conversations', this.conversations);
  }

  async deleteConversation(conversationId: string): Promise<void> {
    this.conversations = this.conversations.filter((c) => c.id !== conversationId);
    this.messages = this.messages.filter((m) => m.conversationId !== conversationId);
    await Promise.all([
      this.persist('lm_conversations', this.conversations),
      this.persist('lm_messages', this.messages),
    ]);
  }

  listMessages(conversationId: string): ChatMessage[] {
    return this.messages
      .filter((m) => m.conversationId === conversationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async saveMessage(msg: ChatMessage): Promise<void> {
    const idx = this.messages.findIndex((m) => m.id === msg.id);
    if (idx >= 0) this.messages[idx] = { ...msg };
    else this.messages.push({ ...msg });
    await this.persist('lm_messages', this.messages);
  }

  async truncateMessagesAfter(conversationId: string, keepThroughMessageId: string): Promise<void> {
    const convMsgs = this.listMessages(conversationId);
    const pivotIdx = convMsgs.findIndex((m) => m.id === keepThroughMessageId);
    if (pivotIdx === -1) return;
    const dropIds = new Set(convMsgs.slice(pivotIdx + 1).map((m) => m.id));
    this.messages = this.messages.filter((m) => !dropIds.has(m.id));
    await this.persist('lm_messages', this.messages);
  }

  // Personas
  listPersonas(): Persona[] {
    return [...this.personas];
  }

  async savePersona(persona: Persona): Promise<void> {
    const idx = this.personas.findIndex((p) => p.id === persona.id);
    if (idx >= 0) this.personas[idx] = { ...persona };
    else this.personas.push({ ...persona });
    await this.persist('lm_personas', this.personas);
  }

  // Installed Models
  listModels(): InstalledModel[] {
    return [...this.models];
  }

  async saveModels(models: InstalledModel[]): Promise<void> {
    this.models = [...models];
    await this.persist('lm_models', this.models);
  }

  // Benchmarks
  listBenchmarks(): BenchmarkRecord[] {
    return [...this.benchmarks].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async addBenchmark(record: BenchmarkRecord): Promise<void> {
    this.benchmarks.unshift({ ...record });
    await this.persist('lm_benchmarks', this.benchmarks);
  }

  // Settings
  getSettings(): AppSettings {
    return { ...this.settings };
  }

  async saveSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
    this.settings = {
      ...this.settings,
      ...partial,
      telemetryEnabled: false,
    };
    await this.persist('lm_settings', this.settings);
    return { ...this.settings };
  }

  // Export & Import Backups
  exportBackupJson(): string {
    const payload: LocalBackupPayload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      conversations: this.conversations,
      messages: this.messages,
      personas: this.personas,
      benchmarks: this.benchmarks,
    };
    return JSON.stringify(payload, null, 2);
  }

  async importBackupJson(rawJson: string): Promise<{
    conversationsImported: number;
    messagesImported: number;
    benchmarksImported: number;
  }> {
    const parsed = JSON.parse(rawJson) as Partial<LocalBackupPayload>;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.conversations)) {
      throw new Error('Invalid LocalMind AI backup file format.');
    }

    const convMap = new Map(this.conversations.map((c) => [c.id, c]));
    for (const c of parsed.conversations) convMap.set(c.id, c);
    this.conversations = Array.from(convMap.values());

    const msgMap = new Map(this.messages.map((m) => [m.id, m]));
    for (const m of parsed.messages ?? []) msgMap.set(m.id, m);
    this.messages = Array.from(msgMap.values());

    const benchMap = new Map(this.benchmarks.map((b) => [b.id, b]));
    for (const b of parsed.benchmarks ?? []) benchMap.set(b.id, b);
    this.benchmarks = Array.from(benchMap.values());

    await Promise.all([
      this.persist('lm_conversations', this.conversations),
      this.persist('lm_messages', this.messages),
      this.persist('lm_benchmarks', this.benchmarks),
    ]);

    return {
      conversationsImported: parsed.conversations.length,
      messagesImported: (parsed.messages ?? []).length,
      benchmarksImported: (parsed.benchmarks ?? []).length,
    };
  }
}
