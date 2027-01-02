import * as fs from 'fs';
import * as path from 'path';
import { parseMarkdownBlocks } from '../src/components/markdownParser';
import { computeResponsiveMetrics } from '../src/theme/responsiveMetrics';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Stage 8A — iPad Chat Layout, Unified Cards, Scroll & Reasoning Privacy', () => {
  test('iPad landscape drawer leaves generous readable chat width alongside the 82px nav rail', () => {
    const ipadLandscape = computeResponsiveMetrics(1180, 820);
    expect(ipadLandscape.showPersistentSidebar).toBe(true);
    expect(ipadLandscape.sidebarWidth).toBe(244);
    const remainingChatWidth = ipadLandscape.width - 82 - ipadLandscape.sidebarWidth;
    expect(remainingChatWidth).toBeGreaterThanOrEqual(850);
    expect(ipadLandscape.horizontalPadding).toBe(24);
    expect(ipadLandscape.contentMaxWidth).toBe(860);

    const largeTablet = computeResponsiveMetrics(1366, 1024);
    expect(largeTablet.sidebarWidth).toBe(260);
    expect(largeTablet.width - 82 - largeTablet.sidebarWidth).toBeGreaterThanOrEqual(1000);
  });

  test('iPad portrait and phones use overlay drawer without shrinking the chat viewport', () => {
    for (const [w, h, expectedPad] of [
      [820, 1180, 24],
      [390, 844, 16],
      [360, 740, 12],
    ] as const) {
      const m = computeResponsiveMetrics(w, h);
      expect(m.showPersistentSidebar).toBe(false);
      expect(m.sidebarWidth).toBe(0);
      expect(m.horizontalPadding).toBe(expectedPad);
    }
  });

  test('ChatScreen unifies streaming and completed assistant messages in the same card helper', () => {
    const chatSrc = readRepoFile('src/screens/ChatScreen.tsx');
    expect(chatSrc).toContain('const renderAssistantCard =');
    expect(chatSrc).toContain('renderAssistantCard({');
    expect(chatSrc).toContain("key: 'streaming-assistant-card'");
    // No actions shown while streaming
    expect(chatSrc).toContain('!options.streaming && options.completedMessage');
    // FlatList must NOT shrink-wrap/center cells with alignItems: 'center'
    const listContentMatch = chatSrc.match(/listContent:\s*\{[\s\S]*?\}/);
    expect(listContentMatch).not.toBeNull();
    expect(listContentMatch![0]).not.toContain("alignItems: 'center'");
    expect(listContentMatch![0]).toContain('paddingBottom: 24');
    // Consistent message slot + full-width assistant bubble
    expect(chatSrc).toContain("alignSelf: 'center'");
    expect(chatSrc).toContain('styles.assistantBubble');
  });

  test('ChatScreen guards auto-scroll while streaming so users can scroll up freely', () => {
    const chatSrc = readRepoFile('src/screens/ChatScreen.tsx');
    expect(chatSrc).toContain('SCROLL_NEAR_BOTTOM_THRESHOLD');
    expect(chatSrc).toContain('isNearBottomRef');
    expect(chatSrc).toContain('onScroll={handleScroll}');
    expect(chatSrc).toContain('if (isGenerating && isNearBottomRef.current)');
    expect(chatSrc).toContain('KeyboardAvoidingView');
  });

  test('ThinkingSection and ChatScreen never expose hidden reasoning or chain-of-thought text', () => {
    const thinkingSrc = readRepoFile('src/components/ThinkingSection.tsx');
    expect(thinkingSrc).not.toContain('{trimmed}');
    expect(thinkingSrc).not.toContain('{reasoning}');
    expect(thinkingSrc).not.toContain('Show');
    expect(thinkingSrc).toContain('Thinking…');

    const chatSrc = readRepoFile('src/screens/ChatScreen.tsx');
    expect(chatSrc).not.toContain('item.reasoningContent');
    expect(chatSrc).not.toContain('streamingReasoning');
    expect(chatSrc).toContain("isStreamingThinking");
    expect(chatSrc).toContain("'Thinking…'");
    expect(chatSrc).toContain("'Generating…'");
    expect(chatSrc).toContain("'Analyzing image…'");
  });

  test('ConversationDrawer supports docked collapse control and overlay close button', () => {
    const drawerSrc = readRepoFile('src/components/ConversationDrawer.tsx');
    expect(drawerSrc).toContain('Collapse conversation sidebar');
    expect(drawerSrc).toContain('Close conversation drawer');
    expect(drawerSrc).toContain('flexShrink: 0');
    expect(drawerSrc).toContain('Math.min(280, Math.round(props.width * 0.78))');

    const chatSrc = readRepoFile('src/screens/ChatScreen.tsx');
    expect(chatSrc).toContain('handleToggleHistory');
    expect(chatSrc).toContain('handleCloseDrawer');
    expect(chatSrc).toContain('setSidebarCollapsed');
    expect(chatSrc).toContain('setDrawerOpen');
  });

  test('ChatComposer aligns horizontal padding with message list and supports multiline growth', () => {
    const composerSrc = readRepoFile('src/components/ChatComposer.tsx');
    expect(composerSrc).toContain('horizontalPadding = 16');
    expect(composerSrc).toContain('paddingHorizontal: horizontalPadding');
    expect(composerSrc).toContain('flexShrink: 0');
    expect(composerSrc).toContain('multiline');
    expect(composerSrc).toContain('maxHeight: 132');

    const chatSrc = readRepoFile('src/screens/ChatScreen.tsx');
    expect(chatSrc).toContain('horizontalPadding={horizontalPadding}');
  });

  test('Long Markdown responses with headings, lists, and code blocks parse cleanly', () => {
    const longReply = [
      '# Local Issues Overview',
      'Local issues shape daily life in every community.',
      '## Key Categories',
      '- **Environmental:** Water conservation and waste management.',
      '- **Economic:** Supporting small businesses and *local* jobs.',
      '```ts',
      'export const summarize = (items: string[]) => items.join(", ");',
      '```',
      '1. Identify top civic priorities.',
      '2. Track progress transparently.',
    ].join('\n\n');

    const blocks = parseMarkdownBlocks(longReply);
    expect(blocks.some((b) => b.type === 'heading')).toBe(true);
    expect(blocks.some((b) => b.type === 'list_item')).toBe(true);
    expect(blocks.some((b) => b.type === 'code')).toBe(true);
    expect(blocks.filter((b) => b.type === 'paragraph').length).toBeGreaterThanOrEqual(1);
  });
});
