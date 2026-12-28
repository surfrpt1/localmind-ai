import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LoadedModelState } from '../inference/InferenceEngine';
import { getModelCapabilitySummary } from '../models/ModelCapabilities';
import { formatBytes, ThemePalette } from '../theme/tokens';
import { DeviceProfile, InstalledModel, OptimizationTier } from '../types';

export interface ModelSwitcherModalProps {
  visible: boolean;
  installedModels: InstalledModel[];
  loadedModel: LoadedModelState | null;
  loadedModelMeta: InstalledModel | null;
  deviceProfile: DeviceProfile | null;
  loadingProgress: number | null;
  theme: ThemePalette;
  isTablet: boolean;
  onClose: () => void;
  onLoadModel: (model: InstalledModel, tier: OptimizationTier) => Promise<void>;
  onUnloadModel: () => Promise<void>;
  onOpenModelLibrary: () => void;
}

export const ModelSwitcherModal: React.FC<ModelSwitcherModalProps> = ({
  visible,
  installedModels,
  loadedModel,
  loadedModelMeta,
  deviceProfile,
  loadingProgress,
  theme,
  isTablet,
  onClose,
  onLoadModel,
  onUnloadModel,
  onOpenModelLibrary,
}) => {
  const isBusy = loadingProgress !== null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={[styles.overlay, { backgroundColor: theme.overlayBackdrop }]}>
        <Pressable style={styles.dismissArea} onPress={onClose} />
        <SafeAreaView
          style={[
            styles.sheet,
            isTablet && styles.tabletSheet,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={[styles.header, { borderColor: theme.borderSubtle }]}>
            <View>
              <Text style={[styles.title, { color: theme.textPrimary }]}>Switch Local Model</Text>
              <Text style={[styles.subtitle, { color: theme.textMuted }]}>
                {installedModels.length} installed · 100% offline GGUF runtime
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: theme.surfaceElevated }]}
            >
              <Text style={{ color: theme.textSecondary, fontWeight: '700' }}>✕</Text>
            </TouchableOpacity>
          </View>

          {loadingProgress !== null && (
            <View
              style={[
                styles.progressBanner,
                { backgroundColor: theme.accentSoft, borderColor: theme.accent },
              ]}
            >
              <ActivityIndicator size="small" color={theme.accent} />
              <Text style={[styles.progressText, { color: theme.textPrimary }]}>
                Loading model into local runtime: {Math.round(loadingProgress)}%
              </Text>
            </View>
          )}

          {loadedModel && loadedModelMeta && (
            <View
              style={[
                styles.activeCard,
                { backgroundColor: theme.successSoft, borderColor: theme.success },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.activeLabel, { color: theme.success }]}>CURRENTLY LOADED</Text>
                <Text style={[styles.activeName, { color: theme.textPrimary }]} numberOfLines={1}>
                  {loadedModelMeta.name} ({loadedModelMeta.quantization})
                </Text>
                <Text style={[styles.activeMeta, { color: theme.textSecondary }]}>
                  {loadedModel.activeBackend} · {loadedModel.config.contextLength} ctx ·{' '}
                  {loadedModel.config.gpuLayers} GPU layers
                </Text>
              </View>
              <TouchableOpacity
                disabled={isBusy}
                onPress={async () => {
                  await onUnloadModel();
                }}
                style={[styles.unloadBtn, { borderColor: theme.danger }]}
              >
                <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>Unload</Text>
              </TouchableOpacity>
            </View>
          )}

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {installedModels.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
                  No local GGUF models installed
                </Text>
                <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                  Import a .gguf file from device storage or download one from Hugging Face in Model Library.
                </Text>
              </View>
            ) : (
              installedModels.map((model) => {
                const isLoaded = loadedModelMeta?.id === model.id;
                const summary = getModelCapabilitySummary(model, deviceProfile);
                const badgeColor =
                  summary.compatibilityStatus === 'COMPATIBLE'
                    ? theme.success
                    : summary.compatibilityStatus === 'TIGHT'
                      ? theme.warning
                      : summary.compatibilityStatus === 'INCOMPATIBLE'
                        ? theme.danger
                        : theme.textMuted;
                const badgeBg =
                  summary.compatibilityStatus === 'COMPATIBLE'
                    ? theme.successSoft
                    : summary.compatibilityStatus === 'TIGHT'
                      ? theme.warningSoft
                      : summary.compatibilityStatus === 'INCOMPATIBLE'
                        ? theme.dangerSoft
                        : theme.surfaceElevated;

                return (
                  <View
                    key={model.id}
                    style={[
                      styles.modelCard,
                      {
                        backgroundColor: theme.bg,
                        borderColor: isLoaded ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <View style={styles.modelTop}>
                      <Text style={[styles.modelName, { color: theme.textPrimary }]} numberOfLines={1}>
                        {model.name}
                      </Text>
                      <View style={[styles.compatPill, { backgroundColor: badgeBg }]}>
                        <Text style={[styles.compatText, { color: badgeColor }]}>
                          {summary.compatibilityLabel}
                        </Text>
                      </View>
                    </View>

                    <Text style={[styles.modelMeta, { color: theme.textSecondary }]}>
                      {formatBytes(model.fileSizeBytes)} · {model.quantization} · {summary.formatLabel} ·{' '}
                      {summary.capabilities.join(', ')}
                    </Text>
                    <Text style={[styles.modelMeta, { color: theme.textMuted }]}>
                      Est. RAM (Theoretical):{' '}
                      {summary.estimatedRamBytes !== null
                        ? formatBytes(summary.estimatedRamBytes)
                        : 'Pending'}
                    </Text>

                    <View style={styles.tierRow}>
                      {(['SAFE', 'BALANCED', 'PERFORMANCE'] as OptimizationTier[]).map((tier) => {
                        const isRec = summary.recommendedTier === tier;
                        return (
                          <TouchableOpacity
                            key={tier}
                            disabled={isBusy}
                            onPress={async () => {
                              await onLoadModel(model, tier);
                              onClose();
                            }}
                            style={[
                              styles.tierBtn,
                              {
                                backgroundColor: isRec ? theme.accent : theme.surfaceElevated,
                                borderColor: isRec ? theme.accent : theme.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.tierBtnText,
                                { color: isRec ? theme.accentText : theme.textPrimary },
                              ]}
                            >
                              {tier === 'PERFORMANCE' ? 'PERF' : tier}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>

          <View style={[styles.footer, { borderColor: theme.borderSubtle }]}>
            <TouchableOpacity
              onPress={() => {
                onClose();
                onOpenModelLibrary();
              }}
              style={[styles.manageBtn, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}
            >
              <Text style={[styles.manageBtnText, { color: theme.textPrimary }]}>
                Open Model Library (Import / Download)
              </Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  dismissArea: {
    flex: 1,
    width: '100%',
  },
  sheet: {
    width: '100%',
    maxHeight: '82%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  tabletSheet: {
    maxWidth: 600,
    borderRadius: 20,
    marginBottom: 24,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  progressText: {
    fontSize: 12,
    fontWeight: '600',
  },
  activeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  activeLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  activeName: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  activeMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  unloadBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  list: {
    marginTop: 8,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  modelCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  modelTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  modelName: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  compatPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  compatText: {
    fontSize: 10,
    fontWeight: '700',
  },
  modelMeta: {
    fontSize: 12,
    marginTop: 3,
  },
  tierRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  tierBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  tierBtnText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  footer: {
    borderTopWidth: 1,
    padding: 14,
  },
  manageBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  manageBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
