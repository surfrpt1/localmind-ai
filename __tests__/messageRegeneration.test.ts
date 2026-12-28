import {
  CompletionRequest,
  CompletionResponse,
  IInferenceEngine,
  LoadedModelState,
  NativeBenchmarkOutput,
  RuntimeBackendDevice,
} from '../src/inference/InferenceEngine';
import { useAppStore } from '../src/state/useAppStore';
import { LocalDatabase, InMemoryKeyValuePersistence } from '../src/storage/LocalDatabase';
import { InferenceConfig, ModelOptimizationProfile } from '../src/types';

type CompleteHandler = (request: CompletionRequest) => Promise<CompletionResponse>;

class ControllableMockEngine implements IInferenceEngine {
  readonly engineName = 'mock-regen-engine';
  public completeCalls: CompletionRequest[] = [];
  public stopCalls = 0;
  private handler: CompleteHandler;
  private generating = false;
  private loadedState: LoadedModelState;

  constructor(handler: CompleteHandler) {
    this.handler = handler;
    this.loadedState = {
      modelPath: '/mock/test-model.gguf',
      activeBackend: 'metal',
      gpuActive: true,
      config: {
        modelPath: '/mock/test-model.gguf',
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
      loadTimeMs: 42,
      loadedAt: new Date().toISOString(),
    };
  }

  setHandler(handler: CompleteHandler): void {
    this.handler = handler;
  }

  getLoadedState(): LoadedModelState | null {
    return this.loadedState;
  }

  isGenerating(): boolean {
    return this.generating;
  }

  async queryRuntimeBackends(): Promise<RuntimeBackendDevice[]> {
    return [];
  }

  async inspectModelInfo(): Promise<Record<string, unknown>> {
    return {};
  }

  async loadModel(_config: InferenceConfig): Promise<LoadedModelState> {
    return this.loadedState;
  }

  async loadWithProfile(_profile: ModelOptimizationProfile): Promise<LoadedModelState> {
    return this.loadedState;
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    this.completeCalls.push(request);
    this.generating = true;
    try {
      return await this.handler(request);
    } finally {
      this.generating = false;
    }
  }

  async stopGeneration(): Promise<void> {
    this.stopCalls += 1;
    this.generating = false;
  }

  async clearContext(): Promise<void> {}

  async runNativeBenchmark(): Promise<NativeBenchmarkOutput> {
    return {
      metricSource: 'measured',
      promptTokensPerSec: 100,
      generationTokensPerSec: 25,
      promptTimeMs: 50,
      generationTimeMs: 100,
      gpuLayers: 99,
      threads: 4,
    };
  }

  async unloadModel(): Promise<void> {}
  async dispose(): Promise<void> {}
}

function makeCompletionResponse(
  content: string,
  stoppedByUser = false,
): CompletionResponse {
  return {
    content,
    stoppedByUser,
    contextFull: false,
    timings: {
      metricSource: 'measured',
      cacheTokens: 0,
      promptTokens: 16,
      predictedTokens: content ? Math.max(1, content.split(/\s+/).length) : 0,
      promptMs: 30,
      predictedMs: 120,
      promptTokensPerSecond: 533.3,
      generationTokensPerSecond: 24.5,
    },
  };
}

async function setupStoreWithMockEngine(handler: CompleteHandler) {
  const db = new LocalDatabase(new InMemoryKeyValuePersistence());
  await db.init();
  const engine = new ControllableMockEngine(handler);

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
    liveTokensPerSec: null,
    lastError: null,
  });

  const conv = await useAppStore.getState().createConversation();
  return { db, engine, conv };
}

describe('Stage 8A Message Regeneration & Edit Regression Suite', () => {
  test('regenerating the latest response replaces only the latest assistant reply without duplicating user messages', async () => {
    let callIndex = 0;
    const { db, engine, conv } = await setupStoreWithMockEngine(async (req) => {
      callIndex += 1;
      const lastUser = req.messages[req.messages.length - 1]?.content ?? '';
      return makeCompletionResponse(`Reply #${callIndex} for: ${lastUser}`);
    });

    await useAppStore.getState().sendMessage('First question');
    await useAppStore.getState().sendMessage('Second question');

    const beforeRegen = useAppStore.getState().messages;
    expect(beforeRegen.map((m) => [m.role, m.content])).toEqual([
      ['user', 'First question'],
      ['assistant', 'Reply #1 for: First question'],
      ['user', 'Second question'],
      ['assistant', 'Reply #2 for: Second question'],
    ]);

    await useAppStore.getState().regenerateLastResponse();

    const afterRegen = useAppStore.getState().messages;
    expect(afterRegen.map((m) => [m.role, m.content])).toEqual([
      ['user', 'First question'],
      ['assistant', 'Reply #1 for: First question'],
      ['user', 'Second question'],
      ['assistant', 'Reply #3 for: Second question'],
    ]);
    expect(db.listMessages(conv.id).map((m) => [m.role, m.content])).toEqual(
      afterRegen.map((m) => [m.role, m.content]),
    );

    const regenPrompt = engine.completeCalls[2].messages.filter((m) => m.role !== 'system');
    expect(regenPrompt).toEqual([
      { role: 'user', content: 'First question' },
      { role: 'assistant', content: 'Reply #1 for: First question' },
      { role: 'user', content: 'Second question' },
    ]);
  });

  test('regenerating an older assistant response uses its associated user prompt and truncates subsequent turns', async () => {
    let callIndex = 0;
    const { db, engine, conv } = await setupStoreWithMockEngine(async (req) => {
      callIndex += 1;
      const lastUser = req.messages[req.messages.length - 1]?.content ?? '';
      return makeCompletionResponse(`Answer #${callIndex} -> ${lastUser}`);
    });

    await useAppStore.getState().sendMessage('Turn 1 prompt');
    await useAppStore.getState().sendMessage('Turn 2 prompt');
    await useAppStore.getState().sendMessage('Turn 3 prompt');

    const initialMessages = useAppStore.getState().messages;
    expect(initialMessages).toHaveLength(6);
    const secondAssistantId = initialMessages[3].id;
    expect(initialMessages[3].role).toBe('assistant');

    // Regenerate Turn 2's assistant reply (an older response, not Turn 3)
    await useAppStore.getState().regenerateLastResponse(secondAssistantId);

    const afterOlderRegen = useAppStore.getState().messages;
    expect(afterOlderRegen.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Turn 1 prompt'],
      ['assistant', 'Answer #1 -> Turn 1 prompt'],
      ['user', 'Turn 2 prompt'],
      ['assistant', 'Answer #4 -> Turn 2 prompt'],
    ]);
    expect(db.listMessages(conv.id).map((m) => [m.role, m.content])).toEqual(
      afterOlderRegen.map((m) => [m.role, m.content]),
    );

    // Engine must receive Turn 1 + Turn 2 prompt only (not Turn 3)
    const olderRegenPrompt = engine.completeCalls[3].messages.filter((m) => m.role !== 'system');
    expect(olderRegenPrompt).toEqual([
      { role: 'user', content: 'Turn 1 prompt' },
      { role: 'assistant', content: 'Answer #1 -> Turn 1 prompt' },
      { role: 'user', content: 'Turn 2 prompt' },
    ]);

    // Now regenerate Turn 1's assistant reply (the very first response)
    const firstAssistantId = afterOlderRegen[1].id;
    await useAppStore.getState().regenerateLastResponse(firstAssistantId);

    const afterFirstRegen = useAppStore.getState().messages;
    expect(afterFirstRegen.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Turn 1 prompt'],
      ['assistant', 'Answer #5 -> Turn 1 prompt'],
    ]);

    const firstRegenPrompt = engine.completeCalls[4].messages.filter((m) => m.role !== 'system');
    expect(firstRegenPrompt).toEqual([{ role: 'user', content: 'Turn 1 prompt' }]);
  });

  test('editing a user message and regenerating uses the edited content exactly once and preserves earlier history', async () => {
    let callIndex = 0;
    const { db, engine, conv } = await setupStoreWithMockEngine(async (req) => {
      callIndex += 1;
      const lastUser = req.messages[req.messages.length - 1]?.content ?? '';
      return makeCompletionResponse(`Response #${callIndex} to [${lastUser}]`);
    });

    await useAppStore.getState().sendMessage('Keep this first turn');
    await useAppStore.getState().sendMessage('Original second prompt');
    await useAppStore.getState().sendMessage('Third turn to be truncated');

    const secondUser = useAppStore.getState().messages[2];
    expect(secondUser.role).toBe('user');
    expect(secondUser.content).toBe('Original second prompt');

    await useAppStore
      .getState()
      .editMessageAndRegenerate(secondUser.id, 'Edited second prompt');

    const afterEdit = useAppStore.getState().messages;
    expect(afterEdit.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Keep this first turn'],
      ['assistant', 'Response #1 to [Keep this first turn]'],
      ['user', 'Edited second prompt'],
      ['assistant', 'Response #4 to [Edited second prompt]'],
    ]);
    // Verify edited user message preserved its ID and appears exactly once
    expect(afterEdit[2].id).toBe(secondUser.id);
    expect(afterEdit.filter((m) => m.content === 'Edited second prompt')).toHaveLength(1);
    expect(db.listMessages(conv.id).map((m) => [m.role, m.content])).toEqual(
      afterEdit.map((m) => [m.role, m.content]),
    );

    const editPrompt = engine.completeCalls[3].messages.filter((m) => m.role !== 'system');
    expect(editPrompt).toEqual([
      { role: 'user', content: 'Keep this first turn' },
      { role: 'assistant', content: 'Response #1 to [Keep this first turn]' },
      { role: 'user', content: 'Edited second prompt' },
    ]);
  });

  test('prevents duplicate user messages across repeated regenerations and edits', async () => {
    let callIndex = 0;
    const { db, conv } = await setupStoreWithMockEngine(async (req) => {
      callIndex += 1;
      const lastUser = req.messages[req.messages.length - 1]?.content ?? '';
      return makeCompletionResponse(`Gen #${callIndex}: ${lastUser}`);
    });

    await useAppStore.getState().sendMessage('Single prompt');
    await useAppStore.getState().regenerateLastResponse();
    await useAppStore.getState().regenerateLastResponse();
    await useAppStore.getState().regenerateLastResponse();

    let msgs = useAppStore.getState().messages;
    expect(msgs.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(msgs.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Single prompt'],
      ['assistant', 'Gen #4: Single prompt'],
    ]);

    const userId = msgs[0].id;
    await useAppStore.getState().editMessageAndRegenerate(userId, 'Refined prompt');
    await useAppStore.getState().regenerateLastResponse(useAppStore.getState().messages[1].id);

    msgs = useAppStore.getState().messages;
    expect(msgs.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(msgs.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Refined prompt'],
      ['assistant', 'Gen #6: Refined prompt'],
    ]);
    expect(db.listMessages(conv.id).filter((m) => m.role === 'user')).toHaveLength(1);
  });

  test('cancelling regeneration cleanly stops streaming without duplicating user messages', async () => {
    const { db, engine, conv } = await setupStoreWithMockEngine(async () =>
      makeCompletionResponse('Initial full answer'),
    );

    await useAppStore.getState().sendMessage('Explain Metal KV cache');

    // Case 1: Cancel mid-stream with partial output
    let resolvePartial!: (res: CompletionResponse) => void;
    let notifyPartialStarted!: () => void;
    const partialStarted = new Promise<void>((resolve) => {
      notifyPartialStarted = resolve;
    });
    engine.setHandler(async (req) => {
      req.onToken?.({
        token: 'Partial',
        accumulatedText: 'Partial',
        tokensGeneratedSoFar: 1,
        elapsedMs: 40,
        liveTokensPerSecond: 25,
      });
      notifyPartialStarted();
      return new Promise<CompletionResponse>((resolve) => {
        resolvePartial = resolve;
      });
    });

    const regenPromise = useAppStore.getState().regenerateLastResponse();
    await partialStarted;
    expect(useAppStore.getState().isGenerating).toBe(true);
    expect(useAppStore.getState().streamingText).toBe('Partial');

    await useAppStore.getState().stopGeneration();
    expect(engine.stopCalls).toBe(1);
    resolvePartial(makeCompletionResponse('Partial', true));
    await regenPromise;

    const afterPartialCancel = useAppStore.getState();
    expect(afterPartialCancel.isGenerating).toBe(false);
    expect(afterPartialCancel.streamingText).toBe('');
    expect(afterPartialCancel.lastError).toBeNull();
    expect(afterPartialCancel.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Explain Metal KV cache'],
      ['assistant', 'Partial'],
    ]);

    // Case 2: Cancel before any token is produced (empty content)
    let resolveEmpty!: (res: CompletionResponse) => void;
    let notifyEmptyStarted!: () => void;
    const emptyStarted = new Promise<void>((resolve) => {
      notifyEmptyStarted = resolve;
    });
    engine.setHandler(async () => {
      notifyEmptyStarted();
      return new Promise<CompletionResponse>((resolve) => {
        resolveEmpty = resolve;
      });
    });

    const regenEmptyPromise = useAppStore.getState().regenerateLastResponse();
    await emptyStarted;
    await useAppStore.getState().stopGeneration();
    resolveEmpty(makeCompletionResponse('', true));
    await regenEmptyPromise;

    const afterEmptyCancel = useAppStore.getState();
    expect(afterEmptyCancel.isGenerating).toBe(false);
    expect(afterEmptyCancel.streamingText).toBe('');
    expect(afterEmptyCancel.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Explain Metal KV cache'],
    ]);
    expect(db.listMessages(conv.id).map((m) => [m.role, m.content])).toEqual([
      ['user', 'Explain Metal KV cache'],
    ]);
  });

  test('handling failed regeneration preserves conversation history and user prompt without duplication', async () => {
    let callIndex = 0;
    const { db, engine, conv } = await setupStoreWithMockEngine(async (req) => {
      callIndex += 1;
      const lastUser = req.messages[req.messages.length - 1]?.content ?? '';
      return makeCompletionResponse(`OK #${callIndex}: ${lastUser}`);
    });

    await useAppStore.getState().sendMessage('Turn one');
    await useAppStore.getState().sendMessage('Turn two');

    const secondAssistantId = useAppStore.getState().messages[3].id;

    // Force inference failure on regeneration
    engine.setHandler(async () => {
      throw new Error('Metal allocation failed during decode');
    });

    await useAppStore.getState().regenerateLastResponse(secondAssistantId);

    const afterFailure = useAppStore.getState();
    expect(afterFailure.isGenerating).toBe(false);
    expect(afterFailure.streamingText).toBe('');
    expect(afterFailure.lastError).toBe('Metal allocation failed during decode');
    expect(afterFailure.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Turn one'],
      ['assistant', 'OK #1: Turn one'],
      ['user', 'Turn two'],
    ]);
    expect(db.listMessages(conv.id).map((m) => [m.role, m.content])).toEqual([
      ['user', 'Turn one'],
      ['assistant', 'OK #1: Turn one'],
      ['user', 'Turn two'],
    ]);

    // Subsequent retry recovers cleanly without duplicating "Turn two"
    engine.setHandler(async () => makeCompletionResponse('Recovered reply for Turn two'));
    await useAppStore.getState().regenerateLastResponse();

    const afterRecovery = useAppStore.getState();
    expect(afterRecovery.lastError).toBeNull();
    expect(afterRecovery.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Turn one'],
      ['assistant', 'OK #1: Turn one'],
      ['user', 'Turn two'],
      ['assistant', 'Recovered reply for Turn two'],
    ]);
  });
});
