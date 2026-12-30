import { parseInlineSegments, parseMarkdownBlocks } from '../src/components/markdownParser';
import {
  CompletionRequest,
  CompletionResponse,
  IInferenceEngine,
  LoadedModelState,
  NativeBenchmarkOutput,
  RuntimeBackendDevice,
} from '../src/inference/InferenceEngine';
import { LlamaRnEngine } from '../src/inference/LlamaRnEngine';
import {
  extractStreamChannels,
  splitThinkingAndContent,
} from '../src/inference/reasoningParser';
import { useAppStore } from '../src/state/useAppStore';
import { InMemoryKeyValuePersistence, LocalDatabase } from '../src/storage/LocalDatabase';
import { InferenceConfig, ModelOptimizationProfile } from '../src/types';

function makeTimings() {
  return {
    metricSource: 'measured' as const,
    promptTokens: 12,
    predictedTokens: 18,
    cacheTokens: 0,
    promptMs: 25,
    predictedMs: 90,
    promptTokensPerSecond: 480,
    generationTokensPerSecond: 20,
  };
}

function makeLoadedState(): LoadedModelState {
  return {
    modelPath: '/mock/reasoner.gguf',
    activeBackend: 'metal',
    gpuActive: true,
    config: {
      modelPath: '/mock/reasoner.gguf',
      backend: 'metal',
      contextLength: 4096,
      maxTokens: 256,
      gpuLayers: 99,
      threads: 4,
      batchSize: 512,
      microBatchSize: 256,
      kvCacheTypeK: 'f16',
      kvCacheTypeV: 'f16',
      flashAttention: 'auto',
      useMmap: true,
      useMlock: false,
      ctxShift: true,
      temperature: 0.7,
      topK: 40,
      topP: 0.9,
      minP: 0.05,
      repeatPenalty: 1.1,
    },
    loadTimeMs: 30,
    loadedAt: new Date().toISOString(),
  };
}

class MockStreamingEngine implements IInferenceEngine {
  readonly engineName = 'mock-stream-engine';
  private handler: (req: CompletionRequest) => Promise<CompletionResponse>;
  private loadedState = makeLoadedState();
  public stopCalls = 0;

  constructor(handler: (req: CompletionRequest) => Promise<CompletionResponse>) {
    this.handler = handler;
  }

  getLoadedState() {
    return this.loadedState;
  }
  isGenerating() {
    return false;
  }
  async queryRuntimeBackends(): Promise<RuntimeBackendDevice[]> {
    return [];
  }
  async inspectModelInfo() {
    return {};
  }
  async loadModel(_config: InferenceConfig) {
    return this.loadedState;
  }
  async loadWithProfile(_profile: ModelOptimizationProfile) {
    return this.loadedState;
  }
  async complete(req: CompletionRequest) {
    return this.handler(req);
  }
  async stopGeneration() {
    this.stopCalls += 1;
  }
  async clearContext() {}
  async runNativeBenchmark(): Promise<NativeBenchmarkOutput> {
    return {
      metricSource: 'measured',
      promptTokensPerSec: 100,
      generationTokensPerSec: 20,
      promptTimeMs: 50,
      generationTimeMs: 100,
      gpuLayers: 99,
      threads: 4,
    };
  }
  async unloadModel() {}
  async dispose() {}
}

async function setupStore(handler: (req: CompletionRequest) => Promise<CompletionResponse>) {
  const db = new LocalDatabase(new InMemoryKeyValuePersistence());
  await db.init();
  const engine = new MockStreamingEngine(handler);
  useAppStore.setState({
    initialized: true,
    db,
    engine,
    loadedModel: engine.getLoadedState(),
    loadedModelMeta: null,
    conversations: [],
    activeConversationId: null,
    messages: [],
    personas: db.listPersonas(),
    isGenerating: false,
    streamingText: '',
    streamingReasoning: '',
    isStreamingThinking: false,
    liveTokensPerSec: null,
    lastError: null,
  });
  const conv = await useAppStore.getState().createConversation();
  return { db, engine, conv };
}

describe('Thinking / Final Answer Separation & Streaming Suite', () => {
  test('separates structured llama.rn content and reasoning_content during streaming', () => {
    const step1 = extractStreamChannels({
      token: 'Let me think',
      structuredContent: '',
      structuredReasoning: 'Let me think step by step.',
      accumulatedText: '<think>Let me think step by step.',
      previousRawAccumulated: '',
    });
    expect(step1.content).toBe('');
    expect(step1.reasoning).toBe('Let me think step by step.');
    expect(step1.isThinking).toBe(true);

    const step2 = extractStreamChannels({
      token: '42',
      structuredContent: 'The answer is 42.',
      structuredReasoning: 'Let me think step by step.',
      accumulatedText: '<think>Let me think step by step.</think>\nThe answer is 42.',
      previousRawAccumulated: step1.rawAccumulated,
    });
    expect(step2.content).toBe('The answer is 42.');
    expect(step2.reasoning).toBe('Let me think step by step.');
    expect(step2.isThinking).toBe(false);
  });

  test('parses literal <think> and </think> tags including multiple blocks', () => {
    const res = splitThinkingAndContent(
      '<think>First thought.</think>\n\nHello!\n<think>Second check.</think>\nFinal answer.',
    );
    expect(res.reasoning).toBe('First thought.\n\nSecond check.');
    expect(res.content).toBe('Hello!\n\nFinal answer.');
    expect(res.hasReasoning).toBe(true);
    expect(res.isThinking).toBe(false);
  });

  test('handles partial <think> and </think> tags split across streaming token boundaries', () => {
    const chunks = [
      '<',
      '<th',
      '<think>',
      '<think>step 1',
      '<think>step 1</',
      '<think>step 1</thi',
      '<think>step 1</think>',
      '<think>step 1</think>42',
    ];

    const outputs = chunks.map((raw) =>
      splitThinkingAndContent(raw, undefined, { isStreaming: true }),
    );

    // Partial opening tags never leak into visible content
    expect(outputs[0].content).toBe('');
    expect(outputs[1].content).toBe('');
    expect(outputs[2].isThinking).toBe(true);
    expect(outputs[3].content).toBe('');
    expect(outputs[3].reasoning).toBe('step 1');
    // Partial closing tags never leak into reasoning
    expect(outputs[4].reasoning).toBe('step 1');
    expect(outputs[5].reasoning).toBe('step 1');
    expect(outputs[6].isThinking).toBe(false);
    expect(outputs[7].reasoning).toBe('step 1');
    expect(outputs[7].content).toBe('42');
  });

  test('leaves models without reasoning untouched (no invented thinking section)', () => {
    const res = splitThinkingAndContent('Just a normal answer with **Markdown**.');
    expect(res.content).toBe('Just a normal answer with **Markdown**.');
    expect(res.reasoning).toBe('');
    expect(res.hasReasoning).toBe(false);
    expect(res.isThinking).toBe(false);
  });

  test('treats empty or whitespace-only reasoning as absent', () => {
    const res = splitThinkingAndContent('<think>   \n\t </think>\nVisible reply.', '   ');
    expect(res.reasoning).toBe('');
    expect(res.hasReasoning).toBe(false);
    expect(res.content).toBe('Visible reply.');
  });

  test('handles reasoning-only output with empty final content cleanly', () => {
    const res = splitThinkingAndContent('<think>Interrupted before answering');
    expect(res.reasoning).toBe('Interrupted before answering');
    expect(res.content).toBe('');
    expect(res.hasReasoning).toBe(true);
    expect(res.isThinking).toBe(true);
  });

  test('LlamaRnEngine forwards structured content separately from raw accumulated_text', async () => {
    const events: Array<{ content: string; reasoning?: string; isThinking?: boolean }> = [];
    const engine = new LlamaRnEngine({
      initLlama: async () =>
        ({
          gpu: true,
          devices: ['Metal'],
          completion: async (_params: unknown, cb: (data: Record<string, unknown>) => void) => {
            cb({
              token: 'reasoning',
              content: '',
              reasoning_content: 'Checking math',
              accumulated_text: '<think>Checking math',
            });
            cb({
              token: '4',
              content: '2 + 2 = 4',
              reasoning_content: 'Checking math',
              accumulated_text: '<think>Checking math</think>2 + 2 = 4',
            });
            return {
              text: '<think>Checking math</think>2 + 2 = 4',
              content: '2 + 2 = 4',
              reasoning_content: 'Checking math',
              interrupted: false,
              context_full: false,
              timings: {
                prompt_n: 5,
                prompt_ms: 10,
                prompt_per_second: 500,
                predicted_n: 6,
                predicted_ms: 30,
                predicted_per_second: 200,
                cache_n: 0,
              },
            };
          },
          stopCompletion: async () => {},
          clearCache: async () => {},
          release: async () => {},
        }) as never,
      loadLlamaModelInfo: async () => ({}),
      getBackendDevicesInfo: async () => [],
      releaseAllLlama: async () => {},
    });

    await engine.loadModel(makeLoadedState().config);
    const result = await engine.complete({
      messages: [{ role: 'user', content: 'What is 2 + 2?' }],
      onToken: (ev) => {
        events.push({
          content: ev.accumulatedText,
          reasoning: ev.reasoningContent,
          isThinking: ev.isThinking,
        });
      },
    });

    expect(events[0]).toEqual({
      content: '',
      reasoning: 'Checking math',
      isThinking: true,
    });
    expect(events[1]).toEqual({
      content: '2 + 2 = 4',
      reasoning: 'Checking math',
      isThinking: false,
    });
    expect(result.content).toBe('2 + 2 = 4');
    expect(result.reasoningContent).toBe('Checking math');
  });

  test('useAppStore persists separated reasoning and final content without raw <think> tags', async () => {
    const seenStreaming: Array<{ text: string; reasoning: string; thinking: boolean }> = [];
    const { db, conv } = await setupStore(async (req) => {
      req.onToken?.({
        token: '<think>Analyze',
        accumulatedText: '<think>Analyze',
        tokensGeneratedSoFar: 1,
        elapsedMs: 20,
        liveTokensPerSecond: 50,
      });
      seenStreaming.push({
        text: useAppStore.getState().streamingText,
        reasoning: useAppStore.getState().streamingReasoning,
        thinking: useAppStore.getState().isStreamingThinking,
      });

      req.onToken?.({
        token: 'Done',
        accumulatedText: '<think>Analyze</think>Clean final answer.',
        tokensGeneratedSoFar: 2,
        elapsedMs: 40,
        liveTokensPerSecond: 50,
      });
      seenStreaming.push({
        text: useAppStore.getState().streamingText,
        reasoning: useAppStore.getState().streamingReasoning,
        thinking: useAppStore.getState().isStreamingThinking,
      });

      return {
        content: '<think>Analyze</think>Clean final answer.',
        stoppedByUser: false,
        contextFull: false,
        timings: makeTimings(),
      };
    });

    await useAppStore.getState().sendMessage('Solve this');

    expect(seenStreaming).toEqual([
      { text: '', reasoning: 'Analyze', thinking: true },
      { text: 'Clean final answer.', reasoning: 'Analyze', thinking: false },
    ]);

    const saved = db.listMessages(conv.id);
    expect(saved).toHaveLength(2);
    expect(saved[1].content).toBe('Clean final answer.');
    expect(saved[1].reasoningContent).toBe('Analyze');
    expect(saved[1].content).not.toContain('<think>');
    expect(useAppStore.getState().streamingReasoning).toBe('');
    expect(useAppStore.getState().isStreamingThinking).toBe(false);
  });

  test('interrupted generation inside <think> does not leak tags into persisted answer', async () => {
    const { db, conv } = await setupStore(async () => ({
      content: '<think>Partial reasoning before user hit stop',
      stoppedByUser: true,
      contextFull: false,
      timings: makeTimings(),
    }));

    await useAppStore.getState().sendMessage('Stop me');

    const saved = db.listMessages(conv.id);
    expect(saved).toHaveLength(2);
    expect(saved[1].content).toBe('');
    expect(saved[1].reasoningContent).toBe('Partial reasoning before user hit stop');
    expect(saved[1].content).not.toContain('<think>');
  });

  test('markdown parser supports nested inline formatting and incomplete streaming blocks', () => {
    const nested = parseInlineSegments('Use **bold with `code` and *italic*** here.');
    expect(nested[1].type).toBe('bold');
    if (nested[1].type === 'bold') {
      expect(nested[1].children?.some((c) => c.type === 'code' && c.text === 'code')).toBe(true);
      expect(nested[1].children?.some((c) => c.type === 'italic' && c.text === 'italic')).toBe(true);
    }

    // Empty content returns empty block list (no stray blank paragraph)
    expect(parseMarkdownBlocks('')).toEqual([]);

    // Unclosed fenced code block while streaming stays parsed as code
    const blocks = parseMarkdownBlocks('Intro\n```ts\nconst x = 1;');
    expect(blocks).toEqual([
      { type: 'paragraph', body: 'Intro' },
      { type: 'code', language: 'ts', body: 'const x = 1;' },
    ]);
  });
});
