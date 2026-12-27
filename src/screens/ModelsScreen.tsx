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
import { useAppStore } from '../state/useAppStore';
import { formatBytes } from '../theme/tokens';
import { useResponsiveLayout } from '../theme/useResponsiveLayout';
import { InstalledModel, OptimizationTier } from '../types';

export const ModelsScreen: React.FC = () => {
  const { theme } = useResponsiveLayout();
  const [searchQuery, setSearchQuery] = useState('Qwen2.5 GGUF');
  const [selectedModel, setSelectedModel] = useState<InstalledModel | null>(null);

  const installedModels = useAppStore((s) => s.installedModels);
  const downloads = useAppStore((s) => s.downloads);
  const activePlan = useAppStore((s) => s.activeOptimizationPlan);
  const loadingProgress = useAppStore((s) => s.loadingProgress);
  const lastError = useAppStore((s) => s.lastError);
  const hfSearchResults = useAppStore((s) => s.hfSearchResults);
  const hfRepoFiles = useAppStore((s) => s.hfRepoFiles);

  const importLocalGgufFromPicker = useAppStore((s) => s.importLocalGgufFromPicker);
  const computeOptimizationPlan = useAppStore((s) => s.computeOptimizationPlan);
  const loadModelWithTier = useAppStore((s) => s.loadModelWithTier);
  const removeInstalledModel = useAppStore((s) => s.removeInstalledModel);
  const searchHuggingFace = useAppStore((s) => s.searchHuggingFace);
  const fetchHuggingFaceFiles = useAppStore((s) => s.fetchHuggingFaceFiles);
  const startHfFileDownload = useAppStore((s) => s.startHfFileDownload);
  const pauseDownload = useAppStore((s) => s.pauseDownload);
  const resumeDownload = useAppStore((s) => s.resumeDownload);
  const cancelDownload = useAppStore((s) => s.cancelDownload);

  const handleInspect = (model: InstalledModel) => {
    setSelectedModel(model);
    computeOptimizationPlan(model);
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.heading, { color: theme.textPrimary }]}>Model Library</Text>
        <TouchableOpacity
          style={[styles.smallBtn, { backgroundColor: theme.accent }]}
          onPress={() => importLocalGgufFromPicker()}
        >
          <Text style={styles.smallBtnText}>+ Import Local .gguf</Text>
        </TouchableOpacity>
      </View>

      {lastError && (
        <View style={[styles.card, { backgroundColor: theme.surfaceElevated, borderColor: theme.danger }]}>
          <Text style={{ color: theme.danger, fontSize: 13 }}>{lastError}</Text>
        </View>
      )}

      {loadingProgress !== null && (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
          <ActivityIndicator color={theme.accent} />
          <Text style={[styles.meta, { color: theme.textPrimary, marginTop: 6 }]}>
            Loading GGUF into local runtime: {Math.round(loadingProgress)}%
          </Text>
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
              <View key={dl.id} style={[styles.modelRow, { borderColor: theme.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modelName, { color: theme.textPrimary }]} numberOfLines={1}>
                    {dl.filename}
                  </Text>
                  <Text style={[styles.meta, { color: theme.textSecondary }]}>
                    {dl.status.toUpperCase()} · {pct}% ({formatBytes(dl.downloadedBytes)} / {formatBytes(dl.expectedBytes)})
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
                      <Text style={{ color: theme.warning, fontSize: 12, fontWeight: '600' }}>Pause</Text>
                    </TouchableOpacity>
                  )}
                  {(dl.status === 'paused' || dl.status === 'failed') && (
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: theme.accent }]}
                      onPress={() => resumeDownload(dl.id)}
                    >
                      <Text style={styles.smallBtnText}>Resume</Text>
                    </TouchableOpacity>
                  )}
                  {(dl.status === 'downloading' || dl.status === 'paused' || dl.status === 'queued') && (
                    <TouchableOpacity
                      style={[styles.smallBtnOutline, { borderColor: theme.danger }]}
                      onPress={() => cancelDownload(dl.id)}
                    >
                      <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '600' }}>Cancel</Text>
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
            Tap "+ Import Local .gguf" to pick a model from device storage or download one from Hugging Face below.
          </Text>
        ) : (
          installedModels.map((model) => (
            <View key={model.id} style={[styles.modelRow, { borderColor: theme.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modelName, { color: theme.textPrimary }]}>{model.name}</Text>
                <Text style={[styles.meta, { color: theme.textSecondary }]}>
                  {model.quantization} · {formatBytes(model.fileSizeBytes)} · {model.metadata.architecture} · Max ctx {model.metadata.maxContextLength}
                </Text>
              </View>
              <View style={styles.rowBtns}>
                <TouchableOpacity
                  style={[styles.smallBtn, { backgroundColor: theme.accent }]}
                  onPress={() => handleInspect(model)}
                >
                  <Text style={styles.smallBtnText}>Optimize & Load</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.smallBtnOutline, { borderColor: theme.danger }]}
                  onPress={() => removeInstalledModel(model.id)}
                >
                  <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '600' }}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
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
            style={[styles.searchInput, { color: theme.textPrimary, borderColor: theme.border }]}
          />
          <TouchableOpacity
            style={[styles.smallBtn, { backgroundColor: theme.accent }]}
            onPress={() => searchHuggingFace(searchQuery)}
          >
            <Text style={styles.smallBtnText}>Search</Text>
          </TouchableOpacity>
        </View>

        {hfSearchResults.map((repo) => (
          <View key={repo.repoId} style={[styles.repoBlock, { borderColor: theme.border }]}>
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
                <Text style={{ color: theme.accent, fontSize: 12, fontWeight: '600' }}>Quantizations</Text>
              </TouchableOpacity>
            </View>

            {hfRepoFiles[repo.repoId]?.map((f) => (
              <View key={f.filename} style={[styles.fileRow, { borderColor: theme.border }]}>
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
                  <Text style={styles.smallBtnText}>Download</Text>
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
  content: { padding: 16 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  heading: { fontSize: 24, fontWeight: '800' },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 10 },
  modelRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: 1, gap: 10 },
  repoBlock: { paddingVertical: 10, borderTopWidth: 1 },
  repoHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fileRow: { flexDirection: 'row', alignItems: 'center', paddingTop: 8, marginTop: 8, borderTopWidth: 1, gap: 10 },
  modelName: { fontSize: 14, fontWeight: '700' },
  meta: { fontSize: 12, marginTop: 2 },
  rowBtns: { flexDirection: 'row', gap: 8 },
  smallBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  smallBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  smallBtnOutline: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  searchInput: { flex: 1, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  fileItem: { fontSize: 12, fontWeight: '600' },
  warnBox: { fontSize: 13, fontWeight: '600', marginBottom: 10 },
});
