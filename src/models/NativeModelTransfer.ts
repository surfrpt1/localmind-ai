import type { ModelFileSystem } from './ModelLibrary';
import type { DownloadTransport } from './DownloadManager';
import { inferQuantizationFromFilename, normalizeGgufKv } from '../inference/GgufParser';
import { GgufMetadata, ImageAttachment, InstalledModel, InstalledProjector } from '../types';
import { ModelLibrary } from './ModelLibrary';
import {
  isProjectorFilename,
  normalizeLocalMediaPath,
  validateImageAttachment,
} from './VisionSupport';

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

export function getAttachmentsDirectoryPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const RNFS = require('react-native-fs') as typeof import('react-native-fs');
  return `${RNFS.DocumentDirectoryPath}/localmind_attachments`;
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

export interface PickedDocumentFile {
  localPath: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
}

export interface DocumentPickerAdapter {
  pickGgufFile(): Promise<{ localPath: string; fileName: string } | null>;
  pickMmprojFile?(): Promise<{ localPath: string; fileName: string; sizeBytes: number } | null>;
  pickImageFile?(): Promise<{ localPath: string; fileName: string; sizeBytes: number } | null>;
  pickImageFromLibrary?(): Promise<{ localPath: string; fileName: string; sizeBytes: number } | null>;
  pickDocumentFiles?(): Promise<PickedDocumentFile[]>;
}

/**
 * Production iOS & Android native file & image picker using @react-native-documents/picker@12.1.0.
 * Copies content:// (Android) or security-scoped file:// (iOS) URIs into app documentDirectory
 * so llama.rn can read GGUF models, mmproj projectors, and image attachments reliably across restarts.
 * Zero extra native dependencies required.
 */
export function extractPickedFilename(
  picked: { name?: string | null; uri?: string | null },
  fallback: string,
): string {
  if (picked.name && picked.name.trim().length > 0) {
    return picked.name.trim();
  }
  if (picked.uri && picked.uri.trim().length > 0) {
    const withoutQuery = picked.uri.split('?')[0].split('#')[0];
    const lastSeg = withoutQuery.split('/').pop() ?? '';
    try {
      const decoded = decodeURIComponent(lastSeg).trim();
      if (decoded.length > 0) {
        return decoded;
      }
    } catch {
      if (lastSeg.trim().length > 0) {
        return lastSeg.trim();
      }
    }
  }
  return fallback;
}

export class NativeDocumentPickerAdapter implements DocumentPickerAdapter {
  private isCancelError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const code = (err as { code?: string }).code;
    return code === 'OPERATION_CANCELED' || code === 'DOCUMENT_PICKER_CANCELED';
  }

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

    const fileName = extractPickedFilename(picked, `imported-${Date.now()}.gguf`);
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

  async pickMmprojFile(): Promise<{ localPath: string; fileName: string; sizeBytes: number } | null> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const picker = require('@react-native-documents/picker') as typeof import('@react-native-documents/picker');
    try {
      const results = await picker.pick({
        mode: 'import',
        type: [picker.types.allFiles],
        allowMultiSelection: false,
      });

      const picked = results[0];
      if (!picked) {
        return null;
      }

      const fileName = extractPickedFilename(picked, `mmproj-${Date.now()}.gguf`);
      if (!isProjectorFilename(fileName)) {
        throw new Error(
          `Selected file "${fileName}" is not a multimodal projector (.gguf file containing "mmproj").`,
        );
      }

      const [copied] = await picker.keepLocalCopy({
        files: [{ uri: picked.uri, fileName }],
        destination: 'documentDirectory',
      });

      if (!copied || copied.status !== 'success') {
        throw new Error(
          copied && copied.status === 'error'
            ? `Failed to copy projector into app storage: ${copied.copyError}`
            : 'Failed to copy selected projector file into local app storage.',
        );
      }

      const localPath = normalizeLocalMediaPath(copied.localUri);
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const RNFS = require('react-native-fs') as typeof import('react-native-fs');
      const info = await RNFS.stat(localPath);
      return { localPath, fileName, sizeBytes: Number(info.size) };
    } catch (err) {
      if (this.isCancelError(err)) {
        return null;
      }
      throw err;
    }
  }

  async pickImageFile(): Promise<{ localPath: string; fileName: string; sizeBytes: number } | null> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const picker = require('@react-native-documents/picker') as typeof import('@react-native-documents/picker');
    try {
      const results = await picker.pick({
        mode: 'import',
        type: [picker.types.images],
        allowMultiSelection: false,
      });

      const picked = results[0];
      if (!picked) {
        return null;
      }

      const fileName = extractPickedFilename(picked, `image-${Date.now()}.jpg`);
      const [copied] = await picker.keepLocalCopy({
        files: [{ uri: picked.uri, fileName }],
        destination: 'documentDirectory',
      });

      if (!copied || copied.status !== 'success') {
        throw new Error(
          copied && copied.status === 'error'
            ? `Failed to copy image into app storage: ${copied.copyError}`
            : 'Failed to copy selected image into local app storage.',
        );
      }

      const localPath = decodeURIComponent(copied.localUri.replace(/^file:\/\//, ''));
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const RNFS = require('react-native-fs') as typeof import('react-native-fs');
      const info = await RNFS.stat(localPath);
      const sizeBytes = Number(info.size);

      const validation = validateImageAttachment({ name: fileName, sizeBytes, exists: true });
      if (!validation.valid) {
        // Clean up rejected copy immediately
        try {
          if (await RNFS.exists(localPath)) {
            await RNFS.unlink(localPath);
          }
        } catch {
          // Best effort cleanup
        }
        throw new Error(validation.error);
      }

      return { localPath, fileName, sizeBytes };
    } catch (err) {
      if (this.isCancelError(err)) {
        return null;
      }
      throw err;
    }
  }

  async pickImageFromLibrary(): Promise<{ localPath: string; fileName: string; sizeBytes: number } | null> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const imagePicker = require('react-native-image-picker') as typeof import('react-native-image-picker');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const RNFS = require('react-native-fs') as typeof import('react-native-fs');

    const response = await imagePicker.launchImageLibrary({
      mediaType: 'photo',
      selectionLimit: 1,
      includeBase64: false,
      assetRepresentationMode: 'compatible',
      restrictMimeTypes: ['image/jpeg', 'image/png', 'image/bmp', 'image/gif'],
    });

    if (response.didCancel) {
      return null;
    }

    if (response.errorCode) {
      if (response.errorCode === 'permission') {
        throw new Error(
          'Photo library access was denied. Enable access in device Settings or use Browse Files instead.',
        );
      }
      throw new Error(response.errorMessage || `Could not open Photos gallery (${response.errorCode}).`);
    }

    const asset = response.assets?.[0];
    if (!asset?.uri) {
      return null;
    }

    const extFromType =
      asset.type === 'image/png'
        ? 'png'
        : asset.type === 'image/gif'
          ? 'gif'
          : asset.type === 'image/bmp'
            ? 'bmp'
            : 'jpg';
    const rawName = extractPickedFilename(
      { name: asset.fileName, uri: asset.uri },
      `photo-${Date.now()}.${extFromType}`,
    );
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');

    const attachmentsDir = getAttachmentsDirectoryPath();
    if (!(await RNFS.exists(attachmentsDir))) {
      await RNFS.mkdir(attachmentsDir);
    }
    const localPath = `${attachmentsDir}/${Date.now()}-${safeName}`;
    const sourceUri = normalizeLocalMediaPath(asset.uri);
    await RNFS.copyFile(sourceUri, localPath);

    const info = await RNFS.stat(localPath);
    const sizeBytes = Number(info.size);

    const validation = validateImageAttachment({ name: rawName, sizeBytes, exists: true });
    if (!validation.valid) {
      try {
        if (await RNFS.exists(localPath)) {
          await RNFS.unlink(localPath);
        }
      } catch {
        // Best effort cleanup
      }
      throw new Error(validation.error);
    }

    return { localPath, fileName: rawName, sizeBytes };
  }

  async pickDocumentFiles(): Promise<PickedDocumentFile[]> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const picker = require('@react-native-documents/picker') as typeof import('@react-native-documents/picker');
    try {
      const results = await picker.pick({
        mode: 'import',
        type: [picker.types.allFiles],
        allowMultiSelection: true,
      });

      if (!results || results.length === 0) {
        return [];
      }

      const filesToCopy = results.map((picked, index) => ({
        uri: picked.uri,
        fileName: extractPickedFilename(picked, `document-${Date.now()}-${index}`),
      }));

      const copiedList = await picker.keepLocalCopy({
        files: filesToCopy,
        destination: 'documentDirectory',
      });

      const out: PickedDocumentFile[] = [];
      for (let i = 0; i < copiedList.length; i += 1) {
        const copied = copiedList[i];
        const original = results[i];
        if (!copied || copied.status !== 'success') {
          const reason = copied && 'copyError' in copied ? copied.copyError : 'unknown error';
          throw new Error(`Could not copy "${filesToCopy[i].fileName}": ${reason}`);
        }
        out.push({
          localPath: normalizeLocalMediaPath(copied.localUri),
          fileName: filesToCopy[i].fileName,
          mimeType: original?.type ?? null,
          sizeBytes: typeof original?.size === 'number' ? original.size : null,
        });
      }
      return out;
    } catch (err) {
      if (this.isCancelError(err)) {
        return [];
      }
      throw err;
    }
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

export async function importMmprojViaPicker(
  picker: DocumentPickerAdapter,
  modelId: string,
): Promise<InstalledProjector | null> {
  if (!picker.pickMmprojFile) {
    throw new Error('Multimodal projector picker is not available on this platform.');
  }
  const picked = await picker.pickMmprojFile();
  if (!picked) {
    return null;
  }
  if (!isProjectorFilename(picked.fileName)) {
    throw new Error(`"${picked.fileName}" is not a valid mmproj GGUF file.`);
  }
  return {
    id: `mmproj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: picked.fileName.replace(/\.gguf$/i, ''),
    filePath: picked.localPath,
    fileSizeBytes: picked.sizeBytes,
    quantization: inferQuantizationFromFilename(picked.fileName),
    source: 'local_import',
    hfFilename: picked.fileName,
    importedAt: new Date().toISOString(),
    attachedModelId: modelId,
  };
}

export async function pickImageAttachment(
  picker: DocumentPickerAdapter,
): Promise<ImageAttachment | null> {
  if (!picker.pickImageFile) {
    throw new Error('Image picker is not available on this platform.');
  }
  const picked = await picker.pickImageFile();
  if (!picked) {
    return null;
  }
  const validation = validateImageAttachment({
    name: picked.fileName,
    sizeBytes: picked.sizeBytes,
    exists: true,
  });
  if (!validation.valid || !validation.mimeType) {
    throw new Error(validation.error ?? 'Selected image is invalid.');
  }
  return {
    id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'image',
    name: picked.fileName,
    localPath: picked.localPath,
    mimeType: validation.mimeType,
    sizeBytes: picked.sizeBytes,
    createdAt: new Date().toISOString(),
  };
}

export async function checkLocalFileExists(filePath: string): Promise<boolean> {
  const normalized = normalizeLocalMediaPath(filePath);
  if (!normalized) return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const RNFS = require('react-native-fs') as typeof import('react-native-fs');
    return await RNFS.exists(normalized);
  } catch {
    return false;
  }
}

export async function removeLocalFileIfExists(filePath: string): Promise<void> {
  const normalized = normalizeLocalMediaPath(filePath);
  if (!normalized) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const RNFS = require('react-native-fs') as typeof import('react-native-fs');
    if (await RNFS.exists(normalized)) {
      await RNFS.unlink(normalized);
    }
  } catch {
    // Best-effort cleanup
  }
}

export async function pickImageFromPhotoLibrary(
  picker: DocumentPickerAdapter,
): Promise<ImageAttachment | null> {
  if (!picker.pickImageFromLibrary) {
    throw new Error('Photos gallery picker is not available on this platform.');
  }
  const picked = await picker.pickImageFromLibrary();
  if (!picked) {
    return null;
  }
  const validation = validateImageAttachment({
    name: picked.fileName,
    sizeBytes: picked.sizeBytes,
    exists: true,
  });
  if (!validation.valid || !validation.mimeType) {
    throw new Error(validation.error ?? 'Selected photo is invalid.');
  }
  return {
    id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'image',
    name: picked.fileName,
    localPath: picked.localPath,
    mimeType: validation.mimeType,
    sizeBytes: picked.sizeBytes,
    createdAt: new Date().toISOString(),
  };
}
