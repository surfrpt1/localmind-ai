import type { ModelFileSystem } from './ModelLibrary';
import type { DownloadTransport } from './DownloadManager';
import { normalizeGgufKv } from '../inference/GgufParser';
import { GgufMetadata, InstalledModel } from '../types';
import { ModelLibrary } from './ModelLibrary';

function decodeBase64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function getModelsDirectoryPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const RNFS = require('react-native-fs') as typeof import('react-native-fs');
  return `${RNFS.DocumentDirectoryPath}/localmind_models`;
}

/**
 * Production react-native-fs adapter for ModelLibrary.
 * Reads only the first 256 KiB of a GGUF file to parse binary metadata without loading weights into RAM.
 */
export class RnfsModelFileSystem implements ModelFileSystem {
  private getFs(): typeof import('react-native-fs') {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('react-native-fs') as typeof import('react-native-fs');
  }

  async ensureModelsDir(): Promise<string> {
    const dir = getModelsDirectoryPath();
    const fs = this.getFs();
    if (!(await fs.exists(dir))) {
      await fs.mkdir(dir);
    }
    return dir;
  }

  async exists(path: string): Promise<boolean> {
    return this.getFs().exists(path);
  }

  async getFileSize(path: string): Promise<number> {
    const info = await this.getFs().stat(path);
    return Number(info.size);
  }

  async readHeaderBytes(path: string, maxBytes: number): Promise<Uint8Array> {
    const b64 = await this.getFs().read(path, maxBytes, 0, 'base64');
    return decodeBase64ToBytes(b64);
  }

  async readGgufMetadata(
    path: string,
    fileSizeBytes: number,
    filename: string,
  ): Promise<GgufMetadata | null> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const llama = require('llama.rn') as {
        loadLlamaModelInfo?: (modelPath: string) => Promise<Record<string, unknown>>;
      };
      if (typeof llama.loadLlamaModelInfo !== 'function') {
        return null;
      }
      const info = await llama.loadLlamaModelInfo(path);
      if (!info || typeof info !== 'object') {
        return null;
      }
      return normalizeGgufKv(info, {
        fileSizeBytes,
        fallbackFilename: filename,
      });
    } catch {
      return null;
    }
  }

  async deleteFile(path: string): Promise<void> {
    await this.getFs().unlink(path);
  }

  async getFreeStorageBytes(): Promise<number> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const DeviceInfo = require('react-native-device-info').default as typeof import('react-native-device-info').default;
      return await DeviceInfo.getFreeDiskStorage();
    } catch {
      return 0;
    }
  }
}

/**
 * Production react-native-fs DownloadTransport with real progress callbacks,
 * cancellation via stopDownload, HTTP Range headers, and native SHA-256 verification.
 */
export class RnfsDownloadTransport implements DownloadTransport {
  private getFs(): typeof import('react-native-fs') {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('react-native-fs') as typeof import('react-native-fs');
  }

  async downloadRange(options: {
    url: string;
    destinationPath: string;
    resumeFromByte: number;
    headers?: Record<string, string>;
    signal: AbortSignal;
    onProgress: (downloadedBytes: number, totalBytes: number) => void;
  }): Promise<{ totalBytes: number }> {
    const fs = this.getFs();
    const parentDir = options.destinationPath.replace(/\/[^/]+$/, '');
    if (parentDir && !(await fs.exists(parentDir))) {
      await fs.mkdir(parentDir);
    }

    const job = fs.downloadFile({
      fromUrl: options.url,
      toFile: options.destinationPath,
      headers: options.headers,
      background: true,
      discretionary: false,
      progressInterval: 250,
      progress: (res) => {
        options.onProgress(
          options.resumeFromByte + res.bytesWritten,
          options.resumeFromByte + res.contentLength,
        );
      },
    });

    const onAbort = () => {
      try {
        fs.stopDownload(job.jobId);
      } catch {
        // Ignore if already stopped
      }
    };
    options.signal.addEventListener('abort', onAbort, { once: true });

    try {
      const result = await job.promise;
      if (options.signal.aborted) {
        throw new Error('Download aborted');
      }
      if (result.statusCode < 200 || result.statusCode >= 300) {
        throw new Error(`HTTP ${result.statusCode} while downloading model`);
      }
      return { totalBytes: options.resumeFromByte + result.bytesWritten };
    } finally {
      options.signal.removeEventListener('abort', onAbort);
    }
  }

  async getFileSize(path: string): Promise<number> {
    const fs = this.getFs();
    if (!(await fs.exists(path))) {
      return 0;
    }
    const info = await fs.stat(path);
    return Number(info.size);
  }

  async computeSha256(path: string): Promise<string> {
    return this.getFs().hash(path, 'sha256');
  }

  async deleteFile(path: string): Promise<void> {
    const fs = this.getFs();
    if (await fs.exists(path)) {
      await fs.unlink(path);
    }
  }
}

export interface DocumentPickerAdapter {
  pickGgufFile(): Promise<{ localPath: string; fileName: string } | null>;
}

/**
 * Production iOS & Android native GGUF file picker using @react-native-documents/picker.
 * Copies content:// (Android) or security-scoped file:// (iOS) URIs into app documentDirectory
 * so llama.rn can mmap the GGUF file reliably across restarts.
 */
export class NativeDocumentPickerAdapter implements DocumentPickerAdapter {
  async pickGgufFile(): Promise<{ localPath: string; fileName: string } | null> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const picker = require('@react-native-documents/picker') as typeof import('@react-native-documents/picker');
    const results = await picker.pick({
      mode: 'import',
      type: [picker.types.allFiles],
      allowMultiSelection: false,
    });

    const picked = results[0];
    if (!picked) {
      return null;
    }

    const fileName = picked.name || `imported-${Date.now()}.gguf`;
    if (!fileName.toLowerCase().endsWith('.gguf')) {
      throw new Error(`Selected file "${fileName}" is not a .gguf model file.`);
    }

    const [copied] = await picker.keepLocalCopy({
      files: [{ uri: picked.uri, fileName }],
      destination: 'documentDirectory',
    });

    if (!copied || copied.status !== 'success') {
      throw new Error(
        copied && copied.status === 'error'
          ? `Failed to copy GGUF into app storage: ${copied.copyError}`
          : 'Failed to copy selected GGUF file into local app storage.',
      );
    }

    const normalizedPath = decodeURIComponent(copied.localUri.replace(/^file:\/\//, ''));
    return { localPath: normalizedPath, fileName };
  }
}

export async function importGgufViaPicker(
  picker: DocumentPickerAdapter,
  library: ModelLibrary,
): Promise<InstalledModel | null> {
  const picked = await picker.pickGgufFile();
  if (!picked) {
    return null;
  }
  return library.importLocalGguf({
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    filePath: picked.localPath,
    source: 'local_import',
    hfFilename: picked.fileName,
  });
}
