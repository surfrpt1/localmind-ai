import { parseInlineSegments, parseMarkdownBlocks } from '../src/components/markdownParser';
import { getModelCapabilitySummary } from '../src/models/ModelCapabilities';
import { computeResponsiveMetrics } from '../src/theme/responsiveMetrics';
import { DeviceProfile, InstalledModel } from '../src/types';

const GIB = 1024 ** 3;

const ipadAir5Profile: DeviceProfile = {
  profileId: 'ios-ipad-air-5-m1',
  collectedAt: '2026-12-28T00:00:00.000Z',
  platform: 'ios',
  osVersion: '18.2',
  manufacturer: 'Apple',
  deviceModel: 'iPad Air (5th generation)',
  deviceId: 'iPad13,16',
  chipset: 'Apple M1',
  cpuArchitecture: 'arm64',
  cpuCoreCount: 8,
  cpuCapabilities: ['arm64', 'neon'],
  gpuName: 'Apple M1 GPU',
  totalRamBytes: 8 * GIB,
  availableRamBytes: 5.5 * GIB,
  runtimeMemoryLimitBytes: 5.2 * GIB,
  availableStorageBytes: 120 * GIB,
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
      deviceName: 'Apple M1 GPU',
      maxMemoryBytes: 6 * GIB,
    },
  ],
  recommendedBackend: 'metal',
};

const smallQwenModel: InstalledModel = {
  id: 'qwen-3b-q4',
  name: 'Qwen2.5 3B Instruct',
  family: 'qwen2',
  filePath: '/models/qwen2.5-3b-instruct-q4_k_m.gguf',
  fileSizeBytes: Math.round(1.93 * GIB),
  quantization: 'Q4_K_M',
  source: 'local_import',
  importedAt: '2026-12-28T00:00:00.000Z',
  metadata: {
    version: 3,
    tensorCount: 300,
    architecture: 'qwen2',
    modelName: 'Qwen2.5 3B Instruct',
    fileSizeBytes: Math.round(1.93 * GIB),
    quantization: 'Q4_K_M',
    layerCount: 36,
    embeddingLength: 2048,
    attentionHeadCount: 16,
    attentionHeadCountKv: 2,
    maxContextLength: 32768,
    isSupportedByRuntime: true,
    compatibilityNotes: [],
  },
};

const huge14bModel: InstalledModel = {
  ...smallQwenModel,
  id: 'qwen-14b-q8',
  name: 'Qwen2.5 14B Q8_0',
  fileSizeBytes: Math.round(14.6 * GIB),
  quantization: 'Q8_0',
  metadata: {
    ...smallQwenModel.metadata,
    modelName: 'Qwen2.5 14B Q8_0',
    fileSizeBytes: Math.round(14.6 * GIB),
    quantization: 'Q8_0',
    layerCount: 48,
    embeddingLength: 5120,
    attentionHeadCount: 40,
    attentionHeadCountKv: 8,
  },
};

describe('Stage 8A — Mobile-First UI, Markdown, Responsive & Model Capabilities', () => {
  test('computeResponsiveMetrics adapts cleanly across phones, iPad Air 5 portrait/landscape, and large tablets', () => {
    const smallAndroid = computeResponsiveMetrics(360, 740);
    expect(smallAndroid.sizeClass).toBe('compact_phone');
    expect(smallAndroid.isCompactPhone).toBe(true);
    expect(smallAndroid.isTablet).toBe(false);
    expect(smallAndroid.showPersistentSidebar).toBe(false);
    expect(smallAndroid.columns).toBe(1);

    const iphone = computeResponsiveMetrics(390, 844);
    expect(iphone.sizeClass).toBe('phone');
    expect(iphone.isCompactPhone).toBe(false);
    expect(iphone.showPersistentSidebar).toBe(false);

    const largeAndroid = computeResponsiveMetrics(430, 932);
    expect(largeAndroid.sizeClass).toBe('phone');
    expect(largeAndroid.isTablet).toBe(false);

    const ipadPortrait = computeResponsiveMetrics(820, 1180);
    expect(ipadPortrait.sizeClass).toBe('tablet_portrait');
    expect(ipadPortrait.isTablet).toBe(true);
    expect(ipadPortrait.isLandscape).toBe(false);
    expect(ipadPortrait.showPersistentSidebar).toBe(false);

    const ipadLandscape = computeResponsiveMetrics(1180, 820);
    expect(ipadLandscape.sizeClass).toBe('tablet_landscape');
    expect(ipadLandscape.isTablet).toBe(true);
    expect(ipadLandscape.isLandscape).toBe(true);
    expect(ipadLandscape.showPersistentSidebar).toBe(true);
    expect(ipadLandscape.sidebarWidth).toBeGreaterThan(240);
  });

  test('parseMarkdownBlocks handles headings, lists, blockquotes, fenced code, and unclosed streaming fences', () => {
    const sample = [
      '# Release Notes',
      '## Highlights',
      '- Fast **offline** inference',
      '1. Pick a `GGUF` file',
      '> Runs privately on device',
      '```ts',
      'const x = 42;',
      '```',
      '```python',
      'print("streaming...")',
    ].join('\n');

    const blocks = parseMarkdownBlocks(sample);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'heading',
      'list_item',
      'list_item',
      'blockquote',
      'code',
      'code',
    ]);
    expect(blocks[0]).toEqual({ type: 'heading', level: 1, body: 'Release Notes' });
    expect(blocks[5]).toEqual({ type: 'code', language: 'ts', body: 'const x = 42;' });
    expect(blocks[6]).toEqual({
      type: 'code',
      language: 'python',
      body: 'print("streaming...")',
    });
  });

  test('parseInlineSegments extracts bold, italic, and inline code accurately', () => {
    const segments = parseInlineSegments('Use **Metal** with *zero* `cloud` calls.');
    expect(segments).toEqual([
      { type: 'text', text: 'Use ' },
      { type: 'bold', text: 'Metal' },
      { type: 'text', text: ' with ' },
      { type: 'italic', text: 'zero' },
      { type: 'text', text: ' ' },
      { type: 'code', text: 'cloud' },
      { type: 'text', text: ' calls.' },
    ]);
  });

  test('getModelCapabilitySummary reports honest Text capability, GGUF format, and accurate compatibility', () => {
    const compat = getModelCapabilitySummary(smallQwenModel, ipadAir5Profile);
    expect(compat.formatLabel).toBe('GGUF v3');
    expect(compat.capabilities).toEqual(['Text']);
    expect(compat.compatibilityStatus).toBe('COMPATIBLE');
    expect(compat.estimatedRamBytes).not.toBeNull();
    expect(compat.estimatedRamBytes!).toBeGreaterThan(smallQwenModel.fileSizeBytes);

    const oversized = getModelCapabilitySummary(huge14bModel, ipadAir5Profile);
    expect(oversized.compatibilityStatus).toBe('INCOMPATIBLE');
    expect(oversized.stabilityRisk).toBe('UNSAFE');

    const unsupportedArch: InstalledModel = {
      ...smallQwenModel,
      id: 'unsupported',
      metadata: {
        ...smallQwenModel.metadata,
        architecture: 'unknown_arch',
        isSupportedByRuntime: false,
      },
    };
    const unsupportedSummary = getModelCapabilitySummary(unsupportedArch, ipadAir5Profile);
    expect(unsupportedSummary.compatibilityStatus).toBe('INCOMPATIBLE');
    expect(unsupportedSummary.compatibilityLabel).toBe('Unsupported Architecture');
  });
});
