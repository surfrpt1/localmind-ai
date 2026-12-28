import React, { useState } from 'react';
import {
  Clipboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ThemePalette } from '../theme/tokens';
import {
  InlineSegment,
  MarkdownBlock,
  parseInlineSegments,
  parseMarkdownBlocks,
} from './markdownParser';

export type { InlineSegment, MarkdownBlock };
export { parseInlineSegments, parseMarkdownBlocks };

interface MarkdownRendererProps {
  content: string;
  theme: ThemePalette;
  textColor?: string;
}

const MONO_FONT = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

const CodeBlockView: React.FC<{
  language: string;
  body: string;
  theme: ThemePalette;
}> = ({ language, body, theme }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    Clipboard.setString(body);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <View style={[styles.codeBox, { backgroundColor: theme.codeBg, borderColor: theme.border }]}>
      <View style={[styles.codeHeader, { backgroundColor: theme.codeHeaderBg }]}>
        <Text style={styles.codeLang}>{language}</Text>
        <TouchableOpacity
          onPress={handleCopy}
          hitSlop={{ top: 8, bottom: 8, left: 10, right: 10 }}
          style={[
            styles.copyPill,
            { backgroundColor: copied ? theme.successSoft : 'rgba(255,255,255,0.08)' },
          ]}
        >
          <Text style={[styles.copyLink, { color: copied ? theme.success : theme.accent }]}>
            {copied ? 'Copied' : 'Copy Code'}
          </Text>
        </TouchableOpacity>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Text style={styles.codeText} selectable>
          {body}
        </Text>
      </ScrollView>
    </View>
  );
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  theme,
  textColor,
}) => {
  const blocks = parseMarkdownBlocks(content);
  const resolvedTextColor = textColor ?? theme.textPrimary;

  const renderInline = (text: string) =>
    parseInlineSegments(text).map((seg, i) => {
      if (seg.type === 'bold') {
        return (
          <Text key={i} style={{ fontWeight: '700', color: resolvedTextColor }}>
            {seg.text}
          </Text>
        );
      }
      if (seg.type === 'italic') {
        return (
          <Text key={i} style={{ fontStyle: 'italic', color: resolvedTextColor }}>
            {seg.text}
          </Text>
        );
      }
      if (seg.type === 'code') {
        return (
          <Text
            key={i}
            style={[
              styles.inlineCode,
              {
                backgroundColor: theme.inlineCodeBg,
                color: theme.accent,
              },
            ]}
          >
            {` ${seg.text} `}
          </Text>
        );
      }
      return <Text key={i}>{seg.text}</Text>;
    });

  return (
    <View>
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'code':
            return (
              <CodeBlockView
                key={idx}
                language={block.language}
                body={block.body}
                theme={theme}
              />
            );
          case 'heading': {
            const headingStyle =
              block.level === 1
                ? styles.h1
                : block.level === 2
                  ? styles.h2
                  : styles.h3;
            return (
              <Text key={idx} style={[headingStyle, { color: resolvedTextColor }]} selectable>
                {renderInline(block.body)}
              </Text>
            );
          }
          case 'list_item':
            return (
              <View key={idx} style={styles.listRow}>
                <Text style={[styles.listMarker, { color: theme.accent }]}>{block.marker}</Text>
                <Text style={[styles.prose, styles.listBody, { color: resolvedTextColor }]} selectable>
                  {renderInline(block.body)}
                </Text>
              </View>
            );
          case 'blockquote':
            return (
              <View
                key={idx}
                style={[
                  styles.quoteBox,
                  { borderLeftColor: theme.accent, backgroundColor: theme.surfaceElevated },
                ]}
              >
                <Text style={[styles.quoteText, { color: theme.textSecondary }]} selectable>
                  {renderInline(block.body)}
                </Text>
              </View>
            );
          case 'paragraph':
          default:
            return (
              <Text key={idx} style={[styles.prose, { color: resolvedTextColor }]} selectable>
                {renderInline(block.body)}
              </Text>
            );
        }
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  prose: {
    fontSize: 15,
    lineHeight: 23,
    marginBottom: 6,
  },
  h1: {
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 26,
    marginTop: 6,
    marginBottom: 6,
  },
  h2: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 24,
    marginTop: 6,
    marginBottom: 4,
  },
  h3: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 22,
    marginTop: 4,
    marginBottom: 4,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 4,
    paddingLeft: 2,
  },
  listMarker: {
    fontSize: 14,
    fontWeight: '700',
    marginRight: 8,
    lineHeight: 23,
    minWidth: 16,
  },
  listBody: {
    flex: 1,
    marginBottom: 0,
  },
  quoteBox: {
    borderLeftWidth: 3,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginVertical: 5,
  },
  quoteText: {
    fontSize: 14,
    lineHeight: 21,
    fontStyle: 'italic',
  },
  inlineCode: {
    fontFamily: MONO_FONT,
    fontSize: 13,
    borderRadius: 4,
  },
  codeBox: {
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    marginVertical: 8,
  },
  codeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  codeLang: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  copyPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  copyLink: {
    fontSize: 11,
    fontWeight: '700',
  },
  codeText: {
    color: '#E2E8F0',
    fontFamily: MONO_FONT,
    fontSize: 13,
    lineHeight: 20,
    padding: 12,
  },
});
