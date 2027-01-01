import { DeviceProfile, HuggingFaceGgufFile, InstalledModel, InstalledProjector } from '../types';

/**
 * Conservative Stage 8B-1 limits tailored for iPad Air 5 (Apple M1, 8 GB RAM)
 * and ARM64 mobile devices running local llama.rn vision inference.
 */
export const MAX_IMAGES_PER_MESSAGE = 1;
export const MAX_IMAGE_FILE_BYTES = 15 * 1024 * 1024; // 15 MiB
export const DEFAULT_IMAGE_MIN_TOKENS = 128;
export const DEFAULT_IMAGE_MAX_TOKENS = 512;
export const VISION_COMPUTE_OVERHEAD_BYTES = 160 * 1024 * 1024; // 160 MiB working buffer

export const SUPPORTED_IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.heic',
  '.bmp',
] as const;

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.bmp': 'image/bmp',
};

export function inferImageMimeType(filename: string): string | null {
  const lower = filename.trim().toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = lower.slice(dot);
  return MIME_BY_EXT[ext] ?? null;
}

export function isSupportedImageFilename(filename: string): boolean {
  return inferImageMimeType(filename) !== null;
}

export function isProjectorFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  return lower.endsWith('.gguf') && lower.includes('mmproj');
}

export function filterProjectorFiles(files: HuggingFaceGgufFile[]): HuggingFaceGgufFile[] {
  return files.filter((f) => isProjectorFilename(f.filename));
}

export interface ImageValidationResult {
  valid: boolean;
  mimeType?: string;
  error?: string;
}

export function validateImageAttachment(input: {
  name: string;
  sizeBytes: number;
  exists?: boolean;
}): ImageValidationResult {
  if (input.exists === false) {
    return {
      valid: false,
      error: `Image file "${input.name}" could not be found on device.`,
    };
  }
  const mimeType = inferImageMimeType(input.name);
  if (!mimeType) {
    return {
      valid: false,
      error: `Unsupported image format for "${input.name}". Use JPG, PNG, WEBP, GIF, HEIC, or BMP.`,
    };
  }
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return {
      valid: false,
      error: `Image file "${input.name}" appears empty or unreadable.`,
    };
  }
  if (input.sizeBytes > MAX_IMAGE_FILE_BYTES) {
    const mb = (input.sizeBytes / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Image "${input.name}" is ${mb} MB, exceeding the 15 MB mobile vision safety limit.`,
    };
  }
  return { valid: true, mimeType };
}

function normalizeTokenString(value: string): string {
  return value
    .toLowerCase()
    .replace(/\.gguf$/i, '')
    .replace(/mmproj[-_]?/gi, '')
    .replace(/[-_](f16|f32|bf16|q[0-9]_[a-z0-9_]+|instruct|chat|it|v[0-9.]+)\b/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface ProjectorCompatibilityResult {
  compatible: boolean;
  reason: string;
}

/**
 * Conservative pairing check: never assumes arbitrary model/projector pairs match.
 * Accepts exact Hugging Face repository match or shared normalized model family identifier.
 */
export function checkProjectorCompatibility(
  model: InstalledModel,
  projector: InstalledProjector,
): ProjectorCompatibilityResult {
  if (!isProjectorFilename(projector.hfFilename ?? projector.filePath)) {
    return {
      compatible: false,
      reason: `"${projector.name}" does not appear to be an mmproj GGUF file.`,
    };
  }

  if (model.hfRepoId && projector.hfRepoId) {
    if (model.hfRepoId.toLowerCase() === projector.hfRepoId.toLowerCase()) {
      return {
        compatible: true,
        reason: `Matched repository: ${model.hfRepoId}`,
      };
    }
    return {
      compatible: false,
      reason: `Projector repository (${projector.hfRepoId}) does not match model repository (${model.hfRepoId}).`,
    };
  }

  const modelNorm = normalizeTokenString(`${model.name} ${model.hfFilename ?? ''}`);
  const projNorm = normalizeTokenString(`${projector.name} ${projector.hfFilename ?? ''}`);
  const modelTokens = modelNorm.split(' ').filter((t) => t.length >= 3);
  const projTokens = new Set(projNorm.split(' ').filter((t) => t.length >= 3));

  const shared = modelTokens.filter((t) => projTokens.has(t));
  if (shared.length > 0) {
    return {
      compatible: true,
      reason: `Matched model family token(s): ${shared.slice(0, 3).join(', ')}.`,
    };
  }

  return {
    compatible: false,
    reason: `Could not verify compatibility between "${model.name}" and projector "${projector.name}". Import the matching mmproj from the same model release.`,
  };
}

/**
 * Theoretical additional RAM required when a multimodal projector is loaded alongside
 * a text GGUF model (projector weights with slight alignment padding + working buffer).
 */
export function estimateVisionOverheadBytes(projectorSizeBytes: number): number {
  const safeSize = Math.max(0, projectorSizeBytes);
  return Math.round(safeSize * 1.15) + VISION_COMPUTE_OVERHEAD_BYTES;
}

export function canFitVisionOverhead(
  textFootprintBytes: number,
  projectorSizeBytes: number,
  device: DeviceProfile | null,
): { fits: boolean; estimatedTotalBytes: number; overheadBytes: number; message: string } {
  const overheadBytes = estimateVisionOverheadBytes(projectorSizeBytes);
  const estimatedTotalBytes = textFootprintBytes + overheadBytes;
  if (!device) {
    return {
      fits: false,
      estimatedTotalBytes,
      overheadBytes,
      message: 'Device memory profile is unavailable; cannot confirm vision compatibility.',
    };
  }
  const fits = estimatedTotalBytes <= device.runtimeMemoryLimitBytes;
  if (!fits) {
    const totalGb = (estimatedTotalBytes / 1024 ** 3).toFixed(2);
    const limitGb = (device.runtimeMemoryLimitBytes / 1024 ** 3).toFixed(2);
    return {
      fits: false,
      estimatedTotalBytes,
      overheadBytes,
      message: `Estimated vision footprint (${totalGb} GB theoretical) exceeds device safe limit (${limitGb} GB). Use a smaller quantization or projector.`,
    };
  }
  return {
    fits: true,
    estimatedTotalBytes,
    overheadBytes,
    message: 'Estimated vision footprint fits within safe device memory limits.',
  };
}
