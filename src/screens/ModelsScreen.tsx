import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ProfileCard } from '../components/ProfileCard';
import { getModelCapabilitySummary } from '../models/ModelCapabilities';
import { useAppStore } from '../state/useAppStore';
import { formatBytes } from '../theme/tokens';
import { useResponsiveLayout } from '../theme/useResponsiveLayout';
import { InstalledModel, OptimizationTier } from '../types';

export interface ModelsScreenProps {
  onNavigate?: (tab: string) => void;
}

export const ModelsScreen: React.FC<ModelsScreenProps> = ({ onNavigate }) => {
  const { theme, isTablet, horizontalPadding } = useResponsiveLayout();
  const [searchQuery, setSearchQuery] = useState('Qwen2.5 GGUF');
  const [selectedModel, setSelectedModel] = useState<InstalledModel | null>(null);
  const [busyProjectorModelId, setBusyProjectorModelId] = useState<string | null>(null);
  const [busyProjectorAction, setBusyProjectorAction] = useState<'attach' | 'remove' | null>(null);
  const [projectorNotice, setProjectorNotice] = useState<string | null>(null);

  const installedModels = useAppStore((s) => s.installedModels);
  const loadedModel = useAppStore((s) => s.loadedModel);
  const loadedModelMeta = useAppStore((s) => s.loadedModelMeta);
  const deviceProfile = useAppStore((s) => s.deviceProfile);
  const downloads = useAppStore((s) => s.downloads);
  const activePlan = useAppStore((s) => s.activeOptimizationPlan);
  const loadingProgress = useAppStore((s) => s.loadingProgress);
  const isGenerating = useAppStore((s) => s.isGenerating);
  const visionEnabled = useAppStore((s) => s.visionEnabled);
  const visionStatus = useAppStore((s) => s.visionStatus);
  const lastError = useAppStore((s) => s.lastError);
  const hfSearchResults = useAppStore((s) => s.hfSearchResults);
  const hfRepoFiles = useAppStore((s) => s.hfRepoFiles);

  const importLocalGgufFromPicker = useAppStore((s) => s.importLocalGgufFromPicker);
  const importMmprojForModel = useAppStore((s) => s.importMmprojForModel);
  const removeMmprojFromModel = useAppStore((s) => s.removeMmprojFromModel);
  const computeOptimizationPlan = useAppStore((s) => s.computeOptimizationPlan);
  const loadModelWithTier = useAppStore((s) => s.loadModelWithTier);
  const unloadCurrentModel = useAppStore((s) => s.unloadCurrentModel);
  const removeInstalledModel = useAppStore((s) => s.removeInstalledModel);
  const searchHuggingFace = useAppStore((s) => s.searchHuggingFace);
  const fetchHuggingFaceFiles = useAppStore((s) => s.fetchHuggingFaceFiles);
  const startHfFileDownload = useAppStore((s) => s.startHfFileDownload);
  const pauseDownload = useAppStore((s) => s.pauseDownload);
  const resumeDownload = useAppStore((s) => s.resumeDownload);
  const cancelDownload = useAppStore((s) => s.cancelDownload);
  const clearError = useAppStore((s) => s.clearError);

  const handleInspect = (model: InstalledModel) => {
    setSelectedModel(model);
    computeOptimizationPlan(model);
  };

  const projectorControlsDisabled =
    isGenerating || loadingProgress !== null || busyProjectorModelId !== null;

  const handleAttachMmproj = async (model: InstalledModel) => {
    if (projectorControlsDisabled) return;
    setProjectorNotice(null);
    setBusyProjectorModelId(model.id);
    setBusyProjectorAction('attach');
    try {
      const attached = await importMmprojForModel(model.id);
      if (attached) {
        setProjectorNotice(
          `Attached ${attached.hfFilename ?? attached.name} (${formatBytes(
            attached.fileSizeBytes,
          )}) to ${model.name}.`,
        );
      }
    } finally {
      setBusyProjectorModelId(null);
      setBusyProjectorAction(null);
    }
  };

  const handleRemoveMmproj = async (model: InstalledModel) => {
    if (projectorControlsDisabled || !model.mmproj) return;
    const removedName = model.mmproj.hfFilename ?? model.mmproj.name;
    setProjectorNotice(null);
    setBusyProjectorModelId(model.id);
    setBusyProjectorAction('remove');
    try {
      await removeMmprojFromModel(model.id);
      if (!useAppStore.getState().lastError) {
        setProjectorNotice(`Removed projector ${removedName} from ${model.name}.`);
      }
    } finally {
      setBusyProjectorModelId(null);
      setBusyProjectorAction(null);
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={[styles.content, { paddingHorizontal: horizontalPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.heading, { color: theme.textPrimary }]}>Model Library</Text>
          <Text style={[styles.subheading, { color: theme.textMuted }]}>
            Manage offline GGUF models, memory profiles, and Hugging Face downloads
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
          onPress={() => importLocalGgufFromPicker()}
        >
          <Text style={[styles.primaryBtnText, { color: theme.accentText }]}>+ Import .gguf</Text>
        </TouchableOpacity>
      </View>

      {lastError && (
        <View
          style={[
            styles.card,
            styles.errorRow,
            { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
          ]}
        >
          <Text style={{ color: theme.danger, fontSize: 13, flex: 1 }}>{lastError}</Text>
          <TouchableOpacity onPress={clearError}>
            <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>Dismiss</Text>
          </TouchableOpacity>
        </View>
      )}

      {projectorNotice && (
        <View
          style={[
            styles.card,
            styles.errorRow,
            { backgroundColor: theme.successSoft, borderColor: theme.success },
          ]}
        >
          <Text style={{ color: theme.success, fontSize: 13, flex: 1 }}>{projectorNotice}</Text>
          <TouchableOpacity onPress={() => setProjectorNotice(null)}>
            <Text style={{ color: theme.success, fontSize: 12, fontWeight: '700' }}>Dismiss</Text>
          </TouchableOpacity>
        </View>
      )}

      {loadingProgress !== null && (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
          <View style={styles.loadingRow}>
            <ActivityIndicator color={theme.accent} />
            <Text style={[styles.modelName, { color: theme.textPrimary }]}>
              Loading GGUF into local runtime: {Math.round(loadingProgress)}%
            </Text>
          </View>
        </View>
      )}

      {loadedModel && loadedModelMeta && (
        <View
          style={[
            styles.card,
            { backgroundColor: theme.successSoft, borderColor: theme.success },
          ]}
        >
          <View style={styles.loadedHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.loadedKicker, { color: theme.success }]}>
                CURRENTLY LOADED IN RUNTIME
              </Text>
              <Text style={[styles.modelName, { color: theme.textPrimary, marginTop: 2 }]}>
                {loadedModelMeta.name} ({loadedModelMeta.quantization})
              </Text>
              <Text style={[styles.meta, { color: theme.textSecondary }]}>
                Backend: {loadedModel.activeBackend} · Context: {loadedModel.config.contextLength} ·
                GPU layers: {loadedModel.config.gpuLayers} · Loaded in {loadedModel.loadTimeMs} ms
              </Text>
            </View>
            <View style={styles.rowBtns}>
              {onNavigate && (
                <TouchableOpacity
                  style={[styles.smallBtn, { backgroundColor: theme.accent }]}
                  onPress={() => onNavigate('Chat')}
                >
                  <Text style={[styles.smallBtnText, { color: theme.accentText }]}>Open Chat</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[styles.smallBtnOutline, { borderColor: theme.danger }]}
                onPress={() => unloadCurrentModel()}
              >
                <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>Unload</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {downloads.length > 0 && (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            Active & Recent Downloads ({downloads.length})
          </Text>
          {downloads.map((dl) => {
            const pct =
              dl.expectedBytes > 0
                ? Math.min(100, Math.round((dl.downloadedBytes / dl.expectedBytes) * 100))
                : 0;
            return (
              <View key={dl.id} style={[styles.modelRow, { borderColor: theme.borderSubtle }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modelName, { color: theme.textPrimary }]} numberOfLines={1}>
                    {dl.filename}
                  </Text>
                  <Text style={[styles.meta, { color: theme.textSecondary }]}>
                    {dl.status.toUpperCase()} · {pct}% ({formatBytes(dl.downloadedBytes)} /{' '}
                    {formatBytes(dl.expectedBytes)})
                  </Text>
                  {dl.error && (
                    <Text style={[styles.meta, { color: theme.danger }]}>{dl.error}</Text>
                  )}
                </View>
                <View style={styles.rowBtns}>
                  {dl.status === 'downloading' && (
                    <TouchableOpacity
                      style={[styles.smallBtnOutline, { borderColor: theme.warning }]}
                      onPress={() => pauseDownload(dl.id)}
                    >
                      <Text style={{ color: theme.warning, fontSize: 12, fontWeight: '600' }}>
                        Pause
                      </Text>
                    </TouchableOpacity>
                  )}
                  {(dl.status === 'paused' || dl.status === 'failed') && (
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: theme.accent }]}
                      onPress={() => resumeDownload(dl.id)}
                    >
                      <Text style={[styles.smallBtnText, { color: theme.accentText }]}>Resume</Text>
                    </TouchableOpacity>
                  )}
                  {(dl.status === 'downloading' ||
                    dl.status === 'paused' ||
                    dl.status === 'queued') && (
                    <TouchableOpacity
                      style={[styles.smallBtnOutline, { borderColor: theme.danger }]}
                      onPress={() => cancelDownload(dl.id)}
                    >
                      <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '600' }}>
                        Cancel
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Installed Local Models ({installedModels.length})
        </Text>
        {installedModels.length === 0 ? (
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Tap "+ Import .gguf" to pick a model from device storage or download one from Hugging Face below.
          </Text>
        ) : (
          <View style={isTablet ? styles.tabletGrid : undefined}>
            {installedModels.map((model) => {
              const isLoaded = loadedModelMeta?.id === model.id;
              const isVisionReady = isLoaded && visionEnabled && Boolean(model.mmproj);
              const isModelProjectorBusy = busyProjectorModelId === model.id;
              const summary = getModelCapabilitySummary(model, deviceProfile, {
                visionInitialized: isVisionReady,
              });
              const projectorStatusLabel = !model.mmproj
                ? 'No projector attached'
                : isVisionReady
                  ? 'Vision ready'
                  : isLoaded && visionStatus === 'initializing'
                    ? 'Initializing vision…'
                    : 'Projector attached — Vision not initialized';
              const projectorStatusColor = !model.mmproj
                ? theme.textMuted
                : isVisionReady
                  ? theme.success
                  : theme.accent;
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
                    styles.installedCard,
                    isTablet && styles.tabletGridCard,
                    {
                      backgroundColor: theme.bg,
                      borderColor: isLoaded ? theme.accent : theme.border,
                    },
                  ]}
                >
                  <View style={styles.installedTop}>
                    <Text style={[styles.modelName, { color: theme.textPrimary, flex: 1 }]} numberOfLines={1}>
                      {model.name}
                    </Text>
                    {isLoaded && (
                      <View style={[styles.pill, { backgroundColor: theme.accentSoft }]}>
                        <Text style={[styles.pillText, { color: theme.accent }]}>LOADED</Text>
                      </View>
                    )}
                    <View style={[styles.pill, { backgroundColor: badgeBg }]}>
                      <Text style={[styles.pillText, { color: badgeColor }]}>
                        {summary.compatibilityLabel}
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.meta, { color: theme.textSecondary }]}>
                    {formatBytes(model.fileSizeBytes)} · {model.quantization} · {summary.formatLabel} ·{' '}
                    {model.metadata.architecture}
                  </Text>
                  <Text style={[styles.meta, { color: theme.textMuted }]}>
                    Capabilities: {summary.capabilities.join(', ')} · Est. RAM:{' '}
                    {summary.estimatedRamBytes !== null
                      ? `${formatBytes(summary.estimatedRamBytes)} (Theoretical)`
                      : 'Pending'}{' '}
                    · Max ctx {model.metadata.maxContextLength}
                  </Text>

                  <View
                    style={[
                      styles.projectorBox,
                      { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
                    ]}
                  >
                    <View style={styles.projectorHeader}>
                      <Text style={[styles.projectorLabel, { color: theme.textSecondary }]}>
                        Vision Projector (.mmproj)
                      </Text>
                      <Text style={[styles.projectorStatus, { color: projectorStatusColor }]}>
                        {projectorStatusLabel}
                      </Text>
                    </View>
                    {model.mmproj && (
                      <Text style={[styles.meta, { color: theme.textMuted }]} numberOfLines={1}>
                        {model.mmproj.hfFilename ?? model.mmproj.name} ·{' '}
                        {formatBytes(model.mmproj.fileSizeBytes)}
                      </Text>
                    )}
                    <View style={[styles.rowBtns, { marginTop: 8 }]}>
                      <TouchableOpacity
                        disabled={projectorControlsDisabled}
                        accessibilityRole="button"
                        accessibilityLabel={
                          model.mmproj ? 'Replace mmproj projector' : 'Attach mmproj projector'
                        }
                        accessibilityState={{ disabled: projectorControlsDisabled }}
                        style={[
                          styles.smallBtnOutline,
                          {
                            borderColor: projectorControlsDisabled ? theme.border : theme.accent,
                            opacity: projectorControlsDisabled ? 0.55 : 1,
                          },
                        ]}
                        onPress={() => handleAttachMmproj(model)}
                      >
                        <Text
                          style={{
                            color: projectorControlsDisabled ? theme.textMuted : theme.accent,
                            fontSize: 12,
                            fontWeight: '700',
                          }}
                        >
                          {isModelProjectorBusy && busyProjectorAction === 'attach'
                            ? 'Attaching…'
                            : model.mmproj
                              ? 'Replace mmproj'
                              : 'Attach mmproj'}
                        </Text>
                      </TouchableOpacity>
                      {model.mmproj && (
                        <TouchableOpacity
                          disabled={projectorControlsDisabled}
                          accessibilityRole="button"
                          accessibilityLabel="Remove mmproj projector"
                          accessibilityState={{ disabled: projectorControlsDisabled }}
                          style={[
                            styles.smallBtnOutline,
                            {
                              borderColor: projectorControlsDisabled ? theme.border : theme.danger,
                              opacity: projectorControlsDisabled ? 0.55 : 1,
                            },
                          ]}
                          onPress={() => handleRemoveMmproj(model)}
                        >
                          <Text
                            style={{
                              color: projectorControlsDisabled ? theme.textMuted : theme.danger,
                              fontSize: 12,
                              fontWeight: '700',
                            }}
                          >
                            {isModelProjectorBusy && busyProjectorAction === 'remove'
                              ? 'Removing…'
                              : 'Remove mmproj'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    {isGenerating && (
                      <Text style={[styles.meta, { color: theme.warning }]}>
                        Stop active generation to attach or remove a projector.
                      </Text>
                    )}
                  </View>

                  <View style={[styles.rowBtns, { marginTop: 10 }]}>
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: theme.accent }]}
                      onPress={() => handleInspect(model)}
                    >
                      <Text style={[styles.smallBtnText, { color: theme.accentText }]}>
                        {isLoaded ? 'Profiles / Switch' : 'Optimize & Load'}
                      </Text>
                    </TouchableOpacity>
                    {isLoaded && (
                      <TouchableOpacity
                        style={[styles.smallBtnOutline, { borderColor: theme.warning }]}
                        onPress={() => unloadCurrentModel()}
                      >
                        <Text style={{ color: theme.warning, fontSize: 12, fontWeight: '600' }}>
                          Unload
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[styles.smallBtnOutline, { borderColor: theme.danger }]}
                      onPress={() => removeInstalledModel(model.id)}
                    >
                      <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '600' }}>
                        Delete
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {selectedModel && activePlan && (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            Balanced Optimization Profiles — {selectedModel.name}
          </Text>
          {!activePlan.compatible && activePlan.incompatibilityReason && (
            <Text style={[styles.warnBox, { color: theme.danger }]}>
              {activePlan.incompatibilityReason}
            </Text>
          )}
          {activePlan.adaptiveSuggestion?.required && (
            <Text style={[styles.warnBox, { color: theme.warning }]}>
              {activePlan.adaptiveSuggestion.reason}
              {activePlan.adaptiveSuggestion.suggestedQuantization
                ? ` Suggested quantization: ${activePlan.adaptiveSuggestion.suggestedQuantization}.`
                : ''}
            </Text>
          )}
          {(['SAFE', 'BALANCED', 'PERFORMANCE'] as OptimizationTier[]).map((tier) => (
            <ProfileCard
              key={tier}
              profile={activePlan.profiles[tier]}
              onSelect={() => loadModelWithTier(selectedModel, tier)}
              theme={theme}
            />
          ))}
        </View>
      )}

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Hugging Face GGUF Discovery
        </Text>
        <View style={styles.searchRow}>
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search Qwen, Llama, Gemma, Mistral, Phi, DeepSeek..."
            placeholderTextColor={theme.textMuted}
            style={[
              styles.searchInput,
              { backgroundColor: theme.bg, color: theme.textPrimary, borderColor: theme.border },
            ]}
          />
          <TouchableOpacity
            style={[styles.smallBtn, { backgroundColor: theme.accent }]}
            onPress={() => searchHuggingFace(searchQuery)}
          >
            <Text style={[styles.smallBtnText, { color: theme.accentText }]}>Search</Text>
          </TouchableOpacity>
        </View>

        {hfSearchResults.map((repo) => (
          <View key={repo.repoId} style={[styles.repoBlock, { borderColor: theme.borderSubtle }]}>
            <View style={styles.repoHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modelName, { color: theme.textPrimary }]}>
                  {repo.repoId} {repo.gated ? '· Gated' : ''}
                </Text>
                <Text style={[styles.meta, { color: theme.textMuted }]}>
                  Downloads: {repo.downloads.toLocaleString()} · Likes: {repo.likes.toLocaleString()}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.smallBtnOutline, { borderColor: theme.accent }]}
                onPress={() => fetchHuggingFaceFiles(repo.repoId)}
              >
                <Text style={{ color: theme.accent, fontSize: 12, fontWeight: '600' }}>
                  Quantizations
                </Text>
              </TouchableOpacity>
            </View>

            {hfRepoFiles[repo.repoId]?.map((f) => (
              <View key={f.filename} style={[styles.fileRow, { borderColor: theme.borderSubtle }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fileItem, { color: theme.textPrimary }]} numberOfLines={1}>
                    {f.filename}
                  </Text>
                  <Text style={[styles.meta, { color: theme.textSecondary }]}>
                    {f.quantization} · {formatBytes(f.sizeBytes)}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.smallBtn, { backgroundColor: theme.accent }]}
                  onPress={() => startHfFileDownload(f)}
                >
                  <Text style={[styles.smallBtnText, { color: theme.accentText }]}>Download</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingVertical: 16 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    gap: 10,
  },
  heading: { fontSize: 22, fontWeight: '800' },
  subheading: { fontSize: 12, marginTop: 2 },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  loadedHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  loadedKicker: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 10 },
  tabletGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  installedCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  tabletGridCard: {
    width: '48.8%',
    marginBottom: 0,
  },
  installedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  pill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
  },
  pillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  modelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
    gap: 10,
  },
  repoBlock: { paddingVertical: 10, borderTopWidth: 1 },
  repoHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    marginTop: 8,
    borderTopWidth: 1,
    gap: 10,
  },
  modelName: { fontSize: 14, fontWeight: '700' },
  meta: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  rowBtns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primaryBtn: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 10 },
  primaryBtnText: { fontWeight: '700', fontSize: 12 },
  smallBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  smallBtnText: { fontWeight: '700', fontSize: 12 },
  smallBtnOutline: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 13,
  },
  fileItem: { fontSize: 12, fontWeight: '600' },
  projectorBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  projectorHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  projectorLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  projectorStatus: { fontSize: 11, fontWeight: '700' },
  warnBox: { fontSize: 13, fontWeight: '600', marginBottom: 10 },
});
