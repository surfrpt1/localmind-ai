import React from 'react';
import { Clipboard, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ThemePalette } from '../theme/tokens';

interface MarkdownRendererProps {
  content: string;
  theme: ThemePalette;
}

interface ContentBlock {
  type: 'text' | 'code';
  language?: string;
  body: string;
}

function parseMarkdownBlocks(raw: string): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({ type: 'text', body: raw.slice(lastIndex, match.index).trim() });
    }
    blocks.push({
      type: 'code',
      language: match[1] || 'code',
      body: match[2].replace(/\n$/, ''),
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < raw.length) {
    const tail = raw.slice(lastIndex).trim();
    if (tail) blocks.push({ type: 'text', body: tail });
  }
  return blocks.length > 0 ? blocks : [{ type: 'text', body: raw }];
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, theme }) => {
  const blocks = parseMarkdownBlocks(content);
  return (
    <View>
      {blocks.map((block, idx) =>
        block.type === 'code' ? (
          <View key={idx} style={[styles.codeBox, { backgroundColor: theme.codeBg }]}>
            <View style={styles.codeHeader}>
              <Text style={styles.codeLang}>{block.language}</Text>
              <TouchableOpacity onPress={() => Clipboard.setString(block.body)}>
                <Text style={[styles.copyLink, { color: theme.accent }]}>Copy Code</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.codeText} selectable>
              {block.body}
            </Text>
          </View>
        ) : (
          <Text key={idx} style={[styles.prose, { color: theme.textPrimary }]} selectable>
            {block.body}
          </Text>
        ),
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  prose: {
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 6,
  },
  codeBox: {
    borderRadius: 10,
    padding: 12,
    marginVertical: 6,
  },
  codeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  codeLang: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  copyLink: {
    fontSize: 11,
    fontWeight: '700',
  },
  codeText: {
    color: '#E2E8F0',
    fontFamily: 'monospace',
    fontSize: 13,
    lineHeight: 19,
  },
});
