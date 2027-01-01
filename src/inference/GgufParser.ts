import { GgufMetadata, QuantizationType } from '../types';

const GGUF_MAGIC = 0x46554747; // 'GGUF' little-endian

const enum GgufValueType {
  UINT8 = 0,
  INT8 = 1,
  UINT16 = 2,
  INT16 = 3,
  UINT32 = 4,
  INT32 = 5,
  FLOAT32 = 6,
  BOOL = 7,
  STRING = 8,
  ARRAY = 9,
  UINT64 = 10,
  INT64 = 11,
  FLOAT64 = 12,
}

/**
 * Maps llama.cpp `general.file_type` enum codes to GGUF quantization names.
 * Reference: llama.cpp ggml/include/ggml.h & llama.h `llama_ftype`.
 */
export const GGUF_FILE_TYPE_MAP: Record<number, QuantizationType> = {
  0: 'F16',
  1: 'F16',
  2: 'Q4_0',
  7: 'Q8_0',
  8: 'Q5_0',
  10: 'Q2_K',
  11: 'Q3_K_S',
  12: 'Q3_K_M',
  13: 'Q3_K_L',
  14: 'Q4_K_S',
  15: 'Q4_K_M',
  16: 'Q5_K_S',
  17: 'Q5_K_M',
  18: 'Q6_K',
};

export const SUPPORTED_LLAMA_CPP_ARCHITECTURES = new Set<string>([
  'llama',
  'qwen2',
  'qwen2vl',
  'qwen25vl',
  'qwen2moe',
  'qwen3',
  'qwen3moe',
  'gemma',
  'gemma2',
  'gemma3',
  'mistral',
  'mistral3',
  'phi2',
  'phi3',
  'deepseek',
  'deepseek2',
  'smollm',
  'starcoder2',
  'command-r',
  'internlm2',
  'olmo2',
  'granite',
  'lfm2',
]);

class BinaryReader {
  private view: DataView;
  private bytes: Uint8Array;
  private offset = 0;

  constructor(buffer: Uint8Array) {
    this.bytes = buffer;
    this.view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }

  get remaining(): number {
    return this.bytes.byteLength - this.offset;
  }

  private ensure(n: number): void {
    if (this.offset + n > this.bytes.byteLength) {
      throw new Error(`Unexpected end of GGUF header buffer at offset ${this.offset} (needed ${n} bytes)`);
    }
  }

  readUint8(): number {
    this.ensure(1);
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  readInt8(): number {
    this.ensure(1);
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readUint16(): number {
    this.ensure(2);
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  readInt16(): number {
    this.ensure(2);
    const v = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return v;
  }

  readUint32(): number {
    this.ensure(4);
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  readInt32(): number {
    this.ensure(4);
    const v = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return v;
  }

  readFloat32(): number {
    this.ensure(4);
    const v = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return v;
  }

  readFloat64(): number {
    this.ensure(8);
    const v = this.view.getFloat64(this.offset, true);
    this.offset += 8;
    return v;
  }

  readUint64AsNumber(): number {
    this.ensure(8);
    const low = this.view.getUint32(this.offset, true);
    const high = this.view.getUint32(this.offset + 4, true);
    this.offset += 8;
    return high * 4294967296 + low;
  }

  readInt64AsNumber(): number {
    this.ensure(8);
    const low = this.view.getUint32(this.offset, true);
    const high = this.view.getInt32(this.offset + 4, true);
    this.offset += 8;
    return high * 4294967296 + low;
  }

  readString(): string {
    const len = this.readUint64AsNumber();
    if (len > 4 * 1024 * 1024) {
      throw new Error(`GGUF string exceeds 4 MiB safety limit (${len} bytes)`);
    }
    this.ensure(len);
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    return decodeUtf8(slice);
  }

  skipBytes(n: number): void {
    this.ensure(n);
    this.offset += n;
  }
}

function decodeUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function readValue(reader: BinaryReader, valueType: GgufValueType, skipLargeArrays = true): unknown {
  switch (valueType) {
    case GgufValueType.UINT8:
      return reader.readUint8();
    case GgufValueType.INT8:
      return reader.readInt8();
    case GgufValueType.UINT16:
      return reader.readUint16();
    case GgufValueType.INT16:
      return reader.readInt16();
    case GgufValueType.UINT32:
      return reader.readUint32();
    case GgufValueType.INT32:
      return reader.readInt32();
    case GgufValueType.FLOAT32:
      return reader.readFloat32();
    case GgufValueType.BOOL:
      return reader.readUint8() !== 0;
    case GgufValueType.STRING:
      return reader.readString();
    case GgufValueType.UINT64:
      return reader.readUint64AsNumber();
    case GgufValueType.INT64:
      return reader.readInt64AsNumber();
    case GgufValueType.FLOAT64:
      return reader.readFloat64();
    case GgufValueType.ARRAY: {
      const elemType = reader.readUint32() as GgufValueType;
      const count = reader.readUint64AsNumber();
      if (skipLargeArrays && count > 64) {
        const fixedWidth = fixedTypeWidth(elemType);
        if (fixedWidth > 0) {
          reader.skipBytes(fixedWidth * count);
          return { __skippedArrayLength: count };
        }
        for (let i = 0; i < count; i++) {
          readValue(reader, elemType, true);
        }
        return { __skippedArrayLength: count };
      }
      const arr: unknown[] = [];
      for (let i = 0; i < count; i++) {
        arr.push(readValue(reader, elemType, true));
      }
      return arr;
    }
    default:
      throw new Error(`Unsupported GGUF metadata value type: ${valueType}`);
  }
}

function fixedTypeWidth(t: GgufValueType): number {
  switch (t) {
    case GgufValueType.UINT8:
    case GgufValueType.INT8:
    case GgufValueType.BOOL:
      return 1;
    case GgufValueType.UINT16:
    case GgufValueType.INT16:
      return 2;
    case GgufValueType.UINT32:
    case GgufValueType.INT32:
    case GgufValueType.FLOAT32:
      return 4;
    case GgufValueType.UINT64:
    case GgufValueType.INT64:
    case GgufValueType.FLOAT64:
      return 8;
    default:
      return 0;
  }
}

export function inferQuantizationFromFilename(filename: string): QuantizationType {
  const upper = filename.toUpperCase();
  const candidates: QuantizationType[] = [
    'Q4_K_M',
    'Q4_K_S',
    'Q5_K_M',
    'Q5_K_S',
    'Q3_K_L',
    'Q3_K_M',
    'Q3_K_S',
    'Q2_K',
    'Q6_K',
    'Q8_0',
    'Q5_0',
    'Q4_0',
    'F16',
  ];
  for (const q of candidates) {
    if (upper.includes(q)) {
      return q;
    }
  }
  return 'UNKNOWN';
}

/**
 * Parses a binary GGUF v2/v3 header buffer into structured model metadata.
 * Works purely offline without loading model weights into memory.
 */
export function parseGgufHeader(
  headerBytes: Uint8Array,
  fileSizeBytes: number,
  fallbackFilename = 'model.gguf',
): GgufMetadata {
  const reader = new BinaryReader(headerBytes);
  const magic = reader.readUint32();
  if (magic !== GGUF_MAGIC) {
    throw new Error('Invalid GGUF file: missing GGUF magic header');
  }

  const version = reader.readUint32();
  if (version < 2 || version > 3) {
    throw new Error(`Unsupported GGUF version ${version}; expected v2 or v3`);
  }

  const tensorCount = reader.readUint64AsNumber();
  const kvCount = reader.readUint64AsNumber();

  const kv: Record<string, unknown> = {};
  for (let i = 0; i < kvCount; i++) {
    if (reader.remaining < 12) {
      break; // Partial header read (e.g. first 256 KiB); keep parsed metadata so far
    }
    try {
      const key = reader.readString();
      const valueType = reader.readUint32() as GgufValueType;
      kv[key] = readValue(reader, valueType, true);
    } catch {
      break;
    }
  }

  return normalizeGgufKv(kv, {
    version,
    tensorCount,
    fileSizeBytes,
    fallbackFilename,
  });
}

/**
 * Normalizes KV metadata returned either by `parseGgufHeader` or by `llama.rn`'s `loadLlamaModelInfo`.
 */
export function normalizeGgufKv(
  kv: Record<string, unknown>,
  opts: {
    version?: number;
    tensorCount?: number;
    fileSizeBytes: number;
    fallbackFilename: string;
  },
): GgufMetadata {
  const arch = String(kv['general.architecture'] ?? 'llama').toLowerCase();
  const modelName = String(kv['general.name'] ?? opts.fallbackFilename.replace(/\.gguf$/i, ''));
  const toFiniteNumber = (v: unknown): number =>
    typeof v === 'number'
      ? v
      : typeof v === 'string' && v.trim() !== ''
        ? Number(v)
        : NaN;

  const rawFileType = toFiniteNumber(kv['general.file_type']);
  const fileTypeCode = Number.isFinite(rawFileType) ? rawFileType : undefined;

  const quantization: QuantizationType =
    (fileTypeCode !== undefined ? GGUF_FILE_TYPE_MAP[fileTypeCode] : undefined) ??
    inferQuantizationFromFilename(opts.fallbackFilename);

  const num = (key: string, fallback: number): number => {
    const parsed = toFiniteNumber(kv[key]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  const layerCount = num(`${arch}.block_count`, 32);
  const embeddingLength = num(`${arch}.embedding_length`, 4096);
  const attentionHeadCount = num(`${arch}.attention.head_count`, 32);
  const attentionHeadCountKv = num(`${arch}.attention.head_count_kv`, attentionHeadCount);
  const maxContextLength = num(`${arch}.context_length`, 4096);
  const vocabSize =
    typeof kv['tokenizer.ggml.tokens'] === 'object' &&
    kv['tokenizer.ggml.tokens'] !== null &&
    '__skippedArrayLength' in (kv['tokenizer.ggml.tokens'] as Record<string, unknown>)
      ? Number((kv['tokenizer.ggml.tokens'] as Record<string, unknown>).__skippedArrayLength)
      : undefined;

  const chatTemplate =
    typeof kv['tokenizer.chat_template'] === 'string'
      ? kv['tokenizer.chat_template']
      : undefined;

  const isSupportedByRuntime = SUPPORTED_LLAMA_CPP_ARCHITECTURES.has(arch);
  const compatibilityNotes: string[] = [];

  if (!isSupportedByRuntime) {
    compatibilityNotes.push(
      `Architecture "${arch}" is not in the verified llama.rn@0.13.1 compatibility list.`,
    );
  }
  if (!chatTemplate) {
    compatibilityNotes.push(
      'Model does not embed tokenizer.chat_template; LocalMind AI will apply a fallback template.',
    );
  }
  if (quantization === 'UNKNOWN') {
    compatibilityNotes.push(
      'Quantization type could not be inferred from general.file_type or filename.',
    );
  }

  return {
    version: opts.version ?? 3,
    tensorCount: opts.tensorCount ?? 0,
    architecture: arch,
    modelName,
    fileSizeBytes: opts.fileSizeBytes,
    quantization,
    fileTypeCode,
    layerCount,
    embeddingLength,
    attentionHeadCount,
    attentionHeadCountKv,
    maxContextLength,
    vocabSize,
    chatTemplate,
    isSupportedByRuntime,
    compatibilityNotes,
  };
}
