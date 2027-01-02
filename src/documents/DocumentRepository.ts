import type { Scalar } from '@op-engineering/op-sqlite';
import { DocumentFormat, DocumentImportStatus, LocalDocument } from '../types';
import { DocumentStorage } from './DocumentStorage';

export interface SqlExecutor {
  execute(
    query: string,
    params?: Scalar[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
  withTransaction?<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}

function rowToLocalDocument(row: Record<string, unknown>): LocalDocument {
  const err = row.error_message;
  return {
    id: String(row.id),
    title: String(row.title),
    fileName: String(row.file_name),
    format: String(row.format) as DocumentFormat,
    extension: String(row.extension),
    mimeType: String(row.mime_type),
    filePath: String(row.file_path),
    fileSizeBytes: Number(row.file_size_bytes),
    sha256: String(row.sha256),
    status: String(row.status) as DocumentImportStatus,
    ...(typeof err === 'string' && err.length > 0 ? { errorMessage: err } : {}),
    importedAt: String(row.imported_at),
    updatedAt: String(row.updated_at),
  };
}

/**
 * Relational repository for Stage 8B-2 Milestone 1 document metadata and
 * conversation-document associations.
 */
export class DocumentRepository {
  constructor(private readonly sql: SqlExecutor) {}

  private async runInTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    if (this.sql.withTransaction) {
      return this.sql.withTransaction(fn);
    }
    return fn(this.sql);
  }

  async upsertDocument(doc: LocalDocument, executor: SqlExecutor = this.sql): Promise<void> {
    await executor.execute(
      `INSERT INTO rag_documents (
        id, title, file_name, format, extension, mime_type, file_path,
        file_size_bytes, sha256, status, error_message, imported_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        file_name = excluded.file_name,
        format = excluded.format,
        extension = excluded.extension,
        mime_type = excluded.mime_type,
        file_path = excluded.file_path,
        file_size_bytes = excluded.file_size_bytes,
        sha256 = excluded.sha256,
        status = excluded.status,
        error_message = excluded.error_message,
        updated_at = excluded.updated_at;`,
      [
        doc.id,
        doc.title,
        doc.fileName,
        doc.format,
        doc.extension,
        doc.mimeType,
        doc.filePath,
        doc.fileSizeBytes,
        doc.sha256,
        doc.status,
        doc.errorMessage ?? null,
        doc.importedAt,
        doc.updatedAt,
      ],
    );
  }

  /**
   * Inserts a new document record and optionally links it to a conversation.
   * Uses a scoped transaction executor when available to avoid nested
   * deadlocks and isolate writes; otherwise performs a safe conditional
   * rollback if linking fails so no orphan row remains.
   */
  async insertDocumentWithOptionalAttachment(
    doc: LocalDocument,
    conversationId?: string,
  ): Promise<void> {
    if (this.sql.withTransaction) {
      await this.sql.withTransaction(async (tx) => {
        await this.upsertDocument(doc, tx);
        if (conversationId) {
          await this.attachToConversation(conversationId, doc.id, tx);
        }
      });
      return;
    }

    await this.upsertDocument(doc);
    if (!conversationId) {
      return;
    }

    try {
      await this.attachToConversation(conversationId, doc.id);
    } catch (attachErr) {
      const rollback = await this.deleteDocumentRecordIfUnreferenced(doc.id);
      if (rollback.error) {
        const baseMsg = attachErr instanceof Error ? attachErr.message : String(attachErr);
        throw new Error(`${baseMsg} [Cleanup warning: ${rollback.error}]`);
      }
      throw attachErr;
    }
  }

  async getDocumentById(
    documentId: string,
    executor: SqlExecutor = this.sql,
  ): Promise<LocalDocument | null> {
    const res = await executor.execute(
      'SELECT * FROM rag_documents WHERE id = ? LIMIT 1;',
      [documentId],
    );
    return res.rows[0] ? rowToLocalDocument(res.rows[0]) : null;
  }

  async findDocumentBySha256(sha256: string): Promise<LocalDocument | null> {
    const res = await this.sql.execute(
      'SELECT * FROM rag_documents WHERE sha256 = ? LIMIT 1;',
      [sha256.toLowerCase()],
    );
    return res.rows[0] ? rowToLocalDocument(res.rows[0]) : null;
  }

  async listDocuments(): Promise<LocalDocument[]> {
    const res = await this.sql.execute(
      'SELECT * FROM rag_documents ORDER BY imported_at DESC;',
    );
    return res.rows.map(rowToLocalDocument);
  }

  async attachToConversation(
    conversationId: string,
    documentId: string,
    executor: SqlExecutor = this.sql,
  ): Promise<void> {
    await executor.execute(
      `INSERT OR IGNORE INTO conversation_documents (conversation_id, document_id, attached_at)
       VALUES (?, ?, ?);`,
      [conversationId, documentId, new Date().toISOString()],
    );
  }

  async detachFromConversation(
    conversationId: string,
    documentId: string,
    executor: SqlExecutor = this.sql,
  ): Promise<void> {
    await executor.execute(
      'DELETE FROM conversation_documents WHERE conversation_id = ? AND document_id = ?;',
      [conversationId, documentId],
    );
  }

  async removeAllLinksForConversation(
    conversationId: string,
    executor: SqlExecutor = this.sql,
  ): Promise<void> {
    await executor.execute(
      'DELETE FROM conversation_documents WHERE conversation_id = ?;',
      [conversationId],
    );
  }

  async listDocumentsForConversation(conversationId: string): Promise<LocalDocument[]> {
    const res = await this.sql.execute(
      `SELECT d.* FROM rag_documents d
       INNER JOIN conversation_documents cd ON cd.document_id = d.id
       WHERE cd.conversation_id = ?
       ORDER BY cd.attached_at ASC;`,
      [conversationId],
    );
    return res.rows.map(rowToLocalDocument);
  }

  async countConversationReferences(
    documentId: string,
    executor: SqlExecutor = this.sql,
  ): Promise<number> {
    const res = await executor.execute(
      'SELECT COUNT(*) AS ref_count FROM conversation_documents WHERE document_id = ?;',
      [documentId],
    );
    return Number(res.rows[0]?.ref_count ?? 0);
  }

  async getReferenceCounts(): Promise<Record<string, number>> {
    const res = await this.sql.execute(
      'SELECT document_id, COUNT(*) AS ref_count FROM conversation_documents GROUP BY document_id;',
    );
    const counts: Record<string, number> = {};
    for (const row of res.rows) {
      counts[String(row.document_id)] = Number(row.ref_count ?? 0);
    }
    return counts;
  }

  /**
   * Deletes only the DB record when no conversation references it. Used for
   * safe rollback after a failed import without ever removing referenced docs.
   */
  async deleteDocumentRecordIfUnreferenced(
    documentId: string,
    executor: SqlExecutor = this.sql,
  ): Promise<{ deleted: boolean; error?: string }> {
    try {
      await executor.execute(
        `DELETE FROM rag_documents
         WHERE id = ?
           AND NOT EXISTS (
             SELECT 1 FROM conversation_documents WHERE document_id = ?
           );`,
        [documentId, documentId],
      );
      const stillExists = await this.getDocumentById(documentId, executor);
      return { deleted: stillExists === null };
    } catch (err) {
      return {
        deleted: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Atomically deletes a document record only when no conversation references
   * it, then deletes its managed file only after DB deletion is confirmed.
   */
  async deleteDocumentSafely(
    documentId: string,
    storage: DocumentStorage,
  ): Promise<{ deleted: boolean; reason?: string; refCount: number; warning?: string }> {
    const dbOutcome = await this.runInTransaction(async (tx) => {
      const doc = await this.getDocumentById(documentId, tx);
      if (!doc) {
        return { kind: 'missing' as const };
      }

      await tx.execute(
        `DELETE FROM rag_documents
         WHERE id = ?
           AND NOT EXISTS (
             SELECT 1 FROM conversation_documents WHERE document_id = ?
           );`,
        [documentId, documentId],
      );

      const remaining = await this.getDocumentById(documentId, tx);
      if (remaining) {
        const refCount = await this.countConversationReferences(documentId, tx);
        return { kind: 'referenced' as const, doc, refCount };
      }

      return { kind: 'deleted' as const, doc };
    });

    if (dbOutcome.kind === 'missing') {
      return { deleted: false, reason: 'Document not found.', refCount: 0 };
    }

    if (dbOutcome.kind === 'referenced') {
      const count = dbOutcome.refCount;
      return {
        deleted: false,
        reason: `Document "${dbOutcome.doc.fileName}" is still attached to ${count} conversation${count === 1 ? '' : 's'}. Detach it first before deleting.`,
        refCount: count,
      };
    }

    const fileResult = await storage.deleteFileIfExists(dbOutcome.doc.filePath);
    if (fileResult.error) {
      return {
        deleted: true,
        refCount: 0,
        warning: `Document record deleted, but file cleanup failed: ${fileResult.error}`,
      };
    }

    return { deleted: true, refCount: 0 };
  }
}
