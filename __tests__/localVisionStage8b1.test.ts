import type { LlamaContext, ContextParams } from 'llama.rn';
import { LlamaRnEngine, LlamaRnModuleBinding } from '../src/inference/LlamaRnEngine';
import { getModelCapabilitySummary } from '../src/models/ModelCapabilities';
import {
  DocumentPickerAdapter,
  pickImageAttachment,
} from '../src/models/NativeModelTransfer';
import {
  MAX_IMAGE_FILE_BYTES,
  MAX_IMAGES_PER_MESSAGE,
  canFitVisionOverhead,
  checkProjectorCompatibility,
  estimateVisionOverheadBytes,
  filterProjectorFiles,
  isProjectorFilename,
  validateImageAttachment,
} from '../src/models/VisionSupport';
import { LocalDatabase, InMemoryKeyValuePersistence } from '../src/storage/LocalDatabase';
import {
  CURRENT_SCHEMA_VERSION,
  LOCALMIND_MIGRATIONS,
  OpSqlitePersistence,
  SqliteDriver,
} from '../src/storage/OpSqlitePersistence';
import {
  DeviceProfile,
  ImageAttachment,
  InferenceConfig,
  InferenceError,
  InstalledModel,
  InstalledProjector,
} from '../src/types';

function makeDeviceProfile(overrides: Partial<DeviceProfile> = {}): DeviceProfile {
  return {
    profileId: 'ipad-air-5-m1',
    collectedAt: '2027-01-01T00:00:00Z',
    platform: 'ios',
    osVersion: '18.0',
    manufacturer: 'Apple',
    deviceModel: 'iPad Air (5th generation)',
    deviceId: 'iPad13,16',
    chipset: 'Apple M1',
    cpuArchitecture: 'arm64',
    cpuCoreCount: 8,
    cpuCapabilities: ['NEON'],
    gpuName: 'Apple M1 GPU',
    totalRamBytes: 8 * 1024 ** 3,
    availableRamBytes: 5.5 * 1024 ** 3,
    runtimeMemoryLimitBytes: 5 * 1024 ** 3,
    availableStorageBytes: 64 * 1024 ** 3,
    isTablet: true,
    memoryPressure: 'NORMAL',
    backends: [
      {
        id: 'metal',
        displayName: 'Apple Metal',
        available: true,
        verifiedByRuntime: true,
        verificationStatus: 'runtime_verified',
        experimental: false,
      },
      {
        id: 'cpu_arm64_neon',
        displayName: 'ARM64 NEON CPU',
        available: true,
        verifiedByRuntime: true,
        verificationStatus: 'runtime_verified',
        experimental: false,
      },
    ],
    recommendedBackend: 'metal',
    ...overrides,
  };
}

function makeModel(overrides: Partial<InstalledModel> = {}): InstalledModel {
  return {
    id: 'qwen2-vl-2b-q4',
    name: 'Qwen2-VL-2B-Instruct',
    family: 'qwen2vl',
    filePath: '/docs/models/Qwen2-VL-2B-Instruct-Q4_K_M.gguf',
    fileSizeBytes: 1_100_000_000,
    quantization: 'Q4_K_M',
    source: 'huggingface',
    hfRepoId: 'bartowski/Qwen2-VL-2B-Instruct-GGUF',
    hfFilename: 'Qwen2-VL-2B-Instruct-Q4_K_M.gguf',
    importedAt: '2027-01-01T00:00:00Z',
    metadata: {
      version: 3,
      tensorCount: 338,
      architecture: 'qwen2vl',
      modelName: 'Qwen2-VL-2B-Instruct',
      fileSizeBytes: 1_100_000_000,
      quantization: 'Q4_K_M',
      layerCount: 28,
      embeddingLength: 1536,
      attentionHeadCount: 12,
      attentionHeadCountKv: 2,
      maxContextLength: 32768,
      isSupportedByRuntime: true,
      compatibilityNotes: [],
    },
    ...overrides,
  };
}

function makeProjector(overrides: Partial<InstalledProjector> = {}): InstalledProjector {
  return {
    id: 'mmproj-qwen2-vl-2b',
    name: 'mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
    filePath: '/docs/models/mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
    fileSizeBytes: 420 * 1024 * 1024,
    quantization: 'F16',
    source: 'huggingface',
    hfRepoId: 'bartowski/Qwen2-VL-2B-Instruct-GGUF',
    hfFilename: 'mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
    importedAt: '2027-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeConfig(overrides: Partial<InferenceConfig> = {}): InferenceConfig {
  return {
    modelPath: '/docs/models/Qwen2-VL-2B-Instruct-Q4_K_M.gguf',
    backend: 'metal',
    contextLength: 4096,
    batchSize: 512,
    microBatchSize: 256,
    threads: 4,
    gpuLayers: 99,
    kvCacheTypeK: 'f16',
    kvCacheTypeV: 'f16',
    flashAttention: 'on',
    useMmap: true,
    useMlock: false,
    ctxShift: true,
    maxTokens: 256,
    temperature: 0.7,
    topK: 40,
    topP: 0.9,
    minP: 0.05,
    repeatPenalty: 1.1,
    ...overrides,
  };
}

interface MockContextBundle {
  ctx: LlamaContext;
  binding: LlamaRnModuleBinding;
  calls: {
    initLlama: ContextParams[];
    initMultimodal: Array<Record<string, unknown>>;
    releaseMultimodal: number;
    release: number;
    completion: Array<Record<string, unknown>>;
    stopCompletion: number;
  };
}

function createMockLlamaRn(options: {
  initMultimodalResult?: boolean;
  initMultimodalError?: Error;
  visionSupport?: { vision: boolean; audio: boolean };
  completionError?: Error;
  completionText?: string;
  interrupted?: boolean;
} = {}): MockContextBundle {
  const calls = {
    initLlama: [] as ContextParams[],
    initMultimodal: [] as Array<Record<string, unknown>>,
    releaseMultimodal: 0,
    release: 0,
    completion: [] as Array<Record<string, unknown>>,
    stopCompletion: 0,
  };

  let mmEnabled = false;

  const ctx = {
    gpu: true,
    devices: ['MTL0'],
    reasonNoGPU: '',
    initMultimodal: async (params: Record<string, unknown>) => {
      calls.initMultimodal.push(params);
      if (options.initMultimodalError) {
        throw options.initMultimodalError;
      }
      const ok = options.initMultimodalResult ?? true;
      mmEnabled = ok;
      return ok;
    },
    isMultimodalEnabled: async () => mmEnabled,
    getMultimodalSupport: async () =>
      options.visionSupport ?? { vision: mmEnabled, audio: false },
    releaseMultimodal: async () => {
      calls.releaseMultimodal += 1;
      mmEnabled = false;
    },
    completion: async (
      params: Record<string, unknown>,
      onToken?: (data: {
        token: string;
        content?: string;
        accumulated_text?: string;
        reasoning_content?: string;
      }) => void,
    ) => {
      calls.completion.push(params);
      if (options.completionError) {
        throw options.completionError;
      }
      const text = options.completionText ?? 'I see a red circle on a blue background.';
      if (onToken) {
        onToken({ token: 'I see ', content: 'I see ', accumulated_text: 'I see ' });
        onToken({
          token: 'a red circle.',
          content: text,
          accumulated_text: text,
        });
      }
      return {
        text,
        content: text,
        interrupted: Boolean(options.interrupted),
        context_full: false,
        timings: {
          prompt_n: 64,
          prompt_ms: 120,
          prompt_per_second: 533.3,
          predicted_n: 12,
          predicted_ms: 400,
          predicted_per_second: 30,
          cache_n: 0,
        },
      };
    },
    stopCompletion: async () => {
      calls.stopCompletion += 1;
    },
    clearCache: async () => {},
    release: async () => {
      calls.release += 1;
    },
    bench: async () => ({
      speedPp: 100,
      speedTg: 20,
      tPp: 10,
      tTg: 50,
      nGpuLayers: 99,
      nThreads: 4,
    }),
  } as unknown as LlamaContext;

  const binding: LlamaRnModuleBinding = {
    initLlama: async (params) => {
      calls.initLlama.push(params);
      return ctx;
    },
    loadLlamaModelInfo: async () => ({}),
    getBackendDevicesInfo: async () => [],
    releaseAllLlama: async () => {},
  };

  return { ctx, binding, calls };
}

describe('Stage 8B-1 — Image Attachments & Local Vision', () => {
  test('1. image attachment creation, cancellation, supported formats, and single-image limit', async () => {
    expect(MAX_IMAGES_PER_MESSAGE).toBe(1);

    // Picker cancellation returns null cleanly
    const cancellingPicker: DocumentPickerAdapter = {
      pickGgufFile: async () => null,
      pickImageFile: async () => null,
    };
    await expect(pickImageAttachment(cancellingPicker)).resolves.toBeNull();

    // Valid image returns durable local path metadata without base64
    const validPicker: DocumentPickerAdapter = {
      pickGgufFile: async () => null,
      pickImageFile: async () => ({
        localPath: '/docs/attachments/photo_1.jpg',
        fileName: 'photo_1.jpg',
        sizeBytes: 245_760,
      }),
    };
    const attachment = await pickImageAttachment(validPicker);
    expect(attachment).not.toBeNull();
    expect(attachment?.localPath).toBe('/docs/attachments/photo_1.jpg');
    expect(attachment?.mimeType).toBe('image/jpeg');
    expect(attachment?.sizeBytes).toBe(245_760);
    expect((attachment as unknown as Record<string, unknown>).base64).toBeUndefined();

    // Unsupported format rejected
    const badFormat = validateImageAttachment({
      name: 'notes.pdf',
      sizeBytes: 10_000,
    });
    expect(badFormat.valid).toBe(false);
    expect(badFormat.error).toMatch(/Unsupported image format/i);

    // Missing file rejected
    const missing = validateImageAttachment({
      name: 'ghost.png',
      sizeBytes: 12_345,
      exists: false,
    });
    expect(missing.valid).toBe(false);
    expect(missing.error).toMatch(/could not be found/i);
  });

  test('2. schema v3 migration & metadata-only attachment persistence (no base64)', async () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(3);
    const v3 = LOCALMIND_MIGRATIONS.find((m) => m.version === 3);
    expect(v3).toBeDefined();
    expect(v3?.statements.join(' ')).toContain('attachments_json');
    expect(v3?.statements.join(' ')).toContain('mmproj_json');

    const executed: string[] = [];
    const driver: SqliteDriver = {
      execute: async (query) => {
        executed.push(query.trim());
        if (query.includes('SELECT MAX(version)')) {
          return { rows: [{ current_version: 2 }] };
        }
        return { rows: [] };
      },
    };
    const persistence = new OpSqlitePersistence({ driver });
    const ver = await persistence.ensureMigrated();
    expect(ver).toBe(3);
    expect(executed.some((s) => s.includes('ADD COLUMN attachments_json'))).toBe(true);
    expect(executed.some((s) => s.includes('ADD COLUMN mmproj_json'))).toBe(true);

    // Persist message with durable local path metadata only
    const mem = new InMemoryKeyValuePersistence();
    const db = new LocalDatabase(mem);
    await db.init();
    await db.saveConversation({
      id: 'c-vision-1',
      title: 'Vision Test',
      systemPrompt: '',
      createdAt: '2027-01-01T00:00:00Z',
      updatedAt: '2027-01-01T00:00:00Z',
    });
    const att: ImageAttachment = {
      id: 'att-1',
      kind: 'image',
      name: 'diagram.png',
      localPath: '/docs/attachments/diagram.png',
      mimeType: 'image/png',
      sizeBytes: 512_000,
      createdAt: '2027-01-01T00:00:00Z',
    };
    await db.saveMessage({
      id: 'm-vision-1',
      conversationId: 'c-vision-1',
      role: 'user',
      content: 'Describe this diagram',
      attachments: [att],
      createdAt: '2027-01-01T00:00:01Z',
    });

    const reloaded = db.listMessages('c-vision-1');
    expect(reloaded[0].attachments).toHaveLength(1);
    expect(reloaded[0].attachments?.[0].localPath).toBe('/docs/attachments/diagram.png');
    expect(reloaded[0].attachments?.[0].name).toBe('diagram.png');
  });

  test('3. model and mmproj projector pairing & mismatch rejection', () => {
    const model = makeModel();
    const matchingProj = makeProjector();
    expect(isProjectorFilename('mmproj-Qwen2-VL-2B-Instruct-f16.gguf')).toBe(true);
    expect(isProjectorFilename('Qwen2-VL-2B-Instruct-Q4_K_M.gguf')).toBe(false);

    const filtered = filterProjectorFiles([
      {
        repoId: 'bartowski/Qwen2-VL-2B-Instruct-GGUF',
        filename: 'Qwen2-VL-2B-Instruct-Q4_K_M.gguf',
        sizeBytes: 1_100_000_000,
        quantization: 'Q4_K_M',
        downloadUrl: 'https://example.invalid/model.gguf',
      },
      {
        repoId: 'bartowski/Qwen2-VL-2B-Instruct-GGUF',
        filename: 'mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
        sizeBytes: 420_000_000,
        quantization: 'F16',
        downloadUrl: 'https://example.invalid/mmproj.gguf',
      },
    ]);
    expect(filtered).toHaveLength(1);

    // Exact HF repo match passes
    expect(checkProjectorCompatibility(model, matchingProj).compatible).toBe(true);

    // Different HF repo fails conservatively
    const wrongRepoProj = makeProjector({
      hfRepoId: 'someone/LLaVA-1.6-7B-GGUF',
      hfFilename: 'mmproj-llava-1.6-f16.gguf',
      name: 'mmproj-llava-1.6-f16.gguf',
    });
    expect(checkProjectorCompatibility(model, wrongRepoProj).compatible).toBe(false);

    // Non-mmproj file fails
    const notProj = makeProjector({
      name: 'weights.gguf',
      filePath: '/docs/models/weights.gguf',
      hfFilename: 'weights.gguf',
    });
    expect(checkProjectorCompatibility(model, notProj).compatible).toBe(false);

    // Local import family-token match passes when repo IDs are absent
    const localModel = makeModel({ hfRepoId: undefined });
    const localProj = makeProjector({ hfRepoId: undefined });
    expect(checkProjectorCompatibility(localModel, localProj).compatible).toBe(true);
  });

  test('4. honest vision capability detection (Text vs Text + Vision strictly after init)', () => {
    const device = makeDeviceProfile();
    const baseModel = makeModel();

    const noProj = getModelCapabilitySummary(baseModel, device);
    expect(noProj.capabilities).toEqual(['Text']);
    expect(noProj.visionStatus).toBe('none');

    const withProjNotInit = getModelCapabilitySummary(
      { ...baseModel, mmproj: makeProjector() },
      device,
      { visionInitialized: false },
    );
    expect(withProjNotInit.capabilities).toEqual(['Text']);
    expect(withProjNotInit.visionStatus).toBe('projector_ready');
    expect(withProjNotInit.estimatedVisionOverheadBytes).toBeGreaterThan(0);

    const withProjActive = getModelCapabilitySummary(
      { ...baseModel, mmproj: makeProjector() },
      device,
      { visionInitialized: true },
    );
    expect(withProjActive.capabilities).toEqual(['Text', 'Vision']);
    expect(withProjActive.visionStatus).toBe('vision_active');
  });

  test('5. multimodal init, support check, release lifecycle & unload cleanup', async () => {
    const mock = createMockLlamaRn();
    const engine = new LlamaRnEngine(mock.binding);

    await engine.loadModel(makeConfig());
    expect(engine.getLoadedState()?.multimodalEnabled).toBe(false);
    expect(engine.getLoadedState()?.visionSupported).toBe(false);

    const status = await engine.initMultimodal({
      mmprojPath: '/docs/models/mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
    });
    expect(status).toEqual({ enabled: true, vision: true, audio: false });
    expect(mock.calls.initMultimodal).toHaveLength(1);
    expect(await engine.isMultimodalEnabled()).toBe(true);
    expect(await engine.getMultimodalSupport()).toEqual({ vision: true, audio: false });

    await engine.unloadModel();
    expect(mock.calls.releaseMultimodal).toBe(1);
    expect(mock.calls.release).toBe(1);
    expect(engine.getLoadedState()).toBeNull();
  });

  test('6. text-only inference regression omits media_paths', async () => {
    const mock = createMockLlamaRn({ completionText: 'Hello from text mode.' });
    const engine = new LlamaRnEngine(mock.binding);

    await engine.loadModel(makeConfig());
    const res = await engine.complete({
      messages: [{ role: 'user', content: 'Say hello' }],
    });

    expect(res.content).toBe('Hello from text mode.');
    expect(mock.calls.completion).toHaveLength(1);
    expect(mock.calls.completion[0].media_paths).toBeUndefined();
  });

  test('7. streaming & cancellation with image prompts forwards media_paths', async () => {
    const mock = createMockLlamaRn({
      completionText: 'I see a red circle on a blue background.',
      interrupted: true,
    });
    const engine = new LlamaRnEngine(mock.binding);

    await engine.loadModel(makeConfig());
    await engine.initMultimodal({
      mmprojPath: '/docs/models/mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
    });

    const streamed: string[] = [];
    const res = await engine.complete({
      messages: [{ role: 'user', content: 'What is in this image?' }],
      mediaPaths: ['/docs/attachments/shape.png'],
      onToken: (ev) => streamed.push(ev.accumulatedText),
    });

    expect(mock.calls.completion[0].media_paths).toEqual(['/docs/attachments/shape.png']);
    expect(streamed.length).toBeGreaterThanOrEqual(2);
    expect(res.stoppedByUser).toBe(true);
    expect(res.content).toContain('red circle');
  });

  test('8. unsupported projector, missing projector, and failed multimodal init errors', async () => {
    // Sending mediaPaths before initMultimodal throws MISSING_PROJECTOR
    const mockNoInit = createMockLlamaRn();
    const engine1 = new LlamaRnEngine(mockNoInit.binding);
    await engine1.loadModel(makeConfig());
    await expect(
      engine1.complete({
        messages: [{ role: 'user', content: 'Describe this' }],
        mediaPaths: ['/docs/attachments/photo.jpg'],
      }),
    ).rejects.toMatchObject({ code: 'MISSING_PROJECTOR' });

    // Audio-only projector (vision: false) throws MULTIMODAL_NOT_SUPPORTED and cleans up
    const mockAudioOnly = createMockLlamaRn({
      initMultimodalResult: true,
      visionSupport: { vision: false, audio: true },
    });
    const engine2 = new LlamaRnEngine(mockAudioOnly.binding);
    await engine2.loadModel(makeConfig());
    await expect(
      engine2.initMultimodal({ mmprojPath: '/docs/models/mmproj-audio.gguf' }),
    ).rejects.toMatchObject({ code: 'MULTIMODAL_NOT_SUPPORTED' });
    expect(mockAudioOnly.calls.releaseMultimodal).toBeGreaterThanOrEqual(1);

    // initMultimodal returning false throws MULTIMODAL_INIT_FAILED
    const mockFalse = createMockLlamaRn({ initMultimodalResult: false });
    const engine3 = new LlamaRnEngine(mockFalse.binding);
    await engine3.loadModel(makeConfig());
    await expect(
      engine3.initMultimodal({ mmprojPath: '/docs/models/mmproj-bad.gguf' }),
    ).rejects.toBeInstanceOf(InferenceError);
  });

  test('9. memory-safety limits reject oversized images and projector footprints exceeding RAM', () => {
    // Oversized image > 15 MiB rejected
    const oversized = validateImageAttachment({
      name: 'huge.png',
      sizeBytes: MAX_IMAGE_FILE_BYTES + 1,
    });
    expect(oversized.valid).toBe(false);
    expect(oversized.error).toMatch(/15 MB/i);

    // Exact 15 MiB passes
    const atLimit = validateImageAttachment({
      name: 'limit.png',
      sizeBytes: MAX_IMAGE_FILE_BYTES,
    });
    expect(atLimit.valid).toBe(true);

    // Overhead calculation adds alignment padding + 160 MiB buffer
    const projSize = 500 * 1024 * 1024;
    const overhead = estimateVisionOverheadBytes(projSize);
    expect(overhead).toBeGreaterThan(projSize);

    // Device with tight RAM limit rejects large projector
    const ipad = makeDeviceProfile({ runtimeMemoryLimitBytes: 4 * 1024 ** 3 });
    const fitFail = canFitVisionOverhead(3.6 * 1024 ** 3, 600 * 1024 * 1024, ipad);
    expect(fitFail.fits).toBe(false);
    expect(fitFail.message).toMatch(/exceeds device safe limit/i);

    // Healthy footprint fits
    const fitOk = canFitVisionOverhead(1.8 * 1024 ** 3, 420 * 1024 * 1024, ipad);
    expect(fitOk.fits).toBe(true);
  });
});
