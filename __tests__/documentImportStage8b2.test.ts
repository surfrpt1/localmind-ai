import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Scalar } from '@op-engineering/op-sqlite';
import { DocumentImportService } from '../src/documents/DocumentImportService';
import { DocumentRepository } from '../src/documents/DocumentRepository';
import { DocumentFileSystem, DocumentStorage } from '../src/documents/DocumentStorage';
import {
  buildStoredDocumentFilename,
  MAX_DOCUMENT_FILE_BYTES,
  sanitizeDocumentFilename,
  validateDocumentHeaderBytes,
  validateDocumentMetadata,
} from '../src/documents/DocumentValidation';
import { DocumentPickerAdapter } from '../src/models/NativeModelTransfer';
import {
  CURRENT_SCHEMA_VERSION,
  LOCALMIND_MIGRATIONS,
  OpSqlitePersistence,
  SqliteDriver,
} from '../src/storage/OpSqlitePersistence';

class InMemoryDocumentFs implements DocumentFileSystem {
  readonly files = new Map<string, Buffer>();
  readonly dirs = new Set<string>();
  private readonly root = '/mock/docs/localmind_documents';
  failNextCopy = false;
  failNextUnlink = false;

  getDocumentsDirectory(): string {
    return this.root;
  }

  seedFile(filePath: string, content: Buffer): void {
    this.files.set(filePath, content);
  }

  async exists(filePath: string): Promise<boolean> {
    return this.dirs.has(filePath) || this.files.has(filePath);
  }

  async mkdir(filePath: string): Promise<void> {
    this.dirs.add(filePath);
  }

  async copyFile(srcPath: string, destPath: string): Promise<void> {
    if (this.failNextCopy) {
      this.failNextCopy = false;
      throw new Error('Disk full during copy');
    }
    const content = this.files.get(srcPath);
    if (!content) {
      throw new Error(`Source file missing: ${srcPath}`);
    }
    this.files.set(destPath, Buffer.from(content));
  }

  async statSize(filePath: string): Promise<number> {
    const buf = this.files.get(filePath);
    if (!buf) throw new Error(`File not found: ${filePath}`);
    return buf.byteLength;
  }

  async readHeaderBase64(filePath: string, length: number): Promise<string> {
    const buf = this.files.get(filePath);
    if (!buf) throw new Error(`File not found: ${filePath}`);
    return buf.subarray(0, length).toString('base64');
  }

  async sha256(filePath: string): Promise<string> {
    const buf = this.files.get(filePath);
    if (!buf) throw new Error(`File not found: ${filePath}`);
    return crypto.createHash('sha256').update(buf).digest('hex');
  }

  async unlink(filePath: string): Promise<void> {
    if (this.failNextUnlink) {
      this.failNextUnlink = false;
      throw new Error('Permission denied unlinking file');
    }
    this.files.delete(filePath);
  }

  listManagedFiles(): string[] {
    return Array.from(this.files.keys()).filter((k) => k.startsWith(`${this.root}/`));
  }
}

class InMemoryRagSqliteDriver implements SqliteDriver {
  readonly migrations = new Map<number, { name: string; appliedAt: string }>();
  readonly kv = new Map<string, string>();
  readonly docs = new Map<string, Record<string, unknown>>();
  readonly links = new Set<string>(); // `${conversationId}::${documentId}`
  readonly executedStatements: string[] = [];
  failNextDocInsert = false;
  failNextAttach = false;
  failNextDocDelete = false;
  onBeforeConditionalDelete?: () => void;
  private txSnapshot: {
    docs: Map<string, Record<string, unknown>>;
    links: Set<string>;
    kv: Map<string, string>;
  } | null = null;
  readonly pragmaLog: Array<{ query: string; inTx: boolean }> = [];
  private inTx = false;

  private linkKey(convId: string, docId: string): string {
    return `${convId}::${docId}`;
  }

  async execute(query: string, params: Scalar[] = []): Promise<{ rows: Array<Record<string, unknown>> }> {
    const q = query.trim();
    this.executedStatements.push(q);

    if (q === 'BEGIN IMMEDIATE;' || q === 'BEGIN;') {
      this.inTx = true;
      this.txSnapshot = {
        docs: new Map(Array.from(this.docs.entries()).map(([k, v]) => [k, { ...v }])),
        links: new Set(this.links),
        kv: new Map(this.kv),
      };
      return { rows: [] };
    }
    if (q === 'COMMIT;') {
      this.inTx = false;
      this.txSnapshot = null;
      return { rows: [] };
    }
    if (q === 'ROLLBACK;') {
      if (this.txSnapshot) {
        this.docs.clear();
        for (const [k, v] of this.txSnapshot.docs.entries()) this.docs.set(k, v);
        this.links.clear();
        for (const k of this.txSnapshot.links.values()) this.links.add(k);
        this.kv.clear();
        for (const [k, v] of this.txSnapshot.kv.entries()) this.kv.set(k, v);
        this.txSnapshot = null;
      }
      this.inTx = false;
      return { rows: [] };
    }
    if (/^PRAGMA\b/i.test(q)) {
      this.pragmaLog.push({ query: q, inTx: this.inTx });
      return { rows: [] };
    }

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
      const val = this.kv.get(String(params[0]));
      return { rows: val !== undefined ? [{ value: val }] : [] };
    }
    if (q.startsWith('INSERT INTO kv_store')) {
      this.kv.set(String(params[0]), String(params[1]));
      return { rows: [] };
    }
    if (q.startsWith('INSERT INTO rag_documents')) {
      if (this.failNextDocInsert) {
        this.failNextDocInsert = false;
        throw new Error('SQLite write interrupted');
      }
      const sha = String(params[8]);
      const id = String(params[0]);
      const dup = Array.from(this.docs.values()).find((r) => r.sha256 === sha && r.id !== id);
      if (dup) {
        throw new Error('UNIQUE constraint failed: rag_documents.sha256');
      }
      const row: Record<string, unknown> = {
        id: params[0],
        title: params[1],
        file_name: params[2],
        format: params[3],
        extension: params[4],
        mime_type: params[5],
        file_path: params[6],
        file_size_bytes: params[7],
        sha256: params[8],
        status: params[9],
        error_message: params[10],
        imported_at: params[11],
        updated_at: params[12],
      };
      this.docs.set(String(params[0]), row);
      return { rows: [] };
    }
    if (q.startsWith('SELECT * FROM rag_documents WHERE id = ?')) {
      const row = this.docs.get(String(params[0]));
      return { rows: row ? [row] : [] };
    }
    if (q.startsWith('SELECT * FROM rag_documents WHERE sha256 = ?')) {
      const target = String(params[0]);
      const found = Array.from(this.docs.values()).find((r) => r.sha256 === target);
      return { rows: found ? [found] : [] };
    }
    if (q.startsWith('SELECT * FROM rag_documents ORDER BY imported_at DESC')) {
      const rows = Array.from(this.docs.values()).sort((a, b) =>
        String(b.imported_at).localeCompare(String(a.imported_at)),
      );
      return { rows };
    }
    if (q.startsWith('DELETE FROM rag_documents')) {
      if (this.failNextDocDelete) {
        this.failNextDocDelete = false;
        throw new Error('SQLite delete failed');
      }
      const docId = String(params[0]);
      if (q.includes('NOT EXISTS')) {
        if (this.onBeforeConditionalDelete) {
          const hook = this.onBeforeConditionalDelete;
          this.onBeforeConditionalDelete = undefined;
          hook();
        }
        const hasRefs = Array.from(this.links).some((k) => k.endsWith(`::${docId}`));
        if (hasRefs) {
          return { rows: [] };
        }
      }
      this.docs.delete(docId);
      for (const k of Array.from(this.links)) {
        if (k.endsWith(`::${docId}`)) this.links.delete(k);
      }
      return { rows: [] };
    }
    if (q.startsWith('INSERT OR IGNORE INTO conversation_documents (')) {
      if (this.failNextAttach) {
        this.failNextAttach = false;
        throw new Error('SQLite attachment insert failed');
      }
      this.links.add(this.linkKey(String(params[0]), String(params[1])));
      return { rows: [] };
    }
    if (q.startsWith('DELETE FROM conversation_documents WHERE conversation_id = ? AND document_id = ?')) {
      this.links.delete(this.linkKey(String(params[0]), String(params[1])));
      return { rows: [] };
    }
    if (q.startsWith('DELETE FROM conversation_documents WHERE conversation_id = ?')) {
      const convId = String(params[0]);
      for (const k of Array.from(this.links)) {
        if (k.startsWith(`${convId}::`)) this.links.delete(k);
      }
      return { rows: [] };
    }
    if (q.startsWith('SELECT d.* FROM rag_documents d')) {
      const convId = String(params[0]);
      const rows: Array<Record<string, unknown>> = [];
      for (const k of this.links) {
        const [cId, dId] = k.split('::');
        if (cId === convId) {
          const doc = this.docs.get(dId);
          if (doc) rows.push(doc);
        }
      }
      return { rows };
    }
    if (q.startsWith('SELECT COUNT(*) AS ref_count FROM conversation_documents WHERE document_id = ?')) {
      const docId = String(params[0]);
      const count = Array.from(this.links).filter((k) => k.endsWith(`::${docId}`)).length;
      return { rows: [{ ref_count: count }] };
    }
    if (q.startsWith('SELECT document_id, COUNT(*) AS ref_count FROM conversation_documents')) {
      const map = new Map<string, number>();
      for (const k of this.links) {
        const [, dId] = k.split('::');
        map.set(dId, (map.get(dId) ?? 0) + 1);
      }
      return {
        rows: Array.from(map.entries()).map(([document_id, ref_count]) => ({
          document_id,
          ref_count,
        })),
      };
    }

    return { rows: [] };
  }
}

describe('Stage 8B-2 Milestone 1 — Document Import & Local File Management', () => {
  const createHarness = () => {
    const fsDriver = new InMemoryDocumentFs();
    const sqlDriver = new InMemoryRagSqliteDriver();
    const persistence = new OpSqlitePersistence({ driver: sqlDriver });
    const storage = new DocumentStorage(fsDriver);
    const repo = new DocumentRepository(persistence);
    const service = new DocumentImportService(storage, repo);
    return { fsDriver, sqlDriver, persistence, storage, repo, service };
  };

  describe('SQLite migration v4 (metadata & links only)', () => {
    it('upgrades from v3 to v4 preserving existing records without adding chunk or embedding tables', async () => {
      const { sqlDriver, persistence } = createHarness();
      // Simulate an existing v3 installation
      sqlDriver.migrations.set(1, { name: 'v1', appliedAt: '2026-01-01T00:00:00Z' });
      sqlDriver.migrations.set(2, { name: 'v2', appliedAt: '2026-01-01T00:00:00Z' });
      sqlDriver.migrations.set(3, { name: 'v3', appliedAt: '2026-01-01T00:00:00Z' });
      sqlDriver.kv.set('lm_conversations', JSON.stringify([{ id: 'conv-1', title: 'Existing Chat' }]));

      const version = await persistence.ensureMigrated();
      expect(version).toBe(CURRENT_SCHEMA_VERSION);
      expect(CURRENT_SCHEMA_VERSION).toBe(5);
      expect(sqlDriver.kv.get('lm_conversations')).toContain('Existing Chat');

      const v4 = LOCALMIND_MIGRATIONS.find((m) => m.version === 4);
      const v4Sql = (v4?.statements ?? []).join('\n');
      expect(v4Sql).toContain('CREATE TABLE IF NOT EXISTS rag_documents');
      expect(v4Sql).toContain('CREATE TABLE IF NOT EXISTS conversation_documents');
      expect(v4Sql).not.toContain('rag_document_chunks');
      expect(v4Sql).not.toContain('rag_chunk_embeddings');

      const v5 = LOCALMIND_MIGRATIONS.find((m) => m.version === 5);
      const v5Sql = (v5?.statements ?? []).join('\n');
      expect(v5Sql).toContain('CREATE TABLE IF NOT EXISTS conversation_documents_v5');
      expect(v5Sql).toContain('FOREIGN KEY (document_id) REFERENCES rag_documents(id) ON DELETE CASCADE');
      expect(v5Sql).not.toContain('REFERENCES conversations(id)');
      expect(v5Sql).toContain('INSERT OR IGNORE INTO conversation_documents_v5');
      expect(v5Sql).toContain('ALTER TABLE conversation_documents_v5 RENAME TO conversation_documents');
    });

    it('upgrades an existing v4 installation to v5 and drops the legacy conversations FK', async () => {
      const { sqlDriver, persistence } = createHarness();
      sqlDriver.migrations.set(1, { name: 'v1', appliedAt: '2026-01-01T00:00:00Z' });
      sqlDriver.migrations.set(2, { name: 'v2', appliedAt: '2026-01-01T00:00:00Z' });
      sqlDriver.migrations.set(3, { name: 'v3', appliedAt: '2026-01-01T00:00:00Z' });
      sqlDriver.migrations.set(4, { name: 'v4', appliedAt: '2026-01-02T00:00:00Z' });

      const version = await persistence.ensureMigrated();
      expect(version).toBe(5);
      expect(sqlDriver.migrations.has(5)).toBe(true);
      expect(
        sqlDriver.executedStatements.some((s) =>
          s.includes('ALTER TABLE conversation_documents_v5 RENAME TO conversation_documents'),
        ),
      ).toBe(true);
    });
  });

  describe('validation & path safety', () => {
    it('sanitizes traversal attempts and blocks managed-directory escapes', () => {
      expect(sanitizeDocumentFilename('../../etc/passwd.txt')).toBe('passwd.txt');
      expect(sanitizeDocumentFilename('..\\secret\\notes.md')).toBe('notes.md');
      expect(buildStoredDocumentFilename('doc-1', '../report final.pdf')).toBe('doc-1_report_final.pdf');

      const { storage } = createHarness();
      expect(() => storage.assertWithinDocumentsDir('/mock/docs/localmind_documents/../other/a.pdf')).toThrow(
        /outside app-managed storage/i,
      );
    });

    it('rejects unsupported extensions, oversized files, and mismatched MIME types', () => {
      expect(validateDocumentMetadata({ fileName: 'app.exe', sizeBytes: 100 }).valid).toBe(false);
      expect(validateDocumentMetadata({ fileName: 'photo.webp', sizeBytes: 100 }).valid).toBe(false);
      expect(
        validateDocumentMetadata({ fileName: 'huge.pdf', sizeBytes: MAX_DOCUMENT_FILE_BYTES + 1 }).valid,
      ).toBe(false);
      expect(
        validateDocumentMetadata({ fileName: 'notes.pdf', mimeType: 'image/png', sizeBytes: 1024 }).valid,
      ).toBe(false);
    });

    it('rejects disguised PDF, DOCX, and binary text files via magic-byte checks', () => {
      const fakePdf = Buffer.from('NOT_A_PDF_HEADER').toString('base64');
      expect(validateDocumentHeaderBytes('pdf', fakePdf, 'fake.pdf').valid).toBe(false);

      const realPdf = Buffer.from('%PDF-1.7\n...').toString('base64');
      expect(validateDocumentHeaderBytes('pdf', realPdf, 'real.pdf').valid).toBe(true);

      const fakeDocx = Buffer.from('plain text inside docx').toString('base64');
      expect(validateDocumentHeaderBytes('docx', fakeDocx, 'fake.docx').valid).toBe(false);

      const realDocx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]).toString('base64');
      expect(validateDocumentHeaderBytes('docx', realDocx, 'real.docx').valid).toBe(true);

      const binaryTxt = Buffer.from([0x41, 0x42, 0x00, 0x43]).toString('base64');
      expect(validateDocumentHeaderBytes('txt', binaryTxt, 'bin.txt').valid).toBe(false);
    });
  });

  describe('import pipeline, deduplication & failure cleanup', () => {
    it('handles picker cancellation gracefully with zero DB rows or copied files', async () => {
      const { service, fsDriver, repo } = createHarness();
      const picker: DocumentPickerAdapter = {
        pickGgufFile: jest.fn().mockResolvedValue(null),
        pickDocumentFiles: jest.fn().mockResolvedValue([]),
      };

      const result = await service.importFromPicker(picker);
      expect(result.imported).toEqual([]);
      expect(result.errors).toEqual([]);
      expect(fsDriver.listManagedFiles()).toHaveLength(0);
      expect(await repo.listDocuments()).toHaveLength(0);
    });

    it('imports all 6 supported formats into persistent managed storage with SHA-256 metadata', async () => {
      const { service, fsDriver, repo } = createHarness();
      const samples = [
        { name: 'guide.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF-1.7 sample content') },
        { name: 'spec.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00]) },
        { name: 'notes.txt', mime: 'text/plain', bytes: Buffer.from('Local offline note') },
        { name: 'readme.md', mime: 'text/markdown', bytes: Buffer.from('# LocalMind AI\nOffline docs') },
        { name: 'data.csv', mime: 'text/csv', bytes: Buffer.from('a,b\n1,2') },
        { name: 'config.json', mime: 'application/json', bytes: Buffer.from('{"offline":true}') },
      ];

      const picked = samples.map((s, idx) => {
        const tmpPath = `/tmp/picker-${idx}-${s.name}`;
        fsDriver.seedFile(tmpPath, s.bytes);
        return { localPath: tmpPath, fileName: s.name, mimeType: s.mime, sizeBytes: s.bytes.byteLength };
      });

      const batch = await service.importPickedFiles(picked, { attachToConversationId: 'conv-a' });
      expect(batch.errors).toEqual([]);
      expect(batch.imported).toHaveLength(6);

      const stored = await repo.listDocuments();
      expect(stored).toHaveLength(6);
      for (const item of batch.imported) {
        expect(item.duplicate).toBe(false);
        expect(item.document.filePath).toContain('/mock/docs/localmind_documents/');
        expect(item.document.filePath).not.toContain('/tmp/picker-');
        expect(item.document.sha256).toHaveLength(64);
      }

      const attached = await repo.listDocumentsForConversation('conv-a');
      expect(attached).toHaveLength(6);
    });

    it('deduplicates identical file content by SHA-256 and deletes the extra copy', async () => {
      const { service, fsDriver, repo } = createHarness();
      const content = Buffer.from('%PDF-1.7 identical bytes');
      fsDriver.seedFile('/tmp/first.pdf', content);
      fsDriver.seedFile('/tmp/second.pdf', content);

      const first = await service.importPickedFiles(
        [{ localPath: '/tmp/first.pdf', fileName: 'report.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-1' },
      );
      const second = await service.importPickedFiles(
        [{ localPath: '/tmp/second.pdf', fileName: 'report-copy.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-2' },
      );

      expect(first.imported[0].duplicate).toBe(false);
      expect(second.imported[0].duplicate).toBe(true);
      expect(second.imported[0].document.id).toBe(first.imported[0].document.id);
      expect(await repo.listDocuments()).toHaveLength(1);
      expect(fsDriver.listManagedFiles()).toHaveLength(1);
      expect(await repo.countConversationReferences(first.imported[0].document.id)).toBe(2);
    });

    it('cleans up copied files and never registers invalid or interrupted imports', async () => {
      const { service, fsDriver, sqlDriver, repo } = createHarness();
      const fakePdf = Buffer.from('not a pdf');
      fsDriver.seedFile('/tmp/bad.pdf', fakePdf);

      const badRes = await service.importPickedFiles([
        { localPath: '/tmp/bad.pdf', fileName: 'bad.pdf', mimeType: 'application/pdf', sizeBytes: fakePdf.byteLength },
      ]);
      expect(badRes.imported).toHaveLength(0);
      expect(badRes.errors[0].message).toMatch(/missing PDF header/i);
      expect(fsDriver.listManagedFiles()).toHaveLength(0);
      expect(await repo.listDocuments()).toHaveLength(0);

      // Interrupted SQLite write after copy
      const goodTxt = Buffer.from('hello world');
      fsDriver.seedFile('/tmp/good.txt', goodTxt);
      sqlDriver.failNextDocInsert = true;
      const failRes = await service.importPickedFiles([
        { localPath: '/tmp/good.txt', fileName: 'good.txt', mimeType: 'text/plain', sizeBytes: goodTxt.byteLength },
      ]);
      expect(failRes.imported).toHaveLength(0);
      expect(failRes.errors[0].message).toMatch(/SQLite write interrupted/i);
      expect(fsDriver.listManagedFiles()).toHaveLength(0);
      expect(await repo.listDocuments()).toHaveLength(0);
    });
  });

  describe('reference-counted attach/detach & safe deletion', () => {
    it('prevents duplicate links and only deletes files once all conversations detach', async () => {
      const { service, fsDriver, repo, storage } = createHarness();
      const data = Buffer.from('# Shared doc');
      fsDriver.seedFile('/tmp/shared.md', data);

      const res = await service.importPickedFiles([
        { localPath: '/tmp/shared.md', fileName: 'shared.md', mimeType: 'text/markdown', sizeBytes: data.byteLength },
      ]);
      const doc = res.imported[0].document;

      // Duplicate attach is idempotent
      await repo.attachToConversation('conv-1', doc.id);
      await repo.attachToConversation('conv-1', doc.id);
      await repo.attachToConversation('conv-2', doc.id);
      expect(await repo.countConversationReferences(doc.id)).toBe(2);

      // Refuses deletion while attached
      const blocked = await repo.deleteDocumentSafely(doc.id, storage);
      expect(blocked.deleted).toBe(false);
      expect(blocked.refCount).toBe(2);
      expect(fsDriver.listManagedFiles()).toHaveLength(1);

      // Detach one conversation: still protected by conv-2
      await repo.detachFromConversation('conv-1', doc.id);
      const stillBlocked = await repo.deleteDocumentSafely(doc.id, storage);
      expect(stillBlocked.deleted).toBe(false);
      expect(stillBlocked.refCount).toBe(1);

      // Detach last conversation: deletes DB row and disk file
      await repo.detachFromConversation('conv-2', doc.id);
      const deleted = await repo.deleteDocumentSafely(doc.id, storage);
      expect(deleted.deleted).toBe(true);
      expect(await repo.getDocumentById(doc.id)).toBeNull();
      expect(fsDriver.listManagedFiles()).toHaveLength(0);
    });
  });

  describe('failure-path atomicity, cleanup & consistency', () => {
    it('rolls back rag_documents row and deletes copied file when attachment fails (transactional)', async () => {
      const { service, fsDriver, sqlDriver, repo } = createHarness();
      const content = Buffer.from('%PDF-1.7 attach fail transactional');
      fsDriver.seedFile('/tmp/tx-fail.pdf', content);
      sqlDriver.failNextAttach = true;

      const res = await service.importPickedFiles(
        [{ localPath: '/tmp/tx-fail.pdf', fileName: 'tx-fail.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-tx' },
      );

      expect(res.imported).toHaveLength(0);
      expect(res.errors[0].message).toMatch(/SQLite attachment insert failed/i);
      expect(await repo.listDocuments()).toHaveLength(0);
      expect(fsDriver.listManagedFiles()).toHaveLength(0);
      expect(sqlDriver.executedStatements).toContain('BEGIN IMMEDIATE;');
      expect(sqlDriver.executedStatements).toContain('ROLLBACK;');
    });

    it('rolls back rag_documents row on non-transactional executor when attachment fails', async () => {
      const fsDriver = new InMemoryDocumentFs();
      const sqlDriver = new InMemoryRagSqliteDriver();
      const storage = new DocumentStorage(fsDriver);
      // Executor without withTransaction()
      const repo = new DocumentRepository({
        execute: (q, params) => sqlDriver.execute(q, params),
      });
      const service = new DocumentImportService(storage, repo);

      const content = Buffer.from('plain text attach fail');
      fsDriver.seedFile('/tmp/notx-fail.txt', content);
      sqlDriver.failNextAttach = true;

      const res = await service.importPickedFiles(
        [{ localPath: '/tmp/notx-fail.txt', fileName: 'notx-fail.txt', mimeType: 'text/plain', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-notx' },
      );

      expect(res.imported).toHaveLength(0);
      expect(res.errors[0].message).toMatch(/SQLite attachment insert failed/i);
      expect(await repo.listDocuments()).toHaveLength(0);
      expect(fsDriver.listManagedFiles()).toHaveLength(0);
    });

    it('never deletes an existing duplicate document or its file when duplicate attachment fails', async () => {
      const { service, fsDriver, sqlDriver, repo } = createHarness();
      const content = Buffer.from('# Keep me safe');
      fsDriver.seedFile('/tmp/orig.md', content);
      fsDriver.seedFile('/tmp/dup.md', content);

      const first = await service.importPickedFiles(
        [{ localPath: '/tmp/orig.md', fileName: 'orig.md', mimeType: 'text/markdown', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-1' },
      );
      expect(first.imported).toHaveLength(1);
      const existingDoc = first.imported[0].document;

      sqlDriver.failNextAttach = true;
      const dupRes = await service.importPickedFiles(
        [{ localPath: '/tmp/dup.md', fileName: 'dup.md', mimeType: 'text/markdown', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-2' },
      );

      expect(dupRes.imported).toHaveLength(0);
      expect(dupRes.errors[0].message).toMatch(/SQLite attachment insert failed/i);
      expect(await repo.getDocumentById(existingDoc.id)).not.toBeNull();
      expect(fsDriver.listManagedFiles()).toEqual([existingDoc.filePath]);
      expect(await repo.countConversationReferences(existingDoc.id)).toBe(1);
      expect(await repo.listDocumentsForConversation('conv-1')).toHaveLength(1);
    });

    it('preserves original import error while reporting file cleanup failure safely', async () => {
      const { service, fsDriver, sqlDriver, repo } = createHarness();
      const content = Buffer.from('{"a":1}');
      fsDriver.seedFile('/tmp/cleanup-err.json', content);
      sqlDriver.failNextDocInsert = true;
      fsDriver.failNextUnlink = true;

      const res = await service.importPickedFiles([
        { localPath: '/tmp/cleanup-err.json', fileName: 'cleanup-err.json', mimeType: 'application/json', sizeBytes: content.byteLength },
      ]);

      expect(res.imported).toHaveLength(0);
      expect(res.errors[0].message).toMatch(/SQLite write interrupted/i);
      expect(res.errors[0].message).toMatch(/Cleanup warning:/i);
      expect(res.errors[0].message).toMatch(/Permission denied unlinking file/i);
      expect(await repo.listDocuments()).toHaveLength(0);
    });

    it('protects against concurrent attach during deleteDocumentSafely and keeps refs intact', async () => {
      const { service, fsDriver, sqlDriver, repo, storage } = createHarness();
      const content = Buffer.from('a,b\n1,2');
      fsDriver.seedFile('/tmp/race.csv', content);

      const imported = await service.importPickedFiles([
        { localPath: '/tmp/race.csv', fileName: 'race.csv', mimeType: 'text/csv', sizeBytes: content.byteLength },
      ]);
      const doc = imported.imported[0].document;

      // Simulate another conversation attaching right before the atomic conditional DELETE runs
      sqlDriver.onBeforeConditionalDelete = () => {
        sqlDriver.links.add(`conv-concurrent::${doc.id}`);
      };

      const outcome = await repo.deleteDocumentSafely(doc.id, storage);
      expect(outcome.deleted).toBe(false);
      expect(outcome.refCount).toBe(1);
      expect(await repo.getDocumentById(doc.id)).not.toBeNull();
      expect(fsDriver.listManagedFiles()).toEqual([doc.filePath]);
      expect(await repo.listDocumentsForConversation('conv-concurrent')).toHaveLength(1);
    });

    it('handles concurrent duplicate SHA-256 imports without leaving orphan files or broken refs', async () => {
      const { service, fsDriver, repo } = createHarness();
      const content = Buffer.from('%PDF-1.7 concurrent duplicate');
      fsDriver.seedFile('/tmp/c1.pdf', content);
      fsDriver.seedFile('/tmp/c2.pdf', content);

      const [r1, r2] = await Promise.all([
        service.importPickedFiles(
          [{ localPath: '/tmp/c1.pdf', fileName: 'c1.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
          { attachToConversationId: 'conv-1' },
        ),
        service.importPickedFiles(
          [{ localPath: '/tmp/c2.pdf', fileName: 'c2.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
          { attachToConversationId: 'conv-2' },
        ),
      ]);

      expect(r1.errors).toEqual([]);
      expect(r2.errors).toEqual([]);
      const docs = await repo.listDocuments();
      expect(docs).toHaveLength(1);
      expect(fsDriver.listManagedFiles()).toHaveLength(1);
      expect(await repo.countConversationReferences(docs[0].id)).toBe(2);
    });

    it('rejects null-byte and URL-encoded traversal paths in DocumentStorage', () => {
      const { storage } = createHarness();
      expect(() =>
        storage.assertWithinDocumentsDir('/mock/docs/localmind_documents/file%00.pdf'.replace('%00', '\0')),
      ).toThrow(/outside app-managed storage/i);
      expect(() =>
        storage.assertWithinDocumentsDir('/mock/docs/localmind_documents/%2e%2e/secret.pdf'),
      ).toThrow(/outside app-managed storage/i);
    });
  });

  describe('SQLite transaction write isolation & duplicate cleanup tracking', () => {
    it('serializes concurrent attachToConversation after an active rolling-back transaction', async () => {
      const { persistence, repo, service, fsDriver } = createHarness();
      const content = Buffer.from('existing doc for attach');
      fsDriver.seedFile('/tmp/existing-attach.txt', content);
      const imported = await service.importPickedFiles([
        { localPath: '/tmp/existing-attach.txt', fileName: 'existing-attach.txt', mimeType: 'text/plain', sizeBytes: content.byteLength },
      ]);
      const doc = imported.imported[0].document;

      let releaseTx!: () => void;
      let txEntered!: () => void;
      const enteredPromise = new Promise<void>((r) => { txEntered = r; });

      const txPromise = persistence.withTransaction(async (tx) => {
        await repo.upsertDocument({ ...doc, id: 'doc-temp-rollback', sha256: 'b'.repeat(64) }, tx);
        txEntered();
        await new Promise<void>((r) => { releaseTx = r; });
        throw new Error('Intentional tx rollback');
      });

      await enteredPromise;
      const attachPromise = repo.attachToConversation('conv-independent', doc.id);
      await Promise.resolve();
      releaseTx();
      await expect(txPromise).rejects.toThrow('Intentional tx rollback');
      await attachPromise;

      expect(await repo.getDocumentById('doc-temp-rollback')).toBeNull();
      expect(await repo.countConversationReferences(doc.id)).toBe(1);
      expect(await repo.listDocumentsForConversation('conv-independent')).toHaveLength(1);
    });

    it('serializes concurrent detachFromConversation after an active rolling-back transaction', async () => {
      const { persistence, repo, service, fsDriver } = createHarness();
      const content = Buffer.from('existing doc for detach');
      fsDriver.seedFile('/tmp/existing-detach.txt', content);
      const imported = await service.importPickedFiles(
        [{ localPath: '/tmp/existing-detach.txt', fileName: 'existing-detach.txt', mimeType: 'text/plain', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-keep' },
      );
      const doc = imported.imported[0].document;

      let releaseTx!: () => void;
      let txEntered!: () => void;
      const enteredPromise = new Promise<void>((r) => { txEntered = r; });

      const txPromise = persistence.withTransaction(async (tx) => {
        await repo.attachToConversation('conv-rolled-back', doc.id, tx);
        txEntered();
        await new Promise<void>((r) => { releaseTx = r; });
        throw new Error('Rollback tx');
      });

      await enteredPromise;
      const detachPromise = repo.detachFromConversation('conv-keep', doc.id);
      await Promise.resolve();
      releaseTx();

      await expect(txPromise).rejects.toThrow('Rollback tx');
      await detachPromise;

      // Detach persisted; tx attach was rolled back
      expect(await repo.countConversationReferences(doc.id)).toBe(0);
    });

    it('handles removeAllLinksForConversation overlapping deleteDocumentSafely cleanly', async () => {
      const { repo, service, fsDriver, storage } = createHarness();
      const content = Buffer.from('overlap cleanup doc');
      fsDriver.seedFile('/tmp/overlap.txt', content);
      const imported = await service.importPickedFiles(
        [{ localPath: '/tmp/overlap.txt', fileName: 'overlap.txt', mimeType: 'text/plain', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-del' },
      );
      const doc = imported.imported[0].document;

      const [, delOutcome] = await Promise.all([
        repo.removeAllLinksForConversation('conv-del'),
        repo.deleteDocumentSafely(doc.id, storage),
      ]);

      // Either deletion ran before unlink (blocked with refCount 1) or after unlink (deleted cleanly)
      expect(await repo.listDocumentsForConversation('conv-del')).toHaveLength(0);
      if (delOutcome.deleted) {
        expect(await repo.getDocumentById(doc.id)).toBeNull();
        expect(fsDriver.listManagedFiles()).toHaveLength(0);
      } else {
        expect(await repo.getDocumentById(doc.id)).not.toBeNull();
        expect(fsDriver.listManagedFiles()).toEqual([doc.filePath]);
      }
    });

    it('isolates rollback strictly to the failing transaction while independent writes commit', async () => {
      const { persistence, repo, service, fsDriver } = createHarness();
      const content = Buffer.from('base doc for isolation');
      fsDriver.seedFile('/tmp/iso.txt', content);
      const base = (await service.importPickedFiles([
        { localPath: '/tmp/iso.txt', fileName: 'iso.txt', mimeType: 'text/plain', sizeBytes: content.byteLength },
      ])).imported[0].document;

      let release!: () => void;
      let started!: () => void;
      const startedP = new Promise<void>((r) => { started = r; });

      const failingTx = persistence.withTransaction(async (tx) => {
        await repo.upsertDocument({ ...base, id: 'doc-fail-iso', sha256: 'c'.repeat(64) }, tx);
        started();
        await new Promise<void>((r) => { release = r; });
        throw new Error('tx failure');
      });

      await startedP;
      const committedWrite = repo.upsertDocument({ ...base, id: 'doc-ok-iso', sha256: 'd'.repeat(64) });
      // Read runs without deadlocking while write lock is held
      const readDuringTx = await repo.getDocumentById(base.id);
      expect(readDuringTx).not.toBeNull();

      release();
      await expect(failingTx).rejects.toThrow('tx failure');
      await committedWrite;

      expect(await repo.getDocumentById('doc-fail-iso')).toBeNull();
      expect(await repo.getDocumentById('doc-ok-iso')).not.toBeNull();
    });

    it('reports duplicate-copy cleanup failure without deleting existing doc or hiding attach error', async () => {
      const { service, fsDriver, sqlDriver, repo } = createHarness();
      const content = Buffer.from('%PDF-1.7 duplicate unlink fail');
      fsDriver.seedFile('/tmp/dup-orig.pdf', content);
      fsDriver.seedFile('/tmp/dup-copy1.pdf', content);
      fsDriver.seedFile('/tmp/dup-copy2.pdf', content);

      const first = await service.importPickedFiles(
        [{ localPath: '/tmp/dup-orig.pdf', fileName: 'orig.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-1' },
      );
      const existingDoc = first.imported[0].document;

      // Case A: duplicate import succeeds, unlink of duplicate copy fails
      fsDriver.failNextUnlink = true;
      const dupWarn = await service.importPickedFiles(
        [{ localPath: '/tmp/dup-copy1.pdf', fileName: 'copy1.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-2' },
      );
      expect(dupWarn.errors).toEqual([]);
      expect(dupWarn.imported[0].duplicate).toBe(true);
      expect(dupWarn.imported[0].cleanupWarning).toMatch(/Duplicate copy cleanup failed/i);
      expect(dupWarn.warnings?.[0].message).toMatch(/Permission denied unlinking file/i);
      expect(await repo.getDocumentById(existingDoc.id)).not.toBeNull();
      expect(fsDriver.files.has(existingDoc.filePath)).toBe(true);

      // Case B: duplicate attach fails AND unlink of duplicate copy fails -> both preserved
      fsDriver.failNextUnlink = true;
      sqlDriver.failNextAttach = true;
      const dupErr = await service.importPickedFiles(
        [{ localPath: '/tmp/dup-copy2.pdf', fileName: 'copy2.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
        { attachToConversationId: 'conv-3' },
      );
      expect(dupErr.imported).toHaveLength(0);
      expect(dupErr.errors[0].message).toMatch(/SQLite attachment insert failed/i);
      expect(dupErr.errors[0].message).toMatch(/Duplicate copy cleanup failed/i);
      expect(await repo.getDocumentById(existingDoc.id)).not.toBeNull();
      expect(fsDriver.files.has(existingDoc.filePath)).toBe(true);
    });

    it('reports cleanup warning when concurrent UNIQUE(sha256) duplicate copy unlink fails', async () => {
      const { service, fsDriver, repo } = createHarness();
      const content = Buffer.from('%PDF-1.7 concurrent unlink fail');
      fsDriver.seedFile('/tmp/cu1.pdf', content);
      fsDriver.seedFile('/tmp/cu2.pdf', content);

      // Fail only the first unlink (the losing concurrent duplicate copy)
      fsDriver.failNextUnlink = true;
      const [r1, r2] = await Promise.all([
        service.importPickedFiles(
          [{ localPath: '/tmp/cu1.pdf', fileName: 'cu1.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
          { attachToConversationId: 'conv-1' },
        ),
        service.importPickedFiles(
          [{ localPath: '/tmp/cu2.pdf', fileName: 'cu2.pdf', mimeType: 'application/pdf', sizeBytes: content.byteLength }],
          { attachToConversationId: 'conv-2' },
        ),
      ]);

      expect(r1.errors).toEqual([]);
      expect(r2.errors).toEqual([]);
      const docs = await repo.listDocuments();
      expect(docs).toHaveLength(1);
      expect(fsDriver.files.has(docs[0].filePath)).toBe(true);
      const allWarnings = [...(r1.warnings ?? []), ...(r2.warnings ?? [])];
      expect(allWarnings).toHaveLength(1);
      expect(allWarnings[0].message).toMatch(/Duplicate copy cleanup failed/i);
      expect(await repo.countConversationReferences(docs[0].id)).toBe(2);
    });
  });

  describe('setItem serialization, PRAGMA classification & warning UI flow', () => {
    it('A: serializes setItem() behind an active rolling-back transaction so its write persists', async () => {
      const { persistence, sqlDriver } = createHarness();
      await persistence.setItem('k_initial', 'v0');

      let releaseTx!: () => void;
      let txEntered!: () => void;
      const enteredP = new Promise<void>((r) => { txEntered = r; });

      const txPromise = persistence.withTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
          ['k_tx_only', 'should_rollback', new Date().toISOString()],
        );
        txEntered();
        await new Promise<void>((r) => { releaseTx = r; });
        throw new Error('rollback kv tx');
      });

      await enteredP;
      const setItemPromise = persistence.setItem('k_after_tx', 'persisted_value');
      await Promise.resolve();
      releaseTx();

      await expect(txPromise).rejects.toThrow('rollback kv tx');
      await setItemPromise;

      expect(sqlDriver.kv.get('k_initial')).toBe('v0');
      expect(sqlDriver.kv.get('k_tx_only')).toBeUndefined();
      expect(sqlDriver.kv.get('k_after_tx')).toBe('persisted_value');
    });

    it('B: queues mutating and unknown/parameterized PRAGMAs behind active transactions', async () => {
      const { persistence, sqlDriver } = createHarness();
      await persistence.ensureMigrated();
      sqlDriver.pragmaLog.length = 0;

      let releaseTx!: () => void;
      let txEntered!: () => void;
      const enteredP = new Promise<void>((r) => { txEntered = r; });

      const txPromise = persistence.withTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?);`,
          ['k_lock', 'held', new Date().toISOString()],
        );
        txEntered();
        await new Promise<void>((r) => { releaseTx = r; });
        throw new Error('rollback pragma tx');
      });

      await enteredP;
      const mut1 = persistence.execute('PRAGMA foreign_keys = OFF;');
      const mut2 = persistence.execute('PRAGMA user_version(42);');
      const mut3 = persistence.execute('PRAGMA unknown_custom_pragma;');
      await Promise.resolve();
      // None of the mutating/unknown PRAGMAs should have executed inside the active tx
      expect(sqlDriver.pragmaLog).toHaveLength(0);

      releaseTx();
      await expect(txPromise).rejects.toThrow('rollback pragma tx');
      await Promise.all([mut1, mut2, mut3]);

      expect(sqlDriver.pragmaLog).toHaveLength(3);
      for (const entry of sqlDriver.pragmaLog) {
        expect(entry.inTx).toBe(false);
      }
    });

    it('C: allows SELECT and explicitly read-only PRAGMAs during an active transaction without deadlocking', async () => {
      const { persistence, sqlDriver } = createHarness();
      await persistence.setItem('k_read', 'ready');
      sqlDriver.pragmaLog.length = 0;

      let releaseTx!: () => void;
      let txEntered!: () => void;
      const enteredP = new Promise<void>((r) => { txEntered = r; });

      const txPromise = persistence.withTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?);`,
          ['k_uncommitted', 'temp', new Date().toISOString()],
        );
        txEntered();
        await new Promise<void>((r) => { releaseTx = r; });
        throw new Error('rollback read test');
      });

      await enteredP;
      // Read-only SELECT and allowlisted read-only PRAGMAs resolve immediately without waiting for releaseTx()
      const readRow = await persistence.getItem('k_read');
      expect(readRow).toBe('ready');
      await persistence.execute('PRAGMA user_version;');
      await persistence.execute('PRAGMA table_info(rag_documents);');
      await persistence.execute('PRAGMA foreign_keys;');

      expect(sqlDriver.pragmaLog.length).toBe(3);
      // Multi-statement query pretending to be SELECT must NOT bypass the write queue
      const sneakWrite = persistence.execute('SELECT 1; PRAGMA user_version = 99;');
      await Promise.resolve();
      expect(sqlDriver.pragmaLog.length).toBe(3);

      releaseTx();
      await expect(txPromise).rejects.toThrow('rollback read test');
      await sneakWrite;
    });

    it('D: propagates cleanup warnings to useAppStore, renders non-fatal warning in DocumentManagerModal, dismisses, and clears on new import / conversation switch', async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { useAppStore } = require('../src/state/useAppStore');
      const prevState = useAppStore.getState();

      const fakePicker: DocumentPickerAdapter = {
        pickGgufFile: jest.fn().mockResolvedValue(null),
        pickDocumentFiles: jest.fn().mockResolvedValue([]),
      };
      const fakeService = {
        importFromPicker: jest.fn().mockResolvedValue({
          imported: [],
          errors: [],
          warnings: [{ fileName: 'dup.pdf', message: 'Duplicate copy cleanup failed: permission denied' }],
        }),
      };

      try {
        useAppStore.setState({
          documentImportService: fakeService,
          documentPicker: fakePicker,
          activeConversationId: 'conv-w1',
          isImportingDocuments: false,
          documentError: null,
          documentWarning: null,
          refreshDocuments: jest.fn().mockResolvedValue(undefined),
        });

        await useAppStore.getState().importDocumentsFromPicker();
        expect(useAppStore.getState().documentError).toBeNull();
        expect(useAppStore.getState().documentWarning).toContain('dup.pdf');
        expect(useAppStore.getState().documentWarning).toContain('Duplicate copy cleanup failed');

        // Verify DocumentManagerModal source renders distinct warning banner and dismiss callback
        const modalSrc = fs.readFileSync(
          path.join(__dirname, '..', 'src/components/DocumentManagerModal.tsx'),
          'utf8',
        );
        expect(modalSrc).toContain('theme.warningSoft');
        expect(modalSrc).toContain('theme.warning');
        expect(modalSrc).toContain('Cleanup warning');
        expect(modalSrc).toContain('onDismissWarning');

        // User dismisses warning
        useAppStore.getState().clearDocumentWarning();
        expect(useAppStore.getState().documentWarning).toBeNull();

        // Subsequent clean import clears stale warnings
        useAppStore.setState({ documentWarning: 'stale warning' });
        fakeService.importFromPicker.mockResolvedValueOnce({
          imported: [],
          errors: [],
        });
        await useAppStore.getState().importDocumentsFromPicker();
        expect(useAppStore.getState().documentWarning).toBeNull();

        // Conversation switch clears warning and error
        useAppStore.setState({ documentWarning: 'conv1 warning', documentError: 'conv1 error' });
        useAppStore.getState().selectConversation('conv-w2');
        expect(useAppStore.getState().documentWarning).toBeNull();
        expect(useAppStore.getState().documentError).toBeNull();
      } finally {
        useAppStore.setState({
          documentImportService: prevState.documentImportService,
          documentPicker: prevState.documentPicker,
          activeConversationId: prevState.activeConversationId,
          isImportingDocuments: prevState.isImportingDocuments,
          documentError: prevState.documentError,
          documentWarning: prevState.documentWarning,
          refreshDocuments: prevState.refreshDocuments,
        });
      }
    });

    it('E: splits combined attachment error and cleanup warning independently in useAppStore', async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { useAppStore } = require('../src/state/useAppStore');
      const prevState = useAppStore.getState();

      const fakePicker: DocumentPickerAdapter = {
        pickGgufFile: jest.fn().mockResolvedValue(null),
        pickDocumentFiles: jest.fn().mockResolvedValue([]),
      };
      const fakeService = {
        importFromPicker: jest.fn().mockResolvedValue({
          imported: [],
          errors: [
            {
              fileName: 'attach.pdf',
              message:
                'SQLite attachment insert failed [Cleanup warning: Duplicate copy cleanup failed for "/x/dup.pdf": EACCES]',
            },
          ],
        }),
      };

      try {
        useAppStore.setState({
          documentImportService: fakeService,
          documentPicker: fakePicker,
          activeConversationId: 'conv-e1',
          isImportingDocuments: false,
          documentError: null,
          documentWarning: null,
          refreshDocuments: jest.fn().mockResolvedValue(undefined),
        });

        await useAppStore.getState().importDocumentsFromPicker();
        expect(useAppStore.getState().documentError).toBe('attach.pdf: SQLite attachment insert failed');
        expect(useAppStore.getState().documentWarning).toContain('attach.pdf:');
        expect(useAppStore.getState().documentWarning).toContain('EACCES');
      } finally {
        useAppStore.setState({
          documentImportService: prevState.documentImportService,
          documentPicker: prevState.documentPicker,
          activeConversationId: prevState.activeConversationId,
          isImportingDocuments: prevState.isImportingDocuments,
          documentError: prevState.documentError,
          documentWarning: prevState.documentWarning,
          refreshDocuments: prevState.refreshDocuments,
        });
      }
    });
  });

  describe('stale async status race across conversation switches', () => {
    it('suppresses stale warning/error in conversation B while preserving persisted doc and conv-A attachment', async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { useAppStore } = require('../src/state/useAppStore');
      const prev = useAppStore.getState();
      const { service, repo, fsDriver } = createHarness();
      const content = Buffer.from('%PDF-1.7 switch test');
      fsDriver.seedFile('/tmp/switch.pdf', content);

      let resolveDeferred!: (val: unknown) => void;
      const deferredPicker: DocumentPickerAdapter = {
        pickGgufFile: jest.fn().mockResolvedValue(null),
        pickDocumentFiles: jest.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              resolveDeferred = resolve;
            }),
        ),
      };

      try {
        useAppStore.setState({
          documentImportService: service,
          documentRepository: repo,
          documentPicker: deferredPicker,
          activeConversationId: 'conv-A',
          isImportingDocuments: false,
          documentError: null,
          documentWarning: null,
        });

        // Start import in conv-A while picker promise is still pending
        const importPromise = useAppStore.getState().importDocumentsFromPicker();
        expect(useAppStore.getState().isImportingDocuments).toBe(true);

        // User switches to conv-B mid-import
        useAppStore.getState().selectConversation('conv-B');
        expect(useAppStore.getState().activeConversationId).toBe('conv-B');

        // Fail unlink so the duplicate/valid copy produces a warning when resolved
        fsDriver.failNextUnlink = true;
        resolveDeferred([
          {
            localPath: '/tmp/switch.pdf',
            fileName: 'switch.pdf',
            mimeType: 'application/pdf',
            sizeBytes: content.byteLength,
          },
          {
            localPath: '/tmp/switch.pdf',
            fileName: 'switch-dup.pdf',
            mimeType: 'application/pdf',
            sizeBytes: content.byteLength,
          },
        ]);

        await importPromise;

        // Conv-B must NOT receive stale warning/error from conv-A's import
        expect(useAppStore.getState().documentWarning).toBeNull();
        expect(useAppStore.getState().documentError).toBeNull();
        expect(useAppStore.getState().isImportingDocuments).toBe(false);

        // Successful persistence and conv-A attachment must be preserved
        const allDocs = await repo.listDocuments();
        expect(allDocs).toHaveLength(1);
        expect(await repo.listDocumentsForConversation('conv-A')).toHaveLength(1);
        expect(await repo.listDocumentsForConversation('conv-B')).toHaveLength(0);
      } finally {
        useAppStore.setState({
          documentImportService: prev.documentImportService,
          documentRepository: prev.documentRepository,
          documentPicker: prev.documentPicker,
          activeConversationId: prev.activeConversationId,
          isImportingDocuments: prev.isImportingDocuments,
          documentError: prev.documentError,
          documentWarning: prev.documentWarning,
        });
      }
    });

    it('suppresses stale rejected import error and deleteDocument status after switching conversations', async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { useAppStore } = require('../src/state/useAppStore');
      const prev = useAppStore.getState();

      let rejectImport!: (err: Error) => void;
      const slowFailService = {
        importFromPicker: jest.fn().mockImplementation(
          () =>
            new Promise((_resolve, reject) => {
              rejectImport = reject;
            }),
        ),
      };

      let resolveDelete!: (res: { deleted: boolean; reason?: string; warning?: string }) => void;
      const slowRepo = {
        listDocuments: jest.fn().mockResolvedValue([]),
        getReferenceCounts: jest.fn().mockResolvedValue({}),
        listDocumentsForConversation: jest.fn().mockResolvedValue([]),
        deleteDocumentSafely: jest.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              resolveDelete = resolve;
            }),
        ),
      };

      try {
        useAppStore.setState({
          documentImportService: slowFailService,
          documentRepository: slowRepo,
          activeConversationId: 'conv-A',
          isImportingDocuments: false,
          documentError: null,
          documentWarning: null,
        });

        const imp = useAppStore.getState().importDocumentsFromPicker();
        useAppStore.getState().selectConversation('conv-B');
        rejectImport(new Error('conv-A import crashed'));
        await imp;
        expect(useAppStore.getState().documentError).toBeNull();
        expect(useAppStore.getState().isImportingDocuments).toBe(false);

        // Same check for deleteDocument()
        useAppStore.setState({ activeConversationId: 'conv-A' });
        const del = useAppStore.getState().deleteDocument('doc-x');
        useAppStore.getState().selectConversation('conv-B');
        resolveDelete({ deleted: false, reason: 'conv-A delete blocked' });
        const outcome = await del;
        expect(outcome.deleted).toBe(false);
        expect(useAppStore.getState().documentError).toBeNull();
      } finally {
        useAppStore.setState({
          documentImportService: prev.documentImportService,
          documentRepository: prev.documentRepository,
          activeConversationId: prev.activeConversationId,
          isImportingDocuments: prev.isImportingDocuments,
          documentError: prev.documentError,
          documentWarning: prev.documentWarning,
        });
      }
    });

    it('still surfaces warning/error normally when the user stays on the initiating conversation', async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { useAppStore } = require('../src/state/useAppStore');
      const prev = useAppStore.getState();

      let resolveDeferred!: (val: unknown) => void;
      const service = {
        importFromPicker: jest.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              resolveDeferred = resolve;
            }),
        ),
      };

      try {
        useAppStore.setState({
          documentImportService: service,
          activeConversationId: 'conv-stay',
          isImportingDocuments: false,
          documentError: null,
          documentWarning: null,
          refreshDocuments: jest.fn().mockResolvedValue(undefined),
        });

        const imp = useAppStore.getState().importDocumentsFromPicker();
        resolveDeferred({
          imported: [],
          errors: [{ fileName: 'bad.pdf', message: 'Invalid PDF header' }],
          warnings: [{ fileName: 'dup.pdf', message: 'Cleanup failed' }],
        });
        await imp;

        expect(useAppStore.getState().documentError).toBe('bad.pdf: Invalid PDF header');
        expect(useAppStore.getState().documentWarning).toBe('dup.pdf: Cleanup failed');
        expect(useAppStore.getState().isImportingDocuments).toBe(false);
      } finally {
        useAppStore.setState({
          documentImportService: prev.documentImportService,
          activeConversationId: prev.activeConversationId,
          isImportingDocuments: prev.isImportingDocuments,
          documentError: prev.documentError,
          documentWarning: prev.documentWarning,
          refreshDocuments: prev.refreshDocuments,
        });
      }
    });
  });

  describe('iOS RN 0.89 react-native-fs NSInteger interop patch', () => {
    it('patches RNFSManager.m read:/write: signatures idempotently', () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { execFileSync } = require('child_process');
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const os = require('os');
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rnfs-patch-test-'));
      const rnfsDir = path.join(tmpRoot, 'node_modules/react-native-fs');
      fs.mkdirSync(rnfsDir, { recursive: true });
      const target = path.join(rnfsDir, 'RNFSManager.m');
      const fixture = [
        'RCT_EXPORT_METHOD(write:(NSString *)filepath contents:(NSString *)base64Content position:(NSInteger)position resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {',
        '  [fH seekToFileOffset:position];',
        '}',
        'RCT_EXPORT_METHOD(read:(NSString *)filepath',
        '                  length: (NSInteger *)length',
        '                  position: (NSInteger *)position',
        '                  resolver:(RCTPromiseResolveBlock)resolve',
        '                  rejecter:(RCTPromiseRejectBlock)reject) {',
        '    [file seekToFileOffset: (int)position];',
        '    if ((int)length > 0) {',
        '        content = [file readDataOfLength: (int)length];',
        '    }',
        '}',
      ].join('\n');
      fs.writeFileSync(target, fixture, 'utf8');

      const script = path.join(__dirname, '..', 'scripts/patch-rnfs-ios.mjs');
      try {
        execFileSync(process.execPath, [script], { cwd: tmpRoot });
        const once = fs.readFileSync(target, 'utf8');
        expect(once).toContain('position:(double)position');
        expect(once).toContain('length: (double)length');
        expect(once).toContain('position: (double)position');
        expect(once).not.toContain('(NSInteger *)');
        expect(once).not.toContain('position:(NSInteger)');
        expect(once).toContain('readDataOfLength: (NSUInteger)length');

        // Second run is a no-op
        const secondOut = execFileSync(process.execPath, [script], { cwd: tmpRoot, encoding: 'utf8' });
        expect(secondOut).toMatch(/Already patched/i);
        expect(fs.readFileSync(target, 'utf8')).toBe(once);
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    });
  });

  describe('Stage 8B-1 image picker regression guard', () => {
    it('preserves Photos, Browse Files, and image removal alongside active Documents control', () => {
      const composer = fs.readFileSync(
        path.join(__dirname, '..', 'src/components/ChatComposer.tsx'),
        'utf8',
      );
      expect(composer).toContain('🖼 Photos');
      expect(composer).toContain('📁 Browse Files');
      expect(composer).toContain('📄 Documents');
      expect(composer).toContain('onRemoveAttachment');
      expect(composer).toContain('Stage 8C');
      expect(composer).toContain('Stage 8D');
    });
  });
});
