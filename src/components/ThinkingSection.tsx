import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ThemePalette } from '../theme/tokens';

export interface ThinkingSectionProps {
  reasoning: string;
  isStreaming?: boolean;
  theme: ThemePalette;
  defaultExpanded?: boolean;
}

/**
 * Compact, collapsible "Thinking" section rendered above the assistant's final answer
 * strictly when the model provides reasoning content. Defaults to collapsed so
 * intermediate reasoning never crowds the conversation.
 */
export const ThinkingSection: React.FC<ThinkingSectionProps> = ({
  reasoning,
  isStreaming = false,
  theme,
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const trimmed = reasoning.trim();

  if (!trimmed && !isStreaming) {
    return null;
  }

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.surfaceElevated,
          borderColor: theme.borderSubtle,
        },
      ]}
    >
      <TouchableOpacity
        onPress={() => setExpanded((prev) => !prev)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={isStreaming ? 'Toggle active thinking section' : 'Toggle thinking section'}
        style={styles.header}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      >
        <View style={styles.headerLeft}>
          <Text style={[styles.chevron, { color: theme.textMuted }]}>
            {expanded ? '▾' : '▸'}
          </Text>
          <Text style={[styles.label, { color: theme.textSecondary }]}>
            {isStreaming ? 'Thinking…' : 'Thinking'}
          </Text>
        </View>
        <Text style={[styles.hint, { color: theme.textMuted }]}>
          {expanded ? 'Hide' : 'Show'}
        </Text>
      </TouchableOpacity>

      {expanded && trimmed.length > 0 && (
        <View style={[styles.body, { borderTopColor: theme.borderSubtle }]}>
          <Text style={[styles.reasoningText, { color: theme.textSecondary }]} selectable>
            {trimmed}
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderRadius: 10,
    marginBottom: 12,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 11,
    paddingVertical: 8,
    minHeight: 34,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chevron: {
    fontSize: 12,
    fontWeight: '700',
    width: 12,
    textAlign: 'center',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  hint: {
    fontSize: 11,
    fontWeight: '600',
  },
  body: {
    borderTopWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  reasoningText: {
    fontSize: 13,
    lineHeight: 19,
  },
});
