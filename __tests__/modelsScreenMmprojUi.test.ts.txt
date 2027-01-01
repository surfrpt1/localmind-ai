import fs from 'fs';
import path from 'path';
import { getModelCapabilitySummary } from '../src/models/ModelCapabilities';
import { SUPPORTED_LLAMA_CPP_ARCHITECTURES } from '../src/inference/GgufParser';
import { DocumentPickerAdapter, extractPickedFilename } from '../src/models/NativeModelTransfer';
import { checkProjectorCompatibility } from '../src/models/VisionSupport';
import { useAppStore } from '../src/state/useAppStore';
import { InMemoryKeyValuePersistence, LocalDatabase } from '../src/storage/LocalDatabase';
import { DeviceProfile, InstalledModel } from '../src/types';

function makeDevice(): DeviceProfile {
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
    ],
    recommendedBackend: 'metal',
  };
}

function makeModel(overrides: Partial<InstalledModel> = {}): InstalledModel {
  return {
    id: 'qwen25-vl-3b',
    name: 'Qwen2.5-VL-3B-Instruct',
    family: 'qwen2vl',
    filePath: '/docs/models/Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
    fileSizeBytes: 1_900_000_000,
    quantization: 'Q4_K_M',
    source: 'local_import',
    hfFilename: 'Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
    importedAt: '2027-01-01T00:00:00Z',
    metadata: {
      version: 3,
      tensorCount: 398,
      architecture: 'qwen2vl',
      modelName: 'Qwen2.5-VL-3B-Instruct',
      fileSizeBytes: 1_900_000_000,
      quantization: 'Q4_K_M',
      layerCount: 36,
      embeddingLength: 2048,
      attentionHeadCount: 16,
      attentionHeadCountKv: 2,
      maxContextLength: 32768,
      isSupportedByRuntime: true,
      compatibilityNotes: [],
    },
    ...overrides,
  };
}

describe('Model Library — .mmproj UI & Store Lifecycle', () => {
  test('1. ModelsScreen wires existing store actions, honest statuses, and inference disabled guards', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'screens', 'ModelsScreen.tsx'),
      'utf8',
    );
    expect(src).toContain('useAppStore((s) => s.importMmprojForModel)');
    expect(src).toContain('useAppStore((s) => s.removeMmprojFromModel)');
    expect(src).toContain('Attach mmproj');
    expect(src).toContain('Replace mmproj');
    expect(src).toContain('Remove mmproj');
    expect(src).toContain('No projector attached');
    expect(src).toContain('Projector attached — Vision not initialized');
    expect(src).toContain('Vision ready');
    expect(src).toContain('visionInitialized: isVisionReady');
    expect(src).toContain('isGenerating || loadingProgress !== null || busyProjectorModelId !== null');
    expect(src).toContain('Attaching…');
    expect(src).toContain('Removing…');
    expect(src).toContain('formatBytes(model.mmproj.fileSizeBytes)');
  });

  test('2. importMmprojForModel attaches compatible projector, updates UI state, and persists across restart', async () => {
    const mem = new InMemoryKeyValuePersistence();
    const db = new LocalDatabase(mem);
    await db.init();
    const model = makeModel();
    await db.saveModels([model]);

    const picker: DocumentPickerAdapter = {
      pickGgufFile: async () => null,
      pickMmprojFile: async () => ({
        localPath: '/docs/models/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
        fileName: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
        sizeBytes: 845_000_000,
      }),
    };

    useAppStore.setState({
      db,
      installedModels: [model],
      loadedModel: null,
      loadedModelMeta: null,
      deviceProfile: makeDevice(),
      documentPicker: picker,
      isGenerating: false,
      visionEnabled: false,
      visionStatus: 'idle',
      lastError: null,
    });

    const imported = await useAppStore.getState().importMmprojForModel(model.id);
    expect(imported).not.toBeNull();
    expect(imported?.hfFilename).toBe('mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf');
    expect(useAppStore.getState().lastError).toBeNull();
    expect(useAppStore.getState().installedModels[0].mmproj?.fileSizeBytes).toBe(845_000_000);

    // Distinction between attached and initialized
    const attachedModel = useAppStore.getState().installedModels[0];
    expect(
      getModelCapabilitySummary(attachedModel, makeDevice(), { visionInitialized: false })
        .capabilities,
    ).toEqual(['Text']);
    expect(
      getModelCapabilitySummary(attachedModel, makeDevice(), { visionInitialized: true })
        .capabilities,
    ).toEqual(['Text', 'Vision']);

    // Simulated app restart reloads persisted projector metadata
    const dbReloaded = new LocalDatabase(mem);
    await dbReloaded.init();
    expect(dbReloaded.listModels()[0].mmproj?.hfFilename).toBe(
      'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
    );
  });

  test('3. incompatible projector is rejected with clear error and does not persist', async () => {
    const mem = new InMemoryKeyValuePersistence();
    const db = new LocalDatabase(mem);
    await db.init();
    const model = makeModel();
    await db.saveModels([model]);

    const picker: DocumentPickerAdapter = {
      pickGgufFile: async () => null,
      pickMmprojFile: async () => ({
        localPath: '/docs/models/mmproj-LLaVA-1.6-7B-f16.gguf',
        fileName: 'mmproj-LLaVA-1.6-7B-f16.gguf',
        sizeBytes: 600_000_000,
      }),
    };

    useAppStore.setState({
      db,
      installedModels: [model],
      deviceProfile: makeDevice(),
      documentPicker: picker,
      isGenerating: false,
      lastError: null,
    });

    const imported = await useAppStore.getState().importMmprojForModel(model.id);
    expect(imported).toBeNull();
    expect(useAppStore.getState().installedModels[0].mmproj).toBeUndefined();
    expect(useAppStore.getState().lastError).toMatch(/compatibility/i);
  });

  test('4. removeMmprojFromModel releases multimodal before clearing metadata when loaded', async () => {
    const mem = new InMemoryKeyValuePersistence();
    const db = new LocalDatabase(mem);
    await db.init();
    const attachedModel = makeModel({
      mmproj: {
        id: 'mmproj-1',
        name: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0',
        filePath: '/docs/models/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
        fileSizeBytes: 845_000_000,
        quantization: 'Q8_0',
        source: 'local_import',
        hfFilename: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
        importedAt: '2027-01-01T00:00:00Z',
        attachedModelId: 'qwen25-vl-3b',
      },
    });
    await db.saveModels([attachedModel]);

    let releaseCalled = 0;
    const fakeEngine = {
      isGenerating: () => false,
      getLoadedState: () => null,
      releaseMultimodal: async () => {
        releaseCalled += 1;
      },
    };

    useAppStore.setState({
      db,
      engine: fakeEngine as unknown as ReturnType<typeof useAppStore.getState>['engine'],
      installedModels: [attachedModel],
      loadedModel: {
        modelPath: attachedModel.filePath,
        activeBackend: 'metal',
        gpuActive: true,
        config: {
          modelPath: attachedModel.filePath,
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
          ctxShift: false,
          maxTokens: 256,
          temperature: 0.7,
          topK: 40,
          topP: 0.9,
          minP: 0.05,
          repeatPenalty: 1.1,
        },
        loadTimeMs: 100,
        loadedAt: '2027-01-01T00:00:00Z',
        multimodalEnabled: true,
        visionSupported: true,
      },
      loadedModelMeta: attachedModel,
      visionEnabled: true,
      visionStatus: 'ready',
      isGenerating: false,
      lastError: null,
    });

    await useAppStore.getState().removeMmprojFromModel(attachedModel.id);
    expect(releaseCalled).toBe(1);
    expect(useAppStore.getState().visionEnabled).toBe(false);
    expect(useAppStore.getState().visionStatus).toBe('idle');
    expect(useAppStore.getState().installedModels[0].mmproj).toBeUndefined();
    expect(useAppStore.getState().loadedModelMeta?.mmproj).toBeUndefined();
    expect(db.listModels()[0].mmproj).toBeUndefined();
  });

  test('5. active inference blocks both projector import and removal cleanly', async () => {
    const model = makeModel({
      mmproj: {
        id: 'mmproj-1',
        name: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0',
        filePath: '/docs/models/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
        fileSizeBytes: 845_000_000,
        quantization: 'Q8_0',
        source: 'local_import',
        hfFilename: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
        importedAt: '2027-01-01T00:00:00Z',
        attachedModelId: 'qwen25-vl-3b',
      },
    });
    const fakeEngine = { isGenerating: () => true };

    useAppStore.setState({
      engine: fakeEngine as unknown as ReturnType<typeof useAppStore.getState>['engine'],
      installedModels: [model],
      isGenerating: true,
      lastError: null,
    });

    const imported = await useAppStore.getState().importMmprojForModel(model.id);
    expect(imported).toBeNull();
    expect(useAppStore.getState().lastError).toMatch(/Stop active generation/i);

    useAppStore.setState({ lastError: null });
    await useAppStore.getState().removeMmprojFromModel(model.id);
    expect(useAppStore.getState().installedModels[0].mmproj).toBeDefined();
    expect(useAppStore.getState().lastError).toMatch(/Stop active generation/i);
  });

  test('6. qwen2vl/qwen25vl supported, picker recovers filename from URI, and Qwen2.5-VL decimal version matches', () => {
    expect(SUPPORTED_LLAMA_CPP_ARCHITECTURES.has('qwen2vl')).toBe(true);
    expect(SUPPORTED_LLAMA_CPP_ARCHITECTURES.has('qwen25vl')).toBe(true);

    // iPadOS Files sometimes returns null name — recover real filename from URI
    expect(
      extractPickedFilename(
        {
          name: null,
          uri: 'file:///private/var/mobile/Containers/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf?v=1',
        },
        'mmproj-fallback.gguf',
      ),
    ).toBe('mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf');

    // URL-encoded spaces/chars decoded cleanly
    expect(
      extractPickedFilename(
        { name: '', uri: 'file:///tmp/mmproj%20Qwen2.5-VL-3B.gguf' },
        'mmproj-fallback.gguf',
      ),
    ).toBe('mmproj Qwen2.5-VL-3B.gguf');

    // Qwen2.5-VL-3B-Instruct matches mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf via ["qwen2.5", "3b"]
    const qwen25Model = makeModel({
      name: 'Qwen2.5 VL 3B Instruct UNCENSORED Heretic',
      hfFilename: 'Qwen2.5-VL-3B-Instruct-UNCENSORED-Heretic-Q5_K_M.gguf',
    });
    const compat = checkProjectorCompatibility(qwen25Model, {
      id: 'mmproj-qwen25',
      name: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0',
      filePath: '/docs/models/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
      fileSizeBytes: 845_000_000,
      quantization: 'Q8_0',
      source: 'local_import',
      hfFilename: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
      importedAt: '2027-01-01T00:00:00Z',
    });
    expect(compat.compatible).toBe(true);
  });
});
