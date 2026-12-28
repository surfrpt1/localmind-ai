import { parseGgufHeader } from '../inference/GgufParser';
import { GgufMetadata, InstalledModel } from '../types';

export interface ModelFileSystem {
  exists(path: string): Promise<boolean>;
  getFileSize(path: string): Promise<number>;
  readHeaderBytes(path: string, maxBytes: number): Promise<Uint8Array>;
  readGgufMetadata?(path: string, fileSizeBytes: number, filename: string): Promise<GgufMetadata | null>;
  deleteFile(path: string): Promise<void>;
  getFreeStorageBytes(): Promise<number>;
}

export interface StorageSummary {
  installedCount: number;
  totalModelsSizeBytes: number;
  freeStorageBytes: number;
}

/**
 * Manages the user's local GGUF model library: importing local files,
 * inspecting GGUF binary metadata, checking compatibility, and freeing storage.
 */
export class ModelLibrary {
  private models = new Map<string, InstalledModel>();

  constructor(private readonly fs: ModelFileSystem) {}

  hydrate(models: InstalledModel[]): void {
    this.models.clear();
    for (const m of models) {
      this.models.set(m.id, m);
    }
  }

  listModels(): InstalledModel[] {
    return Array.from(this.models.values()).sort((a, b) =>
      b.importedAt.localeCompare(a.importedAt),
    );
  }

  getModel(id: string): InstalledModel | undefined {
    return this.models.get(id);
  }

  async importLocalGguf(params: {
    id: string;
    filePath: string;
    source?: 'local_import' | 'huggingface';
    hfRepoId?: string;
    hfFilename?: string;
    sha256?: string;
  }): Promise<InstalledModel> {
    const fileExists = await this.fs.exists(params.filePath);
    if (!fileExists) {
      throw new Error(`GGUF file does not exist at path: ${params.filePath}`);
    }

    const fileSizeBytes = await this.fs.getFileSize(params.filePath);
    const filename = params.hfFilename ?? params.filePath.split(/[\\/]/).pop() ?? 'model.gguf';
    let metadata: GgufMetadata | null = null;
    if (this.fs.readGgufMetadata) {
      metadata = await this.fs.readGgufMetadata(params.filePath, fileSizeBytes, filename);
    }
    if (!metadata) {
      const headerBytes = await this.fs.readHeaderBytes(params.filePath, 256 * 1024);
      metadata = parseGgufHeader(headerBytes, fileSizeBytes, filename);
    }

    const installed: InstalledModel = {
      id: params.id,
      name: metadata.modelName,
      family: metadata.architecture,
      filePath: params.filePath,
      fileSizeBytes,
      quantization: metadata.quantization,
      sha256: params.sha256,
      source: params.source ?? 'local_import',
      hfRepoId: params.hfRepoId,
      hfFilename: params.hfFilename,
      importedAt: new Date().toISOString(),
      metadata,
    };

    this.models.set(installed.id, installed);
    return installed;
  }

  async deleteModel(id: string): Promise<boolean> {
    const existing = this.models.get(id);
    if (!existing) {
      return false;
    }
    if (await this.fs.exists(existing.filePath)) {
      await this.fs.deleteFile(existing.filePath);
    }
    this.models.delete(id);
    return true;
  }

  async getStorageSummary(): Promise<StorageSummary> {
    let totalModelsSizeBytes = 0;
    for (const m of this.models.values()) {
      totalModelsSizeBytes += m.fileSizeBytes;
    }
    const freeStorageBytes = await this.fs.getFreeStorageBytes();
    return {
      installedCount: this.models.size,
      totalModelsSizeBytes,
      freeStorageBytes,
    };
  }
}
