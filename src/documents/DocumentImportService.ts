import { DocumentPickerAdapter, PickedDocumentFile } from '../models/NativeModelTransfer';
import { LocalDocument } from '../types';
import { DocumentRepository } from './DocumentRepository';
import { DocumentStorage } from './DocumentStorage';
import {
  buildStoredDocumentFilename,
  deriveDocumentTitle,
  validateDocumentHeaderBytes,
  validateDocumentMetadata,
} from './DocumentValidation';

export interface ImportedDocumentItemResult {
  document: LocalDocument;
  duplicate: boolean;
}

export interface DocumentImportBatchResult {
  imported: ImportedDocumentItemResult[];
  errors: Array<{ fileName: string; message: string }>;
}

/**
 * Orchestrates Stage 8B-2 Milestone 1 document import:
 *   1. Pick local files via native document picker.
 *   2. Copy into app-managed persistent storage with collision-safe name.
 *   3. Validate size, extension, MIME, and lightweight magic-byte header.
 *   4. Compute SHA-256 and deduplicate against existing documents.
 *   5. Persist metadata in SQLite, or delete the copied file on any failure.
 */
export class DocumentImportService {
  constructor(
    private readonly storage: DocumentStorage,
    private readonly repository: DocumentRepository,
  ) {}

  async importFromPicker(
    picker: DocumentPickerAdapter,
    options?: { attachToConversationId?: string },
  ): Promise<DocumentImportBatchResult> {
    if (!picker.pickDocumentFiles) {
      throw new Error('Native document picker is not available on this platform.');
    }

    const pickedFiles = await picker.pickDocumentFiles();
    if (!pickedFiles || pickedFiles.length === 0) {
      return { imported: [], errors: [] };
    }

    return this.importPickedFiles(pickedFiles, options);
  }

  async importPickedFiles(
    files: PickedDocumentFile[],
    options?: { attachToConversationId?: string },
  ): Promise<DocumentImportBatchResult> {
    const imported: ImportedDocumentItemResult[] = [];
    const errors: Array<{ fileName: string; message: string }> = [];

    for (const file of files) {
      try {
        const result = await this.importSingleFile(file, options);
        imported.push(result);
      } catch (err) {
        errors.push({
          fileName: file.fileName,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return { imported, errors };
  }

  private async importSingleFile(
    file: PickedDocumentFile,
    options?: { attachToConversationId?: string },
  ): Promise<ImportedDocumentItemResult> {
    const docId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const storedName = buildStoredDocumentFilename(docId, file.fileName);

    // Pre-check metadata when picker reports size
    if (file.sizeBytes !== null && file.sizeBytes !== undefined) {
      const preCheck = validateDocumentMetadata({
        fileName: file.fileName,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
      });
      if (!preCheck.valid) {
        throw new Error(preCheck.error ?? `Invalid document "${file.fileName}".`);
      }
    }

    let managedPath: string | null = null;
    try {
      // Copy into persistent app-managed storage (never keep dependency on picker URI)
      managedPath = await this.storage.copyIntoManagedStorage(file.localPath, storedName);

      const actualSize = await this.storage.getFileSize(managedPath);
      const validation = validateDocumentMetadata({
        fileName: file.fileName,
        mimeType: file.mimeType,
        sizeBytes: actualSize,
      });
      if (!validation.valid || !validation.format || !validation.extension || !validation.mimeType) {
        throw new Error(validation.error ?? `Invalid document "${file.fileName}".`);
      }

      const headerBase64 = await this.storage.readHeaderBase64(managedPath, 64);
      const headerCheck = validateDocumentHeaderBytes(
        validation.format,
        headerBase64,
        file.fileName,
      );
      if (!headerCheck.valid) {
        throw new Error(headerCheck.error ?? `Corrupted or disguised file "${file.fileName}".`);
      }

      const sha256 = await this.storage.computeSha256(managedPath);

      // Deduplicate by SHA-256 so re-importing the same bytes reuses the existing record
      const existing = await this.repository.findDocumentBySha256(sha256);
      if (existing) {
        await this.storage.deleteFileIfExists(managedPath);
        managedPath = null;
        if (options?.attachToConversationId) {
          await this.repository.attachToConversation(options.attachToConversationId, existing.id);
        }
        return { document: existing, duplicate: true };
      }

      const now = new Date().toISOString();
      const record: LocalDocument = {
        id: docId,
        title: deriveDocumentTitle(file.fileName),
        fileName: file.fileName,
        format: validation.format,
        extension: validation.extension,
        mimeType: validation.mimeType,
        filePath: managedPath,
        fileSizeBytes: actualSize,
        sha256,
        status: 'imported',
        importedAt: now,
        updatedAt: now,
      };

      await this.repository.upsertDocument(record);
      if (options?.attachToConversationId) {
        await this.repository.attachToConversation(options.attachToConversationId, record.id);
      }
      return { document: record, duplicate: false };
    } catch (err) {
      // Never leave partial or rejected files on disk or registered in SQLite
      if (managedPath) {
        await this.storage.deleteFileIfExists(managedPath);
      }
      throw err;
    }
  }
}
