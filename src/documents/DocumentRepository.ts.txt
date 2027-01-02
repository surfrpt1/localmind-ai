import type { Scalar } from '@op-engineering/op-sqlite';
import { DocumentFormat, DocumentImportStatus, LocalDocument } from '../types';
import { DocumentStorage } from './DocumentStorage';

export interface SqlExecutor {
  execute(
    query: string,
    params?: Scalar[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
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

  async upsertDocument(doc: LocalDocument): Promise<void> {
    await this.sql.execute(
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

  async getDocumentById(documentId: string): Promise<LocalDocument | null> {
    const res = await this.sql.execute(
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

  async attachToConversation(conversationId: string, documentId: string): Promise<void> {
    await this.sql.execute(
      `INSERT OR IGNORE INTO conversation_documents (conversation_id, document_id, attached_at)
       VALUES (?, ?, ?);`,
      [conversationId, documentId, new Date().toISOString()],
    );
  }

  async detachFromConversation(conversationId: string, documentId: string): Promise<void> {
    await this.sql.execute(
      'DELETE FROM conversation_documents WHERE conversation_id = ? AND document_id = ?;',
      [conversationId, documentId],
    );
  }

  async removeAllLinksForConversation(conversationId: string): Promise<void> {
    await this.sql.execute(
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

  async countConversationReferences(documentId: string): Promise<number> {
    const res = await this.sql.execute(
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
   * Deletes a document record and its managed file only when no conversation
   * references it. Returns `{ deleted: false, reason }` when still attached.
   */
  async deleteDocumentSafely(
    documentId: string,
    storage: DocumentStorage,
  ): Promise<{ deleted: boolean; reason?: string; refCount: number }> {
    const doc = await this.getDocumentById(documentId);
    if (!doc) {
      return { deleted: false, reason: 'Document not found.', refCount: 0 };
    }

    const refCount = await this.countConversationReferences(documentId);
    if (refCount > 0) {
      return {
        deleted: false,
        reason: `Document "${doc.fileName}" is still attached to ${refCount} conversation${refCount === 1 ? '' : 's'}. Detach it first before deleting.`,
        refCount,
      };
    }

    await this.sql.execute('DELETE FROM rag_documents WHERE id = ?;', [documentId]);
    await storage.deleteFileIfExists(doc.filePath);
    return { deleted: true, refCount: 0 };
  }
}
