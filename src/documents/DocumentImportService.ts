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
  cleanupWarning?: string;
}

export interface DocumentImportBatchResult {
  imported: ImportedDocumentItemResult[];
  errors: Array<{ fileName: string; message: string }>;
  warnings?: Array<{ fileName: string; message: string }>;
}

function isUniqueSha256Error(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed/i.test(msg) && /sha256/i.test(msg);
}

/**
 * Orchestrates Stage 8B-2 Milestone 1 document import:
 *   1. Pick local files via native document picker.
 *   2. Copy into app-managed persistent storage with collision-safe name.
 *   3. Validate size, extension, MIME, and lightweight magic-byte header.
 *   4. Compute SHA-256 and deduplicate against existing documents.
 *   5. Persist metadata and optional conversation link atomically, or safely
 *      roll back only newly created state without masking the original error
 *      or silently losing track of undeleted duplicate copies.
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
    const warnings: Array<{ fileName: string; message: string }> = [];

    for (const file of files) {
      try {
        const result = await this.importSingleFile(file, options);
        imported.push(result);
        if (result.cleanupWarning) {
          warnings.push({ fileName: file.fileName, message: result.cleanupWarning });
        }
      } catch (err) {
        errors.push({
          fileName: file.fileName,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return warnings.length > 0 ? { imported, errors, warnings } : { imported, errors };
  }

  private async handleDuplicateImport(
    existing: LocalDocument,
    duplicateCopyPath: string,
    attachToConversationId?: string,
  ): Promise<ImportedDocumentItemResult> {
    const cleanup = await this.storage.deleteFileIfExists(duplicateCopyPath);
    const cleanupWarning = cleanup.error
      ? `Duplicate copy cleanup failed for "${duplicateCopyPath}": ${cleanup.error}`
      : undefined;

    if (attachToConversationId) {
      try {
        await this.repository.attachToConversation(attachToConversationId, existing.id);
      } catch (attachErr) {
        const baseMsg = attachErr instanceof Error ? attachErr.message : String(attachErr);
        if (cleanupWarning) {
          throw new Error(`${baseMsg} [Cleanup warning: ${cleanupWarning}]`);
        }
        throw attachErr;
      }
    }

    return cleanupWarning
      ? { document: existing, duplicate: true, cleanupWarning }
      : { document: existing, duplicate: true };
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
    let createdNewDocument = false;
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
        const duplicateCopyPath = managedPath;
        managedPath = null; // Never let outer catch touch the existing document's file
        return await this.handleDuplicateImport(
          existing,
          duplicateCopyPath,
          options?.attachToConversationId,
        );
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

      createdNewDocument = true;
      try {
        await this.repository.insertDocumentWithOptionalAttachment(
          record,
          options?.attachToConversationId,
        );
      } catch (insertErr) {
        // Handle concurrent duplicate import hitting the UNIQUE(sha256) index
        if (isUniqueSha256Error(insertErr)) {
          createdNewDocument = false;
          const concurrentExisting = await this.repository.findDocumentBySha256(sha256);
          if (concurrentExisting) {
            const duplicateCopyPath = managedPath;
            managedPath = null; // Never let outer catch touch the existing document's file
            return await this.handleDuplicateImport(
              concurrentExisting,
              duplicateCopyPath,
              options?.attachToConversationId,
            );
          }
        }
        throw insertErr;
      }

      return { document: record, duplicate: false };
    } catch (err) {
      const cleanupWarnings: string[] = [];

      // Only roll back a DB row created by this import and only when unreferenced
      if (createdNewDocument) {
        const dbRollback = await this.repository.deleteDocumentRecordIfUnreferenced(docId);
        if (dbRollback.error) {
          cleanupWarnings.push(`DB rollback failed: ${dbRollback.error}`);
        }
      }

      // Only delete the temporary managed file created by this import (never an existing doc's file)
      if (managedPath) {
        const fileCleanup = await this.storage.deleteFileIfExists(managedPath);
        if (fileCleanup.error) {
          cleanupWarnings.push(`File cleanup failed: ${fileCleanup.error}`);
        }
      }

      if (cleanupWarnings.length > 0) {
        const baseMsg = err instanceof Error ? err.message : String(err);
        throw new Error(`${baseMsg} [Cleanup warning: ${cleanupWarnings.join('; ')}]`);
      }

      throw err;
    }
  }
}
