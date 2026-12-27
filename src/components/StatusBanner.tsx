import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LoadedModelState } from '../inference/InferenceEngine';
import { formatBytes, ThemePalette } from '../theme/tokens';
import { InstalledModel } from '../types';

interface StatusBannerProps {
  loadedModel: LoadedModelState | null;
  modelMeta: InstalledModel | null;
  liveTokensPerSec: number | null;
  availableRamBytes: number | null;
  theme: ThemePalette;
}

export const StatusBanner: React.FC<StatusBannerProps> = ({
  loadedModel,
  modelMeta,
  liveTokensPerSec,
  availableRamBytes,
  theme,
}) => {
  if (!loadedModel || !modelMeta) {
    return (
      <View style={[styles.bar, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
        <Text style={[styles.inactiveText, { color: theme.textMuted }]}>
          No model loaded — open Models to import or load a local GGUF model (100% offline).
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.bar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text style={[styles.title, { color: theme.textPrimary }]} numberOfLines={1}>
        {modelMeta.name} · {modelMeta.quantization}
      </Text>
      <Text style={[styles.meta, { color: theme.textSecondary }]}>
        Backend: {loadedModel.activeBackend} · Ctx: {loadedModel.config.contextLength} ·{' '}
        {liveTokensPerSec !== null ? `${liveTokensPerSec} tok/s (Measured)` : 'Ready'} ·{' '}
        {availableRamBytes !== null ? `Free RAM: ${formatBytes(availableRamBytes)}` : 'RAM: OS-managed'}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
  },
  meta: {
    fontSize: 12,
    marginTop: 2,
  },
  inactiveText: {
    fontSize: 13,
  },
});
