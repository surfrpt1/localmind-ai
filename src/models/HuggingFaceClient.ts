import { inferQuantizationFromFilename } from '../inference/GgufParser';
import { HuggingFaceGgufFile, HuggingFaceModelSummary } from '../types';

export interface HuggingFaceClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  getToken?: () => Promise<string | null>;
}

interface HfApiModelItem {
  id?: string;
  modelId?: string;
  author?: string;
  downloads?: number;
  likes?: number;
  gated?: boolean | string;
  lastModified?: string;
  tags?: string[];
}

interface HfTreeItem {
  type?: string;
  path?: string;
  size?: number;
  lfs?: {
    oid?: string;
    size?: number;
  };
}

/**
 * Hugging Face Hub API v2 client for discovering GGUF repositories and
 * selecting individual quantization files without cloning entire repos.
 * Only called when the user explicitly initiates discovery or download.
 */
export class HuggingFaceClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly getToken?: () => Promise<string | null>;

  constructor(options: HuggingFaceClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? 'https://huggingface.co').replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.getToken = options.getToken;
  }

  private async buildHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    const token = this.getToken ? await this.getToken() : null;
    if (token && token.trim().length > 0) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }
    return headers;
  }

  async searchGgufModels(query: string, limit = 20): Promise<HuggingFaceModelSummary[]> {
    const params = new URLSearchParams({
      search: query.trim(),
      filter: 'gguf',
      sort: 'downloads',
      direction: '-1',
      limit: String(Math.min(Math.max(limit, 1), 50)),
    });

    const url = `${this.baseUrl}/api/models?${params.toString()}`;
    const res = await this.fetchImpl(url, { headers: await this.buildHeaders() });
    if (!res.ok) {
      throw new Error(`Hugging Face search failed (${res.status} ${res.statusText})`);
    }

    const items = (await res.json()) as HfApiModelItem[];
    return items
      .filter((item) => Boolean(item.id || item.modelId))
      .map((item) => {
        const repoId = String(item.id ?? item.modelId);
        const [author = 'unknown', modelName = repoId] = repoId.split('/');
        return {
          repoId,
          author: item.author ?? author,
          modelName,
          downloads: item.downloads ?? 0,
          likes: item.likes ?? 0,
          gated: Boolean(item.gated),
          lastModified: item.lastModified ?? '',
          tags: item.tags ?? [],
        };
      });
  }

  async listRepositoryGgufFiles(repoId: string, revision = 'main'): Promise<HuggingFaceGgufFile[]> {
    const encodedRepo = repoId
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const url = `${this.baseUrl}/api/models/${encodedRepo}/tree/${encodeURIComponent(revision)}?recursive=true`;
    const res = await this.fetchImpl(url, { headers: await this.buildHeaders() });

    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `Repository "${repoId}" is gated or requires authentication. Add a Hugging Face access token in Settings.`,
      );
    }
    if (!res.ok) {
      throw new Error(`Failed to list files for "${repoId}" (${res.status} ${res.statusText})`);
    }

    const entries = (await res.json()) as HfTreeItem[];
    return entries
      .filter((e) => e.type === 'file' && typeof e.path === 'string' && e.path.toLowerCase().endsWith('.gguf'))
      .map((e) => {
        const filename = e.path!;
        const sizeBytes = e.lfs?.size ?? e.size ?? 0;
        const encodedPath = filename
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        return {
          repoId,
          filename,
          sizeBytes,
          quantization: inferQuantizationFromFilename(filename),
          downloadUrl: `${this.baseUrl}/${encodedRepo}/resolve/${encodeURIComponent(revision)}/${encodedPath}`,
          lfsSha256: e.lfs?.oid,
        };
      })
      .sort((a, b) => a.sizeBytes - b.sizeBytes);
  }
}
