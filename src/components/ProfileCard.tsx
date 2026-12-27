import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { formatBytes, ThemePalette } from '../theme/tokens';
import { ModelOptimizationProfile } from '../types';

interface ProfileCardProps {
  profile: ModelOptimizationProfile;
  onSelect: () => void;
  theme: ThemePalette;
}

export const ProfileCard: React.FC<ProfileCardProps> = ({ profile, onSelect, theme }) => {
  const riskColor =
    profile.stabilityRisk === 'LOW'
      ? theme.success
      : profile.stabilityRisk === 'MODERATE'
        ? theme.warning
        : theme.danger;

  return (
    <TouchableOpacity
      onPress={onSelect}
      style={[
        styles.card,
        {
          backgroundColor: theme.surface,
          borderColor: profile.recommended ? theme.accent : theme.border,
          borderWidth: profile.recommended ? 2 : 1,
        },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>
          {profile.label} {profile.recommended ? '· Recommended' : ''}
        </Text>
        <Text style={[styles.risk, { color: riskColor }]}>Risk: {profile.stabilityRisk}</Text>
      </View>

      <Text style={[styles.rationale, { color: theme.textSecondary }]}>{profile.rationale}</Text>

      <View style={styles.grid}>
        <Text style={[styles.row, { color: theme.textSecondary }]}>
          Size: {formatBytes(profile.modelSizeBytes)} ({profile.quantization})
        </Text>
        <Text style={[styles.row, { color: theme.textSecondary }]}>
          Est. RAM (Theoretical): {formatBytes(profile.memoryEstimate.totalModelFootprintBytes)}
        </Text>
        <Text style={[styles.row, { color: theme.textSecondary }]}>
          KV Cache (Theoretical): {formatBytes(profile.memoryEstimate.kvCacheBytes)} ({profile.kvCacheTypeK})
        </Text>
        <Text style={[styles.row, { color: theme.textSecondary }]}>
          Context: {profile.contextLength} tokens · GPU Offload: {profile.gpuLayers}/{profile.totalLayers} ({profile.gpuOffloadPercent}%)
        </Text>
        <Text style={[styles.row, { color: theme.textSecondary }]}>
          Backend: {profile.backend} · Category: {profile.expectedPerformanceCategory}
        </Text>
      </View>

      {profile.warnings.map((w, idx) => (
        <Text key={idx} style={[styles.warning, { color: theme.warning }]}>
          Warning: {w}
        </Text>
      ))}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  risk: {
    fontSize: 12,
    fontWeight: '700',
  },
  rationale: {
    fontSize: 13,
    marginTop: 6,
    marginBottom: 8,
  },
  grid: {
    gap: 4,
  },
  row: {
    fontSize: 12,
  },
  warning: {
    fontSize: 12,
    marginTop: 6,
    fontWeight: '600',
  },
});
