import {
  DeviceProfile,
  GgufMetadata,
  InferenceBackendId,
  KvCacheType,
  TheoreticalMemoryEstimate,
} from '../types';

const MIB = 1024 * 1024;
const GIB = 1024 * 1024 * 1024;

/**
 * Exact GGML bytes-per-element for KV cache quantization types.
 * Block-quantized formats store 32 weights per block:
 * - q8_0: 2B fp16 scale + 32B weights = 34/32 = 1.0625 B/elem
 * - q5_1: 4B scale+min + 4B high bits + 16B low bits = 24/32 = 0.75 B/elem
 * - q5_0: 2B scale + 4B high bits + 16B low bits = 22/32 = 0.6875 B/elem
 * - q4_1: 4B scale+min + 16B nibbles = 20/32 = 0.625 B/elem
 * - q4_0 / iq4_nl: 2B scale + 16B nibbles = 18/32 = 0.5625 B/elem
 */
export function kvCacheBytesPerElement(cacheType: KvCacheType): number {
  switch (cacheType) {
    case 'f32':
      return 4.0;
    case 'f16':
      return 2.0;
    case 'q8_0':
      return 34 / 32;
    case 'q5_1':
      return 24 / 32;
    case 'q5_0':
      return 22 / 32;
    case 'q4_1':
      return 20 / 32;
    case 'q4_0':
    case 'iq4_nl':
      return 18 / 32;
    default:
      return 2.0;
  }
}

/**
 * Exact MHA & GQA KV cache memory calculation in bytes:
 * - For MHA: attentionHeadCountKv === attentionHeadCount
 * - For GQA / MQA: attentionHeadCountKv < attentionHeadCount (e.g., 2, 4, or 8 KV heads)
 * KV_bytes = n_layers * n_ctx * n_kv_heads * head_dim * (bpe(K) + bpe(V))
 */
export function estimateKvCacheBytes(
  metadata: GgufMetadata,
  contextLength: number,
  cacheTypeK: KvCacheType,
  cacheTypeV: KvCacheType,
): number {
  const effectiveKvHeads = Math.min(
    Math.max(1, metadata.attentionHeadCountKv),
    Math.max(1, metadata.attentionHeadCount),
  );
  const headDim = Math.max(
    16,
    Math.floor(metadata.embeddingLength / Math.max(1, metadata.attentionHeadCount)),
  );
  const bytesPerTokenPerLayer =
    effectiveKvHeads *
    headDim *
    (kvCacheBytesPerElement(cacheTypeK) + kvCacheBytesPerElement(cacheTypeV));
  return Math.ceil(metadata.layerCount * contextLength * bytesPerTokenPerLayer);
}

/**
 * Computes a complete theoretical memory budget for loading a GGUF model
 * on a profiled device, including platform safety margins (iOS Jetsam / Android LMK).
 * Strictly tagged `metricSource: 'theoretical'` and never mixed with measured RSS.
 */
export function estimateTheoreticalMemory(params: {
  device: DeviceProfile;
  metadata: GgufMetadata;
  contextLength: number;
  batchSize: number;
  gpuLayers: number;
  backend: InferenceBackendId;
  kvCacheTypeK: KvCacheType;
  kvCacheTypeV: KvCacheType;
  useMmap: boolean;
}): TheoreticalMemoryEstimate {
  const {
    device,
    metadata,
    contextLength,
    batchSize,
    gpuLayers,
    backend,
    kvCacheTypeK,
    kvCacheTypeV,
    useMmap,
  } = params;

  // OS reserve + platform safety margin (Jetsam burst on iOS, LMK burst on Android)
  const osFraction = device.platform === 'ios' ? 0.25 : 0.22;
  const platformSafetyMarginBytes = device.platform === 'ios' ? 384 * MIB : 320 * MIB;
  const osReserveBytes =
    Math.max(Math.floor(1.25 * GIB), Math.floor(device.totalRamBytes * osFraction)) +
    platformSafetyMarginBytes;

  // App UI, React Native Hermes JS heap, SQLite, navigation reserve
  const appReserveBytes = 320 * MIB;

  // Weights resident footprint
  const weightsBytes = useMmap
    ? Math.ceil(metadata.fileSizeBytes * 1.03)
    : Math.ceil(metadata.fileSizeBytes * 1.12);

  const kvCacheBytes = estimateKvCacheBytes(
    metadata,
    contextLength,
    kvCacheTypeK,
    kvCacheTypeV,
  );

  // Compute graph & activation scratch buffers scale with batch size, hidden dim, and context
  const computeBuffersBytes = Math.max(
    96 * MIB,
    Math.ceil(batchSize * metadata.embeddingLength * 4 * 12) +
      Math.ceil(contextLength * metadata.attentionHeadCount * 4 * 2),
  );

  // GPU command buffers & Metal/OpenCL driver allocations when offloading layers
  const usesGpu =
    gpuLayers > 0 &&
    (backend === 'metal' || backend === 'opencl' || backend === 'hexagon_experimental');
  const offloadRatio = Math.min(1, gpuLayers / Math.max(1, metadata.layerCount));
  const gpuOverheadBytes = usesGpu ? Math.ceil((180 + 240 * offloadRatio) * MIB) : 0;

  const totalModelFootprintBytes =
    weightsBytes + kvCacheBytes + computeBuffersBytes + gpuOverheadBytes;

  const totalSystemCommittedBytes =
    totalModelFootprintBytes + osReserveBytes + appReserveBytes;

  const effectiveCeiling = Math.min(
    device.runtimeMemoryLimitBytes,
    device.totalRamBytes - osReserveBytes - appReserveBytes,
  );

  const remainingHeadroomBytes = effectiveCeiling - totalModelFootprintBytes;

  return {
    metricSource: 'theoretical',
    weightsBytes,
    kvCacheBytes,
    computeBuffersBytes,
    gpuOverheadBytes,
    osReserveBytes,
    appReserveBytes,
    totalModelFootprintBytes,
    totalSystemCommittedBytes,
    remainingHeadroomBytes,
    fitsWithinRuntimeCeiling: remainingHeadroomBytes >= 0,
  };
}
