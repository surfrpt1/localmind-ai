import { normalizeLocalMediaPath } from '../models/VisionSupport';
import { sanitizeDocumentFilename } from './DocumentValidation';

export interface DocumentFileSystem {
  getDocumentsDirectory(): string;
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  copyFile(srcPath: string, destPath: string): Promise<void>;
  statSize(path: string): Promise<number>;
  readHeaderBase64(path: string, length: number): Promise<string>;
  sha256(path: string): Promise<string>;
  unlink(path: string): Promise<void>;
}

/**
 * Production React Native filesystem adapter backed by `react-native-fs@2.20.0`.
 * Uses streaming native file copy, native SHA-256 hashing, and tiny header reads
 * so large documents are never loaded into JS memory.
 */
export class NativeDocumentFileSystem implements DocumentFileSystem {
  private getRnfs(): typeof import('react-native-fs') {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('react-native-fs') as typeof import('react-native-fs');
  }

  getDocumentsDirectory(): string {
    const RNFS = this.getRnfs();
    return `${RNFS.DocumentDirectoryPath}/localmind_documents`;
  }

  async exists(path: string): Promise<boolean> {
    return this.getRnfs().exists(normalizeLocalMediaPath(path));
  }

  async mkdir(path: string): Promise<void> {
    await this.getRnfs().mkdir(normalizeLocalMediaPath(path));
  }

  async copyFile(srcPath: string, destPath: string): Promise<void> {
    const normalizedSrc = srcPath.startsWith('content://')
      ? srcPath
      : normalizeLocalMediaPath(srcPath);
    await this.getRnfs().copyFile(normalizedSrc, normalizeLocalMediaPath(destPath));
  }

  async statSize(path: string): Promise<number> {
    const info = await this.getRnfs().stat(normalizeLocalMediaPath(path));
    return Number(info.size);
  }

  async readHeaderBase64(path: string, length: number): Promise<string> {
    return this.getRnfs().read(normalizeLocalMediaPath(path), length, 0, 'base64');
  }

  async sha256(path: string): Promise<string> {
    const digest = await this.getRnfs().hash(normalizeLocalMediaPath(path), 'sha256');
    return digest.toLowerCase();
  }

  async unlink(path: string): Promise<void> {
    await this.getRnfs().unlink(normalizeLocalMediaPath(path));
  }
}

export class DocumentStorage {
  constructor(private readonly fs: DocumentFileSystem = new NativeDocumentFileSystem()) {}

  getDirectoryPath(): string {
    return this.fs.getDocumentsDirectory();
  }

  assertWithinDocumentsDir(targetPath: string): string {
    const root = normalizeLocalMediaPath(this.getDirectoryPath()).replace(/\/+$/, '');
    const normalized = normalizeLocalMediaPath(targetPath);
    const lower = normalized.toLowerCase();
    if (
      normalized.includes('\0') ||
      lower.includes('%2e%2e') ||
      normalized.includes('/../') ||
      normalized.endsWith('/..') ||
      !normalized.startsWith(`${root}/`)
    ) {
      throw new Error('Rejected document path outside app-managed storage directory.');
    }
    return normalized;
  }

  buildManagedPath(storedFileName: string): string {
    const safeName = sanitizeDocumentFilename(storedFileName);
    const fullPath = `${this.getDirectoryPath()}/${safeName}`;
    return this.assertWithinDocumentsDir(fullPath);
  }

  async ensureDirectory(): Promise<void> {
    const dir = this.getDirectoryPath();
    if (!(await this.fs.exists(dir))) {
      await this.fs.mkdir(dir);
    }
  }

  async copyIntoManagedStorage(sourceUri: string, storedFileName: string): Promise<string> {
    await this.ensureDirectory();
    const destPath = this.buildManagedPath(storedFileName);
    await this.fs.copyFile(sourceUri, destPath);
    return destPath;
  }

  async getFileSize(path: string): Promise<number> {
    return this.fs.statSize(this.assertWithinDocumentsDir(path));
  }

  async readHeaderBase64(path: string, length = 64): Promise<string> {
    return this.fs.readHeaderBase64(this.assertWithinDocumentsDir(path), length);
  }

  async computeSha256(path: string): Promise<string> {
    return this.fs.sha256(this.assertWithinDocumentsDir(path));
  }

  async exists(path: string): Promise<boolean> {
    return this.fs.exists(this.assertWithinDocumentsDir(path));
  }

  async deleteFileIfExists(path: string): Promise<{ deleted: boolean; error?: string }> {
    let safePath: string;
    try {
      safePath = this.assertWithinDocumentsDir(path);
    } catch (err) {
      return {
        deleted: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
    try {
      if (await this.fs.exists(safePath)) {
        await this.fs.unlink(safePath);
        return { deleted: true };
      }
      return { deleted: false };
    } catch (err) {
      return {
        deleted: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
