import { DeviceProfiler } from '../src/hardware/DeviceProfiler';
import { LlamaRnEngine, LlamaRnModuleBinding } from '../src/inference/LlamaRnEngine';
import { DownloadManager, DownloadTransport } from '../src/models/DownloadManager';
import { ModelLibrary } from '../src/models/ModelLibrary';
import { importGgufViaPicker } from '../src/models/NativeModelTransfer';
import { estimateKvCacheBytes, kvCacheBytesPerElement } from '../src/optimization/MemoryEstimator';
import { ModelOptimizer } from '../src/optimization/ModelOptimizer';
import { LocalDatabase } from '../src/storage/LocalDatabase';
import { OpSqlitePersistence, SqliteDriver } from '../src/storage/OpSqlitePersistence';

const GIB = 1024 * 1024 * 1024;

function minimalGgufV3Header(): Uint8Array {
  return new Uint8Array([
    0x47, 0x47, 0x55, 0x46, // GGUF
    3, 0, 0, 0,             // v3
    0, 0, 0, 0, 0, 0, 0, 0, // 0 tensors
    0, 0, 0, 0, 0, 0, 0, 0, // 0 kv
  ]);
}

describe('Milestone 7 — Production Integration & Device Readiness', () => {
  test('never advertises iOS Metal as runtime-verified when runtime probe returns empty', async () => {
    const profiler = new DeviceProfiler({
      collectFacts: async () => ({
        platform: 'ios',
        osVersion: '18.2',
        manufacturer: 'Apple',
        deviceModel: 'iPad Air (5th generation)',
        deviceId: 'iPad13,16',
        chipset: null,
        cpuArchitecture: 'arm64',
        cpuCoreCount: null,
        cpuCapabilities: [],
        gpuName: null,
        totalRamBytes: 8 * GIB,
        usedRamBytes: 2.0 * GIB,
        availableStorageBytes: 100 * GIB,
        isTablet: true,
      }),
      queryRuntimeBackends: async () => [], // Runtime did not confirm Metal
      captureMemorySnapshot: async () => ({
        metricSource: 'measured',
        rssBytes: 2.0 * GIB,
        availableRamBytes: 6.0 * GIB,
        capturedAt: new Date().toISOString(),
      }),
    });

    const profile = await profiler.profileDevice();
    const metal = profile.backends.find((b) => b.id === 'metal');
    expect(metal?.verifiedByRuntime).toBe(false);
    expect(metal?.verificationStatus).toBe('theoretical_only');
    expect(metal?.available).toBe(false);
    expect(profile.recommendedBackend).toBe('cpu_arm64_neon');
    expect(profile.cpuCoreCount).toBeNull();
    expect(profile.cpuCapabilities).toEqual([]);
  });

  test('validates exact GGML KV cache quantization bytes for both MHA and GQA', () => {
    expect(kvCacheBytesPerElement('q8_0')).toBeCloseTo(34 / 32, 6);
    expect(kvCacheBytesPerElement('q5_1')).toBeCloseTo(24 / 32, 6);
    expect(kvCacheBytesPerElement('q5_0')).toBeCloseTo(22 / 32, 6);
    expect(kvCacheBytesPerElement('q4_1')).toBeCloseTo(20 / 32, 6);
    expect(kvCacheBytesPerElement('q4_0')).toBeCloseTo(18 / 32, 6);

    const mhaMeta = {
      version: 3,
      tensorCount: 200,
      architecture: 'llama',
      modelName: 'MHA-Test',
      fileSizeBytes: 2 * GIB,
      quantization: 'Q4_K_M' as const,
      layerCount: 32,
      embeddingLength: 4096,
      attentionHeadCount: 32,
      attentionHeadCountKv: 32, // MHA
      maxContextLength: 4096,
      isSupportedByRuntime: true,
      compatibilityNotes: [],
    };
    const gqaMeta = { ...mhaMeta, attentionHeadCountKv: 8 }; // 4x GQA reduction

    const mhaBytes = estimateKvCacheBytes(mhaMeta, 2048, 'q8_0', 'q8_0');
    const gqaBytes = estimateKvCacheBytes(gqaMeta, 2048, 'q8_0', 'q8_0');
    expect(mhaBytes).toBe(gqaBytes * 4);
  });

  test('imports local GGUF via document picker adapter and registers metadata', async () => {
    const lib = new ModelLibrary({
      exists: async () => true,
      getFileSize: async () => 1_850_000_000,
      readHeaderBytes: async () => minimalGgufV3Header(),
      deleteFile: async () => {},
      getFreeStorageBytes: async () => 40 * GIB,
    });

    const imported = await importGgufViaPicker(
      {
        pickGgufFile: async () => ({
          localPath: '/app/docs/Qwen2.5-3B-Instruct-Q4_K_M.gguf',
          fileName: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf',
        }),
      },
      lib,
    );

    expect(imported).not.toBeNull();
    expect(imported?.quantization).toBe('Q4_K_M');
    expect(imported?.source).toBe('local_import');
    expect(lib.listModels()).toHaveLength(1);
  });

  test('handles interrupted download with HTTP Range resume and SHA-256 check', async () => {
    let attempt = 0;
    let bytesOnDisk = 0;
    const seenRangeHeaders: Array<string | undefined> = [];

    const transport: DownloadTransport = {
      downloadRange: async ({ resumeFromByte, headers, onProgress }) => {
        attempt += 1;
        seenRangeHeaders.push(headers?.Range);
        if (attempt === 1) {
          bytesOnDisk = 400;
          onProgress(400, 1000);
          throw new Error('Network connection reset');
        }
        bytesOnDisk = 1000;
        onProgress(1000, 1000);
        return { totalBytes: 1000 };
      },
      getFileSize: async () => bytesOnDisk,
      computeSha256: async () => 'abcd1234',
      deleteFile: async () => {
        bytesOnDisk = 0;
      },
    };

    const mgr = new DownloadManager(transport);
    const firstTry = await mgr.startDownload({
      id: 'dl-resume-1',
      repoId: 'Qwen/Qwen2.5-3B-Instruct-GGUF',
      filename: 'qwen.gguf',
      url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen.gguf',
      destinationPath: '/models/qwen.gguf',
      expectedBytes: 1000,
      expectedSha256: 'abcd1234',
    });
    expect(firstTry.status).toBe('failed');
    expect(firstTry.downloadedBytes).toBe(400);

    const resumed = await mgr.resumeDownload('dl-resume-1');
    expect(resumed.status).toBe('completed');
    expect(seenRangeHeaders[1]).toBe('bytes=400-');
  });

  test('end-to-end flow: profile -> import -> optimize -> load -> stream -> save -> unload -> restart restore', async () => {
    const kv = new Map<string, string>();
    const migrations = new Map<number, string>();
    const sqliteDisk: SqliteDriver = {
      execute: async (q, params = []) => {
        const s = q.trim();
        if (s.startsWith('SELECT MAX(version)')) {
          return { rows: [{ current_version: migrations.size }] };
        }
        if (s.startsWith('INSERT INTO schema_migrations')) {
          migrations.set(Number(params[0]), String(params[1]));
        } else if (s.startsWith('SELECT value FROM kv_store')) {
          const v = kv.get(String(params[0]));
          return { rows: v !== undefined ? [{ value: v }] : [] };
        } else if (s.startsWith('INSERT INTO kv_store')) {
          kv.set(String(params[0]), String(params[1]));
        }
        return { rows: [] };
      },
    };

    const binding: LlamaRnModuleBinding = {
      initLlama: async () =>
        ({
          id: 1,
          gpu: true,
          reasonNoGPU: '',
          devices: ['Metal'],
          model: {},
          systemInfo: 'Apple M1',
          completion: async (_p: any, cb?: (d: any) => void) => {
            cb?.({ token: 'Local', accumulated_text: 'Local' });
            cb?.({ token: ' ready', accumulated_text: 'Local ready' });
            return {
              text: 'Local ready',
              content: 'Local ready',
              reasoning_content: '',
              tokens_predicted: 2,
              tokens_evaluated: 8,
              truncated: false,
              stopped_eos: true,
              stopped_word: '',
              stopped_limit: 0,
              context_full: false,
              interrupted: false,
              tokens_cached: 10,
              timings: {
                cache_n: 10,
                prompt_n: 8,
                prompt_ms: 20,
                prompt_per_token_ms: 2.5,
                prompt_per_second: 400,
                predicted_n: 2,
                predicted_ms: 40,
                predicted_per_token_ms: 20,
                predicted_per_second: 50,
              },
            };
          },
          stopCompletion: async () => {},
          bench: async () => ({} as any),
          clearCache: async () => {},
          release: async () => {},
        }) as any,
      loadLlamaModelInfo: async () => ({}),
      getBackendDevicesInfo: async () => [
        { backend: 'Metal', type: 'gpu', deviceName: 'Apple M1', maxMemorySize: 5.5 * GIB },
      ],
      releaseAllLlama: async () => {},
    };

    const engine = new LlamaRnEngine(binding);
    const profiler = new DeviceProfiler({
      collectFacts: async () => ({
        platform: 'ios',
        osVersion: '18.2',
        manufacturer: 'Apple',
        deviceModel: 'iPad Air (5th generation)',
        deviceId: 'iPad13,16',
        chipset: 'Apple M1',
        cpuArchitecture: 'arm64',
        cpuCoreCount: 8,
        cpuCapabilities: [],
        gpuName: 'Apple M1',
        totalRamBytes: 8 * GIB,
        usedRamBytes: 2.1 * GIB,
        availableStorageBytes: 120 * GIB,
        isTablet: true,
      }),
      queryRuntimeBackends: () => engine.queryRuntimeBackends(),
      captureMemorySnapshot: async () => ({
        metricSource: 'measured',
        rssBytes: 2.1 * GIB,
        availableRamBytes: 5.9 * GIB,
        capturedAt: new Date().toISOString(),
      }),
    });

    const device = await profiler.profileDevice();
    expect(device.recommendedBackend).toBe('metal');

    const lib = new ModelLibrary({
      exists: async () => true,
      getFileSize: async () => Math.floor(1.9 * GIB),
      readHeaderBytes: async () => minimalGgufV3Header(),
      deleteFile: async () => {},
      getFreeStorageBytes: async () => 120 * GIB,
    });
    const model = await lib.importLocalGguf({
      id: 'e2e-m1',
      filePath: '/docs/qwen2.5-3b-q4_k_m.gguf',
    });

    const plan = new ModelOptimizer().generatePlan(model, device);
    expect(plan.canAutoLoad).toBe(true);

    const loaded = await engine.loadWithProfile(plan.profiles.BALANCED);
    expect(loaded.activeBackend).toBe('metal');

    const dbSession1 = new LocalDatabase(new OpSqlitePersistence({ driver: sqliteDisk }));
    await dbSession1.init();
    await dbSession1.saveConversation({
      id: 'e2e-conv',
      title: 'E2E Local Chat',
      systemPrompt: 'Be concise.',
      createdAt: '2026-12-27T12:00:00Z',
      updatedAt: '2026-12-27T12:00:00Z',
    });

    const streamed: string[] = [];
    const reply = await engine.complete({
      messages: [{ role: 'user', content: 'Ping' }],
      onToken: (t) => streamed.push(t.token),
    });
    expect(streamed).toEqual(['Local', ' ready']);

    await dbSession1.saveMessage({
      id: 'e2e-msg-1',
      conversationId: 'e2e-conv',
      role: 'assistant',
      content: reply.content,
      createdAt: '2026-12-27T12:00:01Z',
    });
    await engine.unloadModel();
    expect(engine.getLoadedState()).toBeNull();

    // Simulated restart: fresh LocalDatabase restores saved conversation & message
    const dbSession2 = new LocalDatabase(new OpSqlitePersistence({ driver: sqliteDisk }));
    await dbSession2.init();
    expect(dbSession2.listConversations()).toHaveLength(1);
    expect(dbSession2.listMessages('e2e-conv')[0].content).toBe('Local ready');
  });
});
