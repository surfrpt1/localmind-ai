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
 * Bytes per element for llama.cpp KV cache quantization types.
 */
export function kvCacheBytesPerElement(cacheType: KvCacheType): number {
  switch (cacheType) {
    case 'f32':
      return 4.0;
    case 'f16':
      return 2.0;
    case 'q8_0':
      return 1.0625; // 34 bytes per 32 weights
    case 'q5_0':
    case 'q5_1':
      return 0.6875;
    case 'q4_0':
    case 'q4_1':
    case 'iq4_nl':
      return 0.5625; // 18 bytes per 32 weights
    default:
      return 2.0;
  }
}

/**
 * Exact GQA-aware KV cache memory calculation in bytes:
 * KV_bytes = n_layers * n_ctx * n_kv_heads * head_dim * (bytes(K) + bytes(V))
 */
export function estimateKvCacheBytes(
  metadata: GgufMetadata,
  contextLength: number,
  cacheTypeK: KvCacheType,
  cacheTypeV: KvCacheType,
): number {
  const headDim = Math.max(
    16,
    Math.floor(metadata.embeddingLength / Math.max(1, metadata.attentionHeadCount)),
  );
  const bytesPerTokenPerLayer =
    metadata.attentionHeadCountKv *
    headDim *
    (kvCacheBytesPerElement(cacheTypeK) + kvCacheBytesPerElement(cacheTypeV));
  return Math.ceil(metadata.layerCount * contextLength * bytesPerTokenPerLayer);
}

/**
 * Computes a complete theoretical memory budget for loading a GGUF model
 * on a profiled device. Strictly tagged `metricSource: 'theoretical'` so
 * it is never confused with measured runtime RSS.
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

  // OS reserve: minimum 1.25 GiB or 22% of total RAM (higher on iOS/iPadOS)
  const osFraction = device.platform === 'ios' ? 0.25 : 0.22;
  const osReserveBytes = Math.max(Math.floor(1.25 * GIB), Math.floor(device.totalRamBytes * osFraction));

  // App UI, React Native Hermes JS heap, SQLite, navigation reserve
  const appReserveBytes = 320 * MIB;

  // Weights resident footprint: mmap avoids duplicate file-read staging buffers,
  // while non-mmap allocates full resident weight buffers (+~8% overhead).
  const weightsBytes = useMmap
    ? Math.ceil(metadata.fileSizeBytes * 1.03)
    : Math.ceil(metadata.fileSizeBytes * 1.10);

  const kvCacheBytes = estimateKvCacheBytes(
    metadata,
    contextLength,
    kvCacheTypeK,
    kvCacheTypeV,
  );

  // Compute graph & activation buffers scale with batch size and hidden dimension
  const computeBuffersBytes = Math.max(
    96 * MIB,
    Math.ceil(batchSize * metadata.embeddingLength * 4 * 12),
  );

  // GPU command buffers & Metal/OpenCL driver allocations when offloading layers
  const usesGpu =
    gpuLayers > 0 && (backend === 'metal' || backend === 'opencl' || backend === 'hexagon_experimental');
  const offloadRatio = Math.min(1, gpuLayers / Math.max(1, metadata.layerCount));
  const gpuOverheadBytes = usesGpu
    ? Math.ceil((160 + 220 * offloadRatio) * MIB)
    : 0;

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
