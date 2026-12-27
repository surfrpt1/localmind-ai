/**
 * Modular Extensibility Contracts for Future LocalMind AI Capabilities.
 * Core local LLM inference ships first without blocking on these modules,
 * while ensuring clean plug-in boundaries for future phases.
 */

export interface RagDocumentChunk {
  id: string;
  documentId: string;
  text: string;
  embedding?: Float32Array;
  metadata?: Record<string, string | number>;
}

export interface ILocalRagEngine {
  indexDocument(documentId: string, chunks: RagDocumentChunk[]): Promise<void>;
  searchSimilar(query: string, topK: number): Promise<Array<{ chunk: RagDocumentChunk; score: number }>>;
  removeDocument(documentId: string): Promise<void>;
}

export interface IDocumentParser {
  readonly supportedMimeTypes: string[];
  extractText(filePath: string): Promise<{ text: string; pageCount?: number }>;
}

export interface IMultimodalProjectorAdapter {
  attachProjector(mmprojPath: string, useGpu: boolean): Promise<boolean>;
  isVisionSupported(): Promise<boolean>;
  detachProjector(): Promise<void>;
}

export interface ISpeechToTextEngine {
  loadWhisperModel(modelPath: string): Promise<void>;
  transcribeFile(audioFilePath: string, language?: string): Promise<{ text: string; durationMs: number }>;
  release(): Promise<void>;
}

export interface ITextToSpeechEngine {
  speak(text: string, options?: { voiceId?: string; rate?: number }): Promise<void>;
  stop(): Promise<void>;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
  execute(args: Record<string, unknown>): Promise<unknown>;
}

export interface IToolRegistry {
  register(tool: ToolDefinition): void;
  listDefinitions(): Array<Omit<ToolDefinition, 'execute'>>;
  invoke(name: string, args: Record<string, unknown>): Promise<unknown>;
}

export interface ILocalApiServer {
  start(options: { host: '127.0.0.1'; port: number }): Promise<{ url: string }>;
  stop(): Promise<void>;
  isRunning(): boolean;
}
