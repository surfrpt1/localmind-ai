import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ThemePalette } from '../theme/tokens';

interface MetricBadgeProps {
  label: string;
  value: string;
  source?: 'measured' | 'theoretical';
  theme: ThemePalette;
}

export const MetricBadge: React.FC<MetricBadgeProps> = ({ label, value, source, theme }) => {
  return (
    <View style={[styles.badge, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
      <Text style={[styles.label, { color: theme.textMuted }]}>
        {label}
        {source ? ` (${source === 'measured' ? 'Measured' : 'Est.'})` : ''}
      </Text>
      <Text style={[styles.value, { color: theme.textPrimary }]}>{value}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginRight: 8,
    marginBottom: 8,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
  },
  value: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
});
