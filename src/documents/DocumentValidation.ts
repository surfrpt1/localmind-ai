import { DocumentFormat } from '../types';

export const MAX_DOCUMENT_FILE_BYTES = 50 * 1024 * 1024; // 50 MiB conservative mobile import limit

export interface DocumentFormatSpec {
  format: DocumentFormat;
  label: string;
  extensions: string[];
  canonicalMimeType: string;
  acceptedMimeTypes: string[];
}

export const SUPPORTED_DOCUMENT_FORMATS: Record<DocumentFormat, DocumentFormatSpec> = {
  pdf: {
    format: 'pdf',
    label: 'PDF',
    extensions: ['.pdf'],
    canonicalMimeType: 'application/pdf',
    acceptedMimeTypes: ['application/pdf', 'application/x-pdf'],
  },
  docx: {
    format: 'docx',
    label: 'DOCX',
    extensions: ['.docx'],
    canonicalMimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    acceptedMimeTypes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'application/octet-stream',
    ],
  },
  txt: {
    format: 'txt',
    label: 'TXT',
    extensions: ['.txt'],
    canonicalMimeType: 'text/plain',
    acceptedMimeTypes: ['text/plain', 'application/octet-stream'],
  },
  md: {
    format: 'md',
    label: 'MD',
    extensions: ['.md', '.markdown'],
    canonicalMimeType: 'text/markdown',
    acceptedMimeTypes: ['text/markdown', 'text/x-markdown', 'text/plain', 'application/octet-stream'],
  },
  csv: {
    format: 'csv',
    label: 'CSV',
    extensions: ['.csv'],
    canonicalMimeType: 'text/csv',
    acceptedMimeTypes: [
      'text/csv',
      'application/csv',
      'text/comma-separated-values',
      'application/vnd.ms-excel',
      'text/plain',
      'application/octet-stream',
    ],
  },
  json: {
    format: 'json',
    label: 'JSON',
    extensions: ['.json'],
    canonicalMimeType: 'application/json',
    acceptedMimeTypes: ['application/json', 'text/json', 'text/plain', 'application/octet-stream'],
  },
};

export interface DocumentValidationResult {
  valid: boolean;
  format?: DocumentFormat;
  extension?: string;
  mimeType?: string;
  error?: string;
}

const GENERIC_BINARY_MIMES = new Set(['application/octet-stream', '']);

export function extractFileExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === base.length - 1) {
    return '';
  }
  return base.slice(dotIdx).toLowerCase();
}

export function sanitizeDocumentFilename(rawName: string): string {
  // Strip any directory segments and disallow path traversal tokens
  const stripped = rawName.split(/[\\/]/).pop() ?? 'document';
  const noDots = stripped.replace(/\.\.+/g, '_').replace(/^\.+/, '');
  const cleaned = noDots.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  const trimmed = cleaned.replace(/^_+|_+$/g, '');
  if (!trimmed || trimmed === '.' || trimmed === '..') {
    return 'document';
  }
  return trimmed.length > 120 ? trimmed.slice(trimmed.length - 120) : trimmed;
}

export function buildStoredDocumentFilename(documentId: string, originalFileName: string): string {
  const safeId = documentId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeName = sanitizeDocumentFilename(originalFileName);
  return `${safeId}_${safeName}`;
}

export function deriveDocumentTitle(fileName: string): string {
  const base = (fileName.split(/[\\/]/).pop() ?? fileName).trim();
  const ext = extractFileExtension(base);
  const withoutExt = ext ? base.slice(0, -ext.length) : base;
  return withoutExt.trim() || base || 'Untitled Document';
}

export function resolveFormatByExtension(extension: string): DocumentFormatSpec | null {
  const ext = extension.toLowerCase();
  for (const spec of Object.values(SUPPORTED_DOCUMENT_FORMATS)) {
    if (spec.extensions.includes(ext)) {
      return spec;
    }
  }
  return null;
}

export function validateDocumentMetadata(input: {
  fileName: string;
  mimeType?: string | null;
  sizeBytes: number;
}): DocumentValidationResult {
  const ext = extractFileExtension(input.fileName);
  const spec = resolveFormatByExtension(ext);

  if (!spec) {
    return {
      valid: false,
      error: `Unsupported file type "${ext || 'unknown'}". Supported formats: PDF, DOCX, TXT, MD, CSV, JSON.`,
    };
  }

  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return {
      valid: false,
      error: `File "${input.fileName}" is empty or unreadable.`,
    };
  }

  if (input.sizeBytes > MAX_DOCUMENT_FILE_BYTES) {
    const sizeMb = (input.sizeBytes / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `File "${input.fileName}" is ${sizeMb} MB, exceeding the 50 MB mobile import limit.`,
    };
  }

  const normalizedMime = (input.mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (
    !GENERIC_BINARY_MIMES.has(normalizedMime) &&
    !spec.acceptedMimeTypes.includes(normalizedMime)
  ) {
    return {
      valid: false,
      error: `File "${input.fileName}" reports MIME type "${normalizedMime}", which does not match ${spec.label}.`,
    };
  }

  return {
    valid: true,
    format: spec.format,
    extension: ext,
    mimeType:
      normalizedMime && !GENERIC_BINARY_MIMES.has(normalizedMime)
        ? normalizedMime
        : spec.canonicalMimeType,
  };
}

function decodeBase64ToBytes(base64: string): number[] {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i += 4) {
    const c1 = chars.indexOf(clean[i]);
    const c2 = chars.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? -1 : chars.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? -1 : chars.indexOf(clean[i + 3]);

    if (c1 < 0 || c2 < 0) break;
    bytes.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0) {
      bytes.push(((c2 & 15) << 4) | (c3 >> 2));
    }
    if (c4 >= 0 && c3 >= 0) {
      bytes.push(((c3 & 3) << 6) | c4);
    }
  }
  return bytes;
}

/**
 * Lightweight header check so disguised/corrupt files are not trusted by extension alone.
 * Reads only a tiny slice (never loads the entire document into RAM).
 */
export function validateDocumentHeaderBytes(
  format: DocumentFormat,
  headerBase64: string,
  fileName: string,
): { valid: boolean; error?: string } {
  const bytes = decodeBase64ToBytes(headerBase64);
  if (bytes.length === 0) {
    return { valid: false, error: `Could not read header bytes from "${fileName}".` };
  }

  if (format === 'pdf') {
    // PDF files must start with "%PDF-" (0x25 0x50 0x44 0x46 0x2D)
    const isPdf =
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d;
    if (!isPdf) {
      return {
        valid: false,
        error: `File "${fileName}" does not appear to be a valid PDF document (missing PDF header).`,
      };
    }
    return { valid: true };
  }

  if (format === 'docx') {
    // DOCX is a ZIP container starting with "PK\x03\x04" (0x50 0x4B 0x03 0x04)
    const isZip =
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04;
    if (!isZip) {
      return {
        valid: false,
        error: `File "${fileName}" does not appear to be a valid DOCX archive.`,
      };
    }
    return { valid: true };
  }

  // Text-based formats (TXT, MD, CSV, JSON): reject binary files containing NUL bytes
  const hasNullByte = bytes.some((b) => b === 0x00);
  if (hasNullByte) {
    return {
      valid: false,
      error: `File "${fileName}" contains binary data and is not a valid ${format.toUpperCase()} text file.`,
    };
  }

  return { valid: true };
}
