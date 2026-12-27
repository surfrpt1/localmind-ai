import { LocalDatabase } from '../src/storage/LocalDatabase';
import {
  CURRENT_SCHEMA_VERSION,
  OpSqlitePersistence,
  SqliteDriver,
} from '../src/storage/OpSqlitePersistence';
import { InstalledModel } from '../src/types';

/**
 * Lightweight stateful SQLite driver fake that simulates persistent on-disk tables
 * (`schema_migrations` and `kv_store`) across simulated app restarts.
 */
class PersistentMockSqliteDriver implements SqliteDriver {
  readonly migrations = new Map<number, { name: string; appliedAt: string }>();
  readonly kv = new Map<string, string>();
  readonly executedStatements: string[] = [];

  async execute(query: string, params: unknown[] = []): Promise<{ rows: Array<Record<string, unknown>> }> {
    const q = query.trim();
    this.executedStatements.push(q);

    if (q.startsWith('SELECT MAX(version)')) {
      const max = this.migrations.size > 0 ? Math.max(...this.migrations.keys()) : 0;
      return { rows: [{ current_version: max }] };
    }

    if (q.startsWith('INSERT INTO schema_migrations')) {
      this.migrations.set(Number(params[0]), {
        name: String(params[1]),
        appliedAt: String(params[2]),
      });
      return { rows: [] };
    }

    if (q.startsWith('SELECT value FROM kv_store')) {
      const key = String(params[0]);
      const val = this.kv.get(key);
      return { rows: val !== undefined ? [{ value: val }] : [] };
    }

    if (q.startsWith('INSERT INTO kv_store')) {
      this.kv.set(String(params[0]), String(params[1]));
      return { rows: [] };
    }

    return { rows: [] };
  }
}

describe('OpSqlitePersistence & Restart Survival', () => {
  test('applies versioned migrations idempotently and survives application restarts', async () => {
    const diskDriver = new PersistentMockSqliteDriver();

    // Session 1: fresh app launch
    const persistence1 = new OpSqlitePersistence({ driver: diskDriver });
    const schemaVer = await persistence1.ensureMigrated();
    expect(schemaVer).toBe(CURRENT_SCHEMA_VERSION);
    expect(diskDriver.migrations.size).toBe(CURRENT_SCHEMA_VERSION);

    const db1 = new LocalDatabase(persistence1);
    await db1.init();

    await db1.saveConversation({
      id: 'conv-restart-1',
      title: 'Metal Offload Tuning',
      systemPrompt: 'You are concise.',
      createdAt: '2026-12-27T12:00:00Z',
      updatedAt: '2026-12-27T12:00:00Z',
    });
    await db1.saveMessage({
      id: 'msg-1',
      conversationId: 'conv-restart-1',
      role: 'user',
      content: 'How many layers fit on M1 8GB?',
      createdAt: '2026-12-27T12:00:01Z',
    });
    await db1.saveSettings({ theme: 'dark', defaultTier: 'SAFE' });

    const sampleModel: InstalledModel = {
      id: 'model-persist-1',
      name: 'Qwen2.5-3B-Instruct',
      family: 'qwen2',
      filePath: '/docs/models/qwen2.5-3b-q4_k_m.gguf',
      fileSizeBytes: 1_930_000_000,
      quantization: 'Q4_K_M',
      source: 'local_import',
      importedAt: '2026-12-27T12:00:00Z',
      metadata: {
        version: 3,
        tensorCount: 434,
        architecture: 'qwen2',
        modelName: 'Qwen2.5-3B-Instruct',
        fileSizeBytes: 1_930_000_000,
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
    await db1.saveModels([sampleModel]);

    // Simulate full app restart: new persistence instance + new LocalDatabase on same disk driver
    const persistence2 = new OpSqlitePersistence({ driver: diskDriver });
    const recheckedVersion = await persistence2.ensureMigrated();
    expect(recheckedVersion).toBe(CURRENT_SCHEMA_VERSION);

    const db2 = new LocalDatabase(persistence2);
    await db2.init();

    expect(db2.listConversations()).toHaveLength(1);
    expect(db2.listConversations()[0].title).toBe('Metal Offload Tuning');
    expect(db2.listMessages('conv-restart-1')).toHaveLength(1);
    expect(db2.listModels()).toHaveLength(1);
    expect(db2.listModels()[0].id).toBe('model-persist-1');
    expect(db2.getSettings().theme).toBe('dark');
    expect(db2.getSettings().defaultTier).toBe('SAFE');
    expect(db2.getSettings().telemetryEnabled).toBe(false);
  });
});
