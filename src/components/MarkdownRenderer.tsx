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
        <Text style={styles.codeLang} numberOfLines={1}>
          {language}
        </Text>
        <TouchableOpacity
          onPress={handleCopy}
          hitSlop={{ top: 8, bottom: 8, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Copy code block"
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
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator
        contentContainerStyle={styles.codeScrollContent}
      >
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

  if (blocks.length === 0) {
    return null;
  }

  const renderSegments = (segments: InlineSegment[], keyPrefix = ''): React.ReactNode[] =>
    segments.map((seg, i) => {
      const key = `${keyPrefix}${i}`;
      if (seg.type === 'bold') {
        return (
          <Text key={key} style={{ fontWeight: '700', color: resolvedTextColor }}>
            {seg.children ? renderSegments(seg.children, `${key}-b`) : seg.text}
          </Text>
        );
      }
      if (seg.type === 'italic') {
        return (
          <Text key={key} style={{ fontStyle: 'italic', color: resolvedTextColor }}>
            {seg.children ? renderSegments(seg.children, `${key}-i`) : seg.text}
          </Text>
        );
      }
      if (seg.type === 'code') {
        return (
          <Text
            key={key}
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
      return <Text key={key}>{seg.text}</Text>;
    });

  const renderInline = (text: string) => renderSegments(parseInlineSegments(text));

  return (
    <View style={styles.container}>
      {blocks.map((block, idx) => {
        const isLast = idx === blocks.length - 1;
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
              <Text
                key={idx}
                style={[headingStyle, idx === 0 && styles.firstBlock, { color: resolvedTextColor }]}
                selectable
              >
                {renderInline(block.body)}
              </Text>
            );
          }
          case 'list_item':
            return (
              <View key={idx} style={[styles.listRow, isLast && styles.lastBlock]}>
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
                  isLast && styles.lastBlock,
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
              <Text
                key={idx}
                style={[styles.prose, isLast && styles.lastBlock, { color: resolvedTextColor }]}
                selectable
              >
                {renderInline(block.body)}
              </Text>
            );
        }
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    flexShrink: 1,
  },
  firstBlock: {
    marginTop: 0,
  },
  lastBlock: {
    marginBottom: 0,
  },
  prose: {
    fontSize: 15,
    lineHeight: 24,
    marginBottom: 10,
  },
  h1: {
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 27,
    marginTop: 14,
    marginBottom: 8,
  },
  h2: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 25,
    marginTop: 12,
    marginBottom: 6,
  },
  h3: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 23,
    marginTop: 10,
    marginBottom: 5,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 6,
    paddingLeft: 2,
  },
  listMarker: {
    fontSize: 14,
    fontWeight: '700',
    marginRight: 8,
    lineHeight: 24,
    minWidth: 18,
  },
  listBody: {
    flex: 1,
    flexShrink: 1,
    marginBottom: 0,
  },
  quoteBox: {
    borderLeftWidth: 3,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginVertical: 8,
  },
  quoteText: {
    fontSize: 14,
    lineHeight: 22,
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
    marginVertical: 10,
    width: '100%',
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
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    minHeight: 26,
    justifyContent: 'center',
  },
  copyLink: {
    fontSize: 11,
    fontWeight: '700',
  },
  codeScrollContent: {
    flexGrow: 1,
  },
  codeText: {
    color: '#E2E8F0',
    fontFamily: MONO_FONT,
    fontSize: 13,
    lineHeight: 20,
    padding: 12,
  },
});
