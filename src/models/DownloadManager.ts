import { DownloadTask } from '../types';

export interface DownloadTransport {
  downloadRange(options: {
    url: string;
    destinationPath: string;
    resumeFromByte: number;
    headers?: Record<string, string>;
    signal: AbortSignal;
    onProgress: (downloadedBytes: number, totalBytes: number) => void;
  }): Promise<{ totalBytes: number }>;
  getFileSize(path: string): Promise<number>;
  computeSha256(path: string): Promise<string>;
  deleteFile(path: string): Promise<void>;
}

export type DownloadListener = (task: DownloadTask) => void;

/**
 * Manages GGUF downloads with pause, HTTP Range resume, cancellation,
 * progress reporting, and SHA-256 verification.
 */
export class DownloadManager {
  private tasks = new Map<string, DownloadTask>();
  private controllers = new Map<string, AbortController>();
  private listeners = new Set<DownloadListener>();

  constructor(
    private readonly transport: DownloadTransport,
    private readonly getAuthToken?: () => Promise<string | null>,
  ) {}

  subscribe(listener: DownloadListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getTasks(): DownloadTask[] {
    return Array.from(this.tasks.values());
  }

  getTask(id: string): DownloadTask | undefined {
    return this.tasks.get(id);
  }

  private emit(task: DownloadTask): void {
    task.updatedAt = new Date().toISOString();
    this.tasks.set(task.id, { ...task });
    for (const listener of this.listeners) {
      listener({ ...task });
    }
  }

  async startDownload(params: {
    id: string;
    repoId: string;
    filename: string;
    url: string;
    destinationPath: string;
    expectedBytes: number;
    expectedSha256?: string;
  }): Promise<DownloadTask> {
    const now = new Date().toISOString();
    const task: DownloadTask = {
      id: params.id,
      repoId: params.repoId,
      filename: params.filename,
      url: params.url,
      destinationPath: params.destinationPath,
      expectedBytes: params.expectedBytes,
      downloadedBytes: 0,
      expectedSha256: params.expectedSha256,
      status: 'queued',
      startedAt: now,
      updatedAt: now,
    };
    this.emit(task);
    return this.executeTransfer(task, 0);
  }

  async pauseDownload(id: string): Promise<void> {
    const task = this.tasks.get(id);
    const controller = this.controllers.get(id);
    if (!task || task.status !== 'downloading') {
      return;
    }
    task.status = 'paused';
    this.emit(task);
    controller?.abort();
    this.controllers.delete(id);
  }

  async resumeDownload(id: string): Promise<DownloadTask> {
    const task = this.tasks.get(id);
    if (!task) {
      throw new Error(`Download task "${id}" not found`);
    }
    const existingBytes = await this.transport.getFileSize(task.destinationPath);
    return this.executeTransfer(task, existingBytes);
  }

  async cancelDownload(id: string): Promise<void> {
    const task = this.tasks.get(id);
    const controller = this.controllers.get(id);
    if (!task) {
      return;
    }
    task.status = 'cancelled';
    this.emit(task);
    controller?.abort();
    this.controllers.delete(id);
    try {
      await this.transport.deleteFile(task.destinationPath);
    } catch {
      // Ignore if partial file was not created yet
    }
  }

  private async executeTransfer(task: DownloadTask, resumeFromByte: number): Promise<DownloadTask> {
    const controller = new AbortController();
    this.controllers.set(task.id, controller);

    task.status = 'downloading';
    task.error = undefined;
    task.downloadedBytes = resumeFromByte;
    this.emit(task);

    const headers: Record<string, string> = {};
    if (resumeFromByte > 0) {
      headers.Range = `bytes=${resumeFromByte}-`;
    }
    const token = this.getAuthToken ? await this.getAuthToken() : null;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      await this.transport.downloadRange({
        url: task.url,
        destinationPath: task.destinationPath,
        resumeFromByte,
        headers,
        signal: controller.signal,
        onProgress: (downloadedBytes, totalBytes) => {
          task.downloadedBytes = downloadedBytes;
          if (totalBytes > 0) {
            task.expectedBytes = totalBytes;
          }
          this.emit(task);
        },
      });

      if (task.expectedSha256) {
        task.status = 'verifying';
        this.emit(task);
        const actualSha256 = await this.transport.computeSha256(task.destinationPath);
        if (actualSha256.toLowerCase() !== task.expectedSha256.toLowerCase()) {
          task.status = 'failed';
          task.error = `SHA-256 verification failed (expected ${task.expectedSha256.slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...)`;
          this.emit(task);
          return { ...task };
        }
      }

      task.status = 'completed';
      task.downloadedBytes = task.expectedBytes;
      this.emit(task);
      return { ...task };
    } catch (err) {
      const current = this.tasks.get(task.id);
      if (current && (current.status === 'paused' || current.status === 'cancelled')) {
        return { ...current };
      }
      task.status = 'failed';
      task.error = err instanceof Error ? err.message : String(err);
      this.emit(task);
      return { ...task };
    } finally {
      this.controllers.delete(task.id);
    }
  }
}
