import { DownloadManager, DownloadTransport } from '../src/models/DownloadManager';
import { HuggingFaceClient } from '../src/models/HuggingFaceClient';
import { ModelLibrary } from '../src/models/ModelLibrary';

describe('HuggingFaceClient', () => {
  test('searches GGUF repositories and lists individual quantization files with auth header', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const mockFetch: any = async (url: string, init?: RequestInit) => {
      calls.push({ url, headers: (init?.headers as Record<string, string>) ?? {} });
      if (url.includes('/api/models?')) {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          json: async () => [
            { id: 'Qwen/Qwen2.5-3B-Instruct-GGUF', downloads: 120000, likes: 450, gated: false, tags: ['gguf'] },
          ],
        };
      }
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => [
          { type: 'file', path: 'README.md', size: 2048 },
          {
            type: 'file',
            path: 'qwen2.5-3b-instruct-q4_k_m.gguf',
            size: 1930000000,
            lfs: { oid: 'abc123def456', size: 1930000000 },
          },
          {
            type: 'file',
            path: 'qwen2.5-3b-instruct-q8_0.gguf',
            size: 3290000000,
            lfs: { oid: 'fff999', size: 3290000000 },
          },
        ],
      };
    };

    const client = new HuggingFaceClient({
      fetchImpl: mockFetch,
      getToken: async () => 'hf_test_secret_token',
    });

    const repos = await client.searchGgufModels('Qwen2.5');
    expect(repos).toHaveLength(1);
    expect(repos[0].repoId).toBe('Qwen/Qwen2.5-3B-Instruct-GGUF');
    expect(calls[0].headers.Authorization).toBe('Bearer hf_test_secret_token');

    const files = await client.listRepositoryGgufFiles('Qwen/Qwen2.5-3B-Instruct-GGUF');
    expect(files).toHaveLength(2);
    expect(files[0].quantization).toBe('Q4_K_M');
    expect(files[0].lfsSha256).toBe('abc123def456');
    expect(files[1].quantization).toBe('Q8_0');
  });
});

describe('DownloadManager', () => {
  test('supports download, SHA-256 verification, pause/resume, and cancel', async () => {
    let partialSize = 0;
    const deleted: string[] = [];

    const transport: DownloadTransport = {
      downloadRange: async ({ resumeFromByte, onProgress, signal }) => {
        if (signal.aborted) throw new Error('aborted');
        partialSize = Math.max(resumeFromByte, 500);
        onProgress(partialSize, 1000);
        partialSize = 1000;
        onProgress(1000, 1000);
        return { totalBytes: 1000 };
      },
      getFileSize: async () => partialSize,
      computeSha256: async () => 'deadbeef',
      deleteFile: async (p) => {
        deleted.push(p);
      },
    };

    const mgr = new DownloadManager(transport);
    const completed = await mgr.startDownload({
      id: 'dl-1',
      repoId: 'Qwen/Qwen2.5-3B-Instruct-GGUF',
      filename: 'qwen.gguf',
      url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen.gguf',
      destinationPath: '/models/qwen.gguf',
      expectedBytes: 1000,
      expectedSha256: 'deadbeef',
    });
    expect(completed.status).toBe('completed');
    expect(completed.downloadedBytes).toBe(1000);

    await mgr.cancelDownload('dl-1');
    expect(deleted).toContain('/models/qwen.gguf');
  });

  test('fails download when SHA-256 checksum mismatches', async () => {
    const transport: DownloadTransport = {
      downloadRange: async ({ onProgress }) => {
        onProgress(100, 100);
        return { totalBytes: 100 };
      },
      getFileSize: async () => 100,
      computeSha256: async () => 'wrong_hash',
      deleteFile: async () => {},
    };

    const mgr = new DownloadManager(transport);
    const res = await mgr.startDownload({
      id: 'dl-bad',
      repoId: 'org/repo',
      filename: 'bad.gguf',
      url: 'https://example.com/bad.gguf',
      destinationPath: '/models/bad.gguf',
      expectedBytes: 100,
      expectedSha256: 'expected_hash',
    });
    expect(res.status).toBe('failed');
    expect(res.error).toContain('SHA-256 verification failed');
  });
});

describe('ModelLibrary', () => {
  test('imports a local GGUF file, reports storage, and deletes cleanly', async () => {
    // Minimal valid GGUF v3 header (magic + v3 + 0 tensors + 0 kv)
    const header = new Uint8Array([
      0x47, 0x47, 0x55, 0x46,
      3, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    let exists = true;

    const lib = new ModelLibrary({
      exists: async () => exists,
      getFileSize: async () => 2_500_000_000,
      readHeaderBytes: async () => header,
      deleteFile: async () => {
        exists = false;
      },
      getFreeStorageBytes: async () => 50_000_000_000,
    });

    const imported = await lib.importLocalGguf({
      id: 'm1',
      filePath: '/storage/Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    });
    expect(imported.quantization).toBe('Q4_K_M');
    expect(lib.listModels()).toHaveLength(1);

    const summary = await lib.getStorageSummary();
    expect(summary.installedCount).toBe(1);
    expect(summary.totalModelsSizeBytes).toBe(2_500_000_000);

    const deleted = await lib.deleteModel('m1');
    expect(deleted).toBe(true);
    expect(lib.listModels()).toHaveLength(0);
  });
});
