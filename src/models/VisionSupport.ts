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
  '.gif',
  '.bmp',
] as const;

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
};

const UNSUPPORTED_MOBILE_IMAGE_EXTS = new Set(['.webp', '.heic', '.heif']);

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
  const lowerName = input.name.trim().toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';
  if (UNSUPPORTED_MOBILE_IMAGE_EXTS.has(ext)) {
    return {
      valid: false,
      error: `${ext.toUpperCase().slice(1)} images are not supported by llama.rn local vision. Convert "${input.name}" to JPG or PNG and try again.`,
    };
  }
  const mimeType = inferImageMimeType(input.name);
  if (!mimeType) {
    return {
      valid: false,
      error: `Unsupported image format for "${input.name}". Use JPG, JPEG, PNG, BMP, or GIF.`,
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

const GENERIC_MODEL_TOKENS = new Set([
  'model',
  'chat',
  'instruct',
  'vision',
  'multimodal',
  'vl',
  'vlm',
  'gguf',
  'mmproj',
  'proj',
  'projector',
  'llama',
  'qwen',
  'qwen2',
  'gemma',
  'mistral',
  'phi',
  'deepseek',
  'smollm',
  'internvl',
  'llava',
  'minicpm',
  'base',
  'latest',
  'preview',
  'mini',
  'small',
  'medium',
  'large',
  'f16',
  'f32',
  'bf16',
  'fp16',
  'fp32',
  'q4',
  'q5',
  'q6',
  'q8',
  'it',
  'v1',
  'v2',
  'v3',
]);

function extractSpecificTokens(value: string): string[] {
  const cleaned = value
    .toLowerCase()
    .replace(/\.gguf$/i, '')
    .replace(/mmproj[-_]?/gi, ' ')
    .replace(/[-_](f16|f32|bf16|fp16|fp32|q[0-9]_[a-z0-9_]+|instruct|chat|it|base)\b/gi, ' ')
    // Preserve decimal version numbers inside model identifiers (e.g., "qwen2.5", "3.2")
    .replace(/([a-z0-9])\.([0-9])/g, '$1__DOT__$2')
    .replace(/[^a-z0-9_]+/g, ' ')
    .replace(/__dot__/g, '.')
    .trim();

  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of cleaned.split(' ')) {
    if (token.length < 2) continue;
    if (GENERIC_MODEL_TOKENS.has(token)) continue;
    if (/^[0-9]+$/.test(token)) continue;
    if (!seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  }
  return out;
}

function normalizeModelStem(value: string): string {
  return value
    .toLowerCase()
    .replace(/\.gguf$/i, '')
    .replace(/mmproj[-_]?/gi, '')
    .replace(/[-_](f16|f32|bf16|fp16|fp32|q[0-9]_[a-z0-9_]+|instruct|chat|it|base)\b/gi, '')
    .replace(/[^a-z0-9]+/g, '');
}

export interface ProjectorCompatibilityResult {
  compatible: boolean;
  reason: string;
}

/**
 * Strict pairing check: never assumes arbitrary model/projector pairs match.
 * 1. Exact Hugging Face repository match when both carry hfRepoId.
 * 2. For local imports (without repo IDs), requires either identical normalized
 *    model stem or >= 2 shared specific non-generic identifier tokens.
 * Generic architecture names (e.g. "qwen", "llama", "vision") alone never match.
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

  // If only one side has a repo ID, compatibility cannot be verified reliably.
  if (model.hfRepoId || projector.hfRepoId) {
    const modelStem = normalizeModelStem(model.hfFilename ?? model.name);
    const projStem = normalizeModelStem(projector.hfFilename ?? projector.name);
    if (modelStem.length >= 6 && modelStem === projStem) {
      return {
        compatible: true,
        reason: `Matched exact normalized model identifier (${modelStem}).`,
      };
    }
    return {
      compatible: false,
      reason: `Cannot verify compatibility between "${model.name}" and local projector "${projector.name}" because only one file has repository metadata. Import both from the same model release.`,
    };
  }

  const modelStem = normalizeModelStem(model.hfFilename ?? model.name);
  const projStem = normalizeModelStem(projector.hfFilename ?? projector.name);
  if (modelStem.length >= 6 && modelStem === projStem) {
    return {
      compatible: true,
      reason: `Matched exact normalized model identifier (${modelStem}).`,
    };
  }

  const modelSpecific = extractSpecificTokens(`${model.name} ${model.hfFilename ?? ''}`);
  const projSpecific = new Set(extractSpecificTokens(`${projector.name} ${projector.hfFilename ?? ''}`));
  const shared = modelSpecific.filter((t) => projSpecific.has(t));

  if (shared.length >= 2) {
    return {
      compatible: true,
      reason: `Matched specific model identifiers: ${shared.slice(0, 3).join(', ')}.`,
    };
  }

  return {
    compatible: false,
    reason: `Could not verify compatibility between "${model.name}" and projector "${projector.name}". Local pairing requires an exact identifier match or at least 2 specific shared model identifiers (generic architecture names like "qwen" or "llama" are rejected).`,
  };
}

export function normalizeLocalMediaPath(pathOrUri: string): string {
  const trimmed = pathOrUri.trim();
  const stripped = trimmed.startsWith('file://') ? trimmed.slice(7) : trimmed;
  try {
    return decodeURIComponent(stripped);
  } catch {
    return stripped;
  }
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
