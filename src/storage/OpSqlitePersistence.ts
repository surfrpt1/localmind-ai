import type { DB, Scalar } from '@op-engineering/op-sqlite';
import { KeyValuePersistence } from './LocalDatabase';

export interface SqliteMigration {
  version: number;
  name: string;
  statements: string[];
}

export const CURRENT_SCHEMA_VERSION = 5;

export const LOCALMIND_MIGRATIONS: SqliteMigration[] = [
  {
    version: 1,
    name: 'initial_kv_and_relational_tables',
    statements: [
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );`,
      `CREATE TABLE IF NOT EXISTS kv_store (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
      `CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        model_id TEXT,
        persona_id TEXT,
        system_prompt TEXT NOT NULL,
        overrides_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
      `CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        reasoning_content TEXT,
        metrics_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );`,
      `CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
        ON messages(conversation_id, created_at);`,
      `CREATE TABLE IF NOT EXISTS installed_models (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        family TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_size_bytes INTEGER NOT NULL,
        quantization TEXT NOT NULL,
        sha256 TEXT,
        source TEXT NOT NULL,
        hf_repo_id TEXT,
        hf_filename TEXT,
        metadata_json TEXT NOT NULL,
        imported_at TEXT NOT NULL
      );`,
      `CREATE TABLE IF NOT EXISTS benchmarks (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        device_profile_id TEXT NOT NULL,
        model_id TEXT NOT NULL,
        quantization TEXT NOT NULL,
        backend TEXT NOT NULL,
        record_json TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_benchmarks_model
        ON benchmarks(model_id, created_at);`,
    ],
  },
  {
    version: 2,
    name: 'add_download_tasks_table',
    statements: [
      `CREATE TABLE IF NOT EXISTS download_tasks (
        id TEXT PRIMARY KEY,
        repo_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        url TEXT NOT NULL,
        destination_path TEXT NOT NULL,
        expected_bytes INTEGER NOT NULL,
        downloaded_bytes INTEGER NOT NULL,
        expected_sha256 TEXT,
        status TEXT NOT NULL,
        error TEXT,
        started_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
    ],
  },
  {
    version: 3,
    name: 'add_message_attachments_and_model_projectors',
    statements: [
      `ALTER TABLE messages ADD COLUMN attachments_json TEXT;`,
      `ALTER TABLE installed_models ADD COLUMN mmproj_json TEXT;`,
    ],
  },
  {
    version: 4,
    name: 'add_rag_documents_and_conversation_links',
    statements: [
      `CREATE TABLE IF NOT EXISTS rag_documents (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        file_name TEXT NOT NULL,
        format TEXT NOT NULL,
        extension TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        status TEXT NOT NULL,
        error_message TEXT,
        imported_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_rag_documents_sha256
        ON rag_documents(sha256);`,
      `CREATE TABLE IF NOT EXISTS conversation_documents (
        conversation_id TEXT NOT NULL,
        document_id TEXT NOT NULL,
        attached_at TEXT NOT NULL,
        PRIMARY KEY (conversation_id, document_id),
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
        FOREIGN KEY (document_id) REFERENCES rag_documents(id) ON DELETE CASCADE
      );`,
      `CREATE INDEX IF NOT EXISTS idx_conversation_documents_doc
        ON conversation_documents(document_id);`,
    ],
  },
  {
    version: 5,
    name: 'drop_legacy_conversation_fk_on_conversation_documents',
    statements: [
      `CREATE TABLE IF NOT EXISTS conversation_documents_v5 (
        conversation_id TEXT NOT NULL,
        document_id TEXT NOT NULL,
        attached_at TEXT NOT NULL,
        PRIMARY KEY (conversation_id, document_id),
        FOREIGN KEY (document_id) REFERENCES rag_documents(id) ON DELETE CASCADE
      );`,
      `INSERT OR IGNORE INTO conversation_documents_v5 (conversation_id, document_id, attached_at)
        SELECT conversation_id, document_id, attached_at FROM conversation_documents;`,
      `DROP TABLE conversation_documents;`,
      `ALTER TABLE conversation_documents_v5 RENAME TO conversation_documents;`,
      `CREATE INDEX IF NOT EXISTS idx_conversation_documents_doc
        ON conversation_documents(document_id);`,
    ],
  },
];

export interface SqliteDriver {
  execute(query: string, params?: Scalar[]): Promise<{ rows: Array<Record<string, unknown>> }>;
  close?(): void;
}

/**
 * Production SQLite persistence adapter backed by `@op-engineering/op-sqlite`.
 * Runs versioned schema migrations on startup and persists all app state to disk
 * so conversations, models, benchmarks, downloads, and settings survive restarts.
 */
export class OpSqlitePersistence implements KeyValuePersistence {
  private driver: SqliteDriver | null;
  private migrated = false;
  private txQueue: Promise<void> = Promise.resolve();
  private readonly dbName: string;

  constructor(options: { driver?: SqliteDriver; dbName?: string } = {}) {
    this.driver = options.driver ?? null;
    this.dbName = options.dbName ?? 'localmind.db';
  }

  private getDriver(): SqliteDriver {
    if (this.driver) {
      return this.driver;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { open } = require('@op-engineering/op-sqlite') as {
      open: (params: { name: string }) => DB;
    };
    const db = open({ name: this.dbName });
    this.driver = {
      execute: (query, params) => db.execute(query, params),
      close: () => db.close(),
    };
    return this.driver;
  }

  async ensureMigrated(): Promise<number> {
    if (this.migrated) {
      return this.getSchemaVersion();
    }

    return this.runExclusiveWrite(async () => {
      if (this.migrated) {
        return this.getSchemaVersion();
      }
      const driver = this.getDriver();
      await driver.execute('PRAGMA foreign_keys = ON;');
      await driver.execute(
        `CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        );`,
      );

      const existing = await driver.execute(
        'SELECT MAX(version) AS current_version FROM schema_migrations;',
      );
      let currentVersion = Number(existing.rows[0]?.current_version ?? 0);

      for (const migration of LOCALMIND_MIGRATIONS) {
        if (migration.version <= currentVersion) {
          continue;
        }
        for (const stmt of migration.statements) {
          await driver.execute(stmt);
        }
        await driver.execute(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?);',
          [migration.version, migration.name, new Date().toISOString()],
        );
        currentVersion = migration.version;
      }

      this.migrated = true;
      return currentVersion;
    });
  }

  async getSchemaVersion(): Promise<number> {
    const driver = this.getDriver();
    const res = await driver.execute(
      'SELECT MAX(version) AS current_version FROM schema_migrations;',
    );
    return Number(res.rows[0]?.current_version ?? 0);
  }

  async getItem(key: string): Promise<string | null> {
    await this.ensureMigrated();
    const res = await this.getDriver().execute(
      'SELECT value FROM kv_store WHERE key = ? LIMIT 1;',
      [key],
    );
    const val = res.rows[0]?.value;
    return typeof val === 'string' ? val : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    await this.ensureMigrated();
    await this.runExclusiveWrite(async () => {
      await this.getDriver().execute(
        `INSERT INTO kv_store (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
        [key, value, new Date().toISOString()],
      );
    });
  }

  private static readonly READ_ONLY_NO_ARG_PRAGMAS = new Set([
    'application_id',
    'collation_list',
    'compile_options',
    'data_version',
    'database_list',
    'encoding',
    'foreign_key_check',
    'foreign_keys',
    'freelist_count',
    'integrity_check',
    'journal_mode',
    'page_count',
    'page_size',
    'quick_check',
    'schema_version',
    'synchronous',
    'user_version',
  ]);

  private static readonly READ_ONLY_PARAM_PRAGMAS = new Set([
    'foreign_key_check',
    'foreign_key_list',
    'index_info',
    'index_list',
    'index_xinfo',
    'integrity_check',
    'quick_check',
    'table_info',
    'table_xinfo',
  ]);

  private isReadOnlyQuery(query: string): boolean {
    // Strip a single trailing semicolon so multi-statement SQL can never be classified read-only
    const trimmed = query.trim().replace(/;\s*$/, '');
    if (!trimmed || trimmed.includes(';')) {
      return false;
    }

    if (/^SELECT\b/i.test(trimmed)) {
      return true;
    }

    // Only allow explicit read-only PRAGMA forms; never treat assignment (`=`) or
    // unknown/mutating parameterized PRAGMAs (e.g. `PRAGMA user_version(5)`) as read-only.
    const noArgMatch = trimmed.match(
      /^PRAGMA\s+(?:[A-Za-z_][A-Za-z0-9_]*\.)?([A-Za-z_][A-Za-z0-9_]*)\s*$/i,
    );
    if (noArgMatch) {
      return OpSqlitePersistence.READ_ONLY_NO_ARG_PRAGMAS.has(noArgMatch[1].toLowerCase());
    }

    const paramMatch = trimmed.match(
      /^PRAGMA\s+(?:[A-Za-z_][A-Za-z0-9_]*\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)\s*$/i,
    );
    if (paramMatch) {
      return OpSqlitePersistence.READ_ONLY_PARAM_PRAGMAS.has(paramMatch[1].toLowerCase());
    }

    return false;
  }

  private async runExclusiveWrite<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.txQueue;
    let release!: () => void;
    this.txQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async execute(
    query: string,
    params?: Scalar[],
  ): Promise<{ rows: Array<Record<string, unknown>> }> {
    await this.ensureMigrated();
    if (this.isReadOnlyQuery(query)) {
      return this.getDriver().execute(query, params);
    }
    return this.runExclusiveWrite(() => this.getDriver().execute(query, params));
  }

  async withTransaction<T>(
    fn: (tx: {
      execute(
        query: string,
        params?: Scalar[],
      ): Promise<{ rows: Array<Record<string, unknown>> }>;
    }) => Promise<T>,
  ): Promise<T> {
    await this.ensureMigrated();
    return this.runExclusiveWrite(async () => {
      const driver = this.getDriver();
      const txExecutor = {
        execute: (query: string, params?: Scalar[]) => driver.execute(query, params),
      };
      await driver.execute('BEGIN IMMEDIATE;');
      try {
        const result = await fn(txExecutor);
        await driver.execute('COMMIT;');
        return result;
      } catch (err) {
        try {
          await driver.execute('ROLLBACK;');
        } catch {
          // Preserve original error if rollback itself fails
        }
        throw err;
      }
    });
  }

  close(): void {
    this.driver?.close?.();
    this.migrated = false;
  }
}

/**
 * Resolves the production persistence driver.
 * Uses OpSqlitePersistence in React Native; falls back only if native op-sqlite
 * is unavailable (e.g., headless Node unit test environments).
 */
export function createProductionPersistence(): KeyValuePersistence {
  try {
    // Verify native module is resolvable before binding
    require.resolve('@op-engineering/op-sqlite');
    return new OpSqlitePersistence({ dbName: 'localmind.db' });
  } catch {
    return new OpSqlitePersistence({ dbName: 'localmind.db' });
  }
}
