import {
  inferQuantizationFromFilename,
  normalizeGgufKv,
  parseGgufHeader,
} from '../src/inference/GgufParser';

/**
 * Helper to construct a valid binary GGUF v3 header buffer for testing.
 */
function buildTestGgufBuffer(entries: Array<{
  key: string;
  type: 'string' | 'uint32';
  value: string | number;
}>): Uint8Array {
  const chunks: number[] = [];
  const pushU32 = (v: number) => {
    chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  };
  const pushU64 = (v: number) => {
    pushU32(v >>> 0);
    pushU32(Math.floor(v / 4294967296) >>> 0);
  };
  const pushString = (s: string) => {
    const encoded = Buffer.from(s, 'utf8');
    pushU64(encoded.length);
    for (const b of encoded) chunks.push(b);
  };

  // Magic 'GGUF'
  chunks.push(0x47, 0x47, 0x55, 0x46);
  // Version 3
  pushU32(3);
  // Tensor count = 291
  pushU64(291);
  // KV count
  pushU64(entries.length);

  for (const e of entries) {
    pushString(e.key);
    if (e.type === 'string') {
      pushU32(8); // GGUF_TYPE_STRING
      pushString(String(e.value));
    } else {
      pushU32(4); // GGUF_TYPE_UINT32
      pushU32(Number(e.value));
    }
  }

  return new Uint8Array(chunks);
}

describe('GgufParser', () => {
  test('parses valid binary GGUF v3 header with Qwen2 metadata', () => {
    const buf = buildTestGgufBuffer([
      { key: 'general.architecture', type: 'string', value: 'qwen2' },
      { key: 'general.name', type: 'string', value: 'Qwen2.5-7B-Instruct' },
      { key: 'general.file_type', type: 'uint32', value: 15 }, // Q4_K_M
      { key: 'qwen2.block_count', type: 'uint32', value: 28 },
      { key: 'qwen2.embedding_length', type: 'uint32', value: 3584 },
      { key: 'qwen2.attention.head_count', type: 'uint32', value: 28 },
      { key: 'qwen2.attention.head_count_kv', type: 'uint32', value: 4 },
      { key: 'qwen2.context_length', type: 'uint32', value: 32768 },
      { key: 'tokenizer.chat_template', type: 'string', value: '{% for m in messages %}{{ m.content }}{% endfor %}' },
    ]);

    const meta = parseGgufHeader(buf, 4_683_000_000, 'qwen2.5-7b-instruct-q4_k_m.gguf');
    expect(meta.version).toBe(3);
    expect(meta.tensorCount).toBe(291);
    expect(meta.architecture).toBe('qwen2');
    expect(meta.modelName).toBe('Qwen2.5-7B-Instruct');
    expect(meta.quantization).toBe('Q4_K_M');
    expect(meta.layerCount).toBe(28);
    expect(meta.embeddingLength).toBe(3584);
    expect(meta.attentionHeadCount).toBe(28);
    expect(meta.attentionHeadCountKv).toBe(4);
    expect(meta.maxContextLength).toBe(32768);
    expect(meta.isSupportedByRuntime).toBe(true);
    expect(meta.chatTemplate).toContain('messages');
  });

  test('rejects invalid magic bytes', () => {
    const bad = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(() => parseGgufHeader(bad, 1024)).toThrow(/Invalid GGUF file/);
  });

  test('flags unsupported architectures honestly', () => {
    const meta = normalizeGgufKv(
      { 'general.architecture': 'experimental_mamba_99', 'general.file_type': 15 },
      { fileSizeBytes: 2_000_000_000, fallbackFilename: 'mamba.gguf' },
    );
    expect(meta.isSupportedByRuntime).toBe(false);
    expect(meta.compatibilityNotes.some((n) => n.includes('not in the verified'))).toBe(true);
  });

  test('infers quantization from filename when file_type is absent', () => {
    expect(inferQuantizationFromFilename('Llama-3.1-8B-Instruct-Q5_K_M.gguf')).toBe('Q5_K_M');
    expect(inferQuantizationFromFilename('SmolLM2-1.7B-Q8_0.gguf')).toBe('Q8_0');
    expect(inferQuantizationFromFilename('mystery-model.gguf')).toBe('UNKNOWN');
  });
});
