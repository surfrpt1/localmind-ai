import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ThemePalette } from '../theme/tokens';

export interface ThinkingSectionProps {
  /** Accepted for interface compatibility; private reasoning text is intentionally never displayed. */
  reasoning?: string;
  isStreaming?: boolean;
  theme: ThemePalette;
  defaultExpanded?: boolean;
}

/**
 * Privacy-safe generation status indicator.
 * Hidden model reasoning / chain-of-thought text is never rendered or exposed in the UI;
 * only a generic "Thinking…" status pill is shown while the model is actively reasoning.
 */
export const ThinkingSection: React.FC<ThinkingSectionProps> = ({
  isStreaming = false,
  theme,
}) => {
  if (!isStreaming) {
    return null;
  }

  return (
    <View
      accessibilityRole="text"
      accessibilityLabel="Thinking"
      style={[
        styles.container,
        {
          backgroundColor: theme.surfaceElevated,
          borderColor: theme.borderSubtle,
        },
      ]}
    >
      <ActivityIndicator size="small" color={theme.accent} />
      <Text style={[styles.label, { color: theme.textSecondary }]}>Thinking…</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
    marginBottom: 10,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
});
