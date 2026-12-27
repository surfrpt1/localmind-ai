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
  const activePlan = useAppStore((s) => s.activeOptimizationPlan);
  const loadingProgress = useAppStore((s) => s.loadingProgress);
  const hfSearchResults = useAppStore((s) => s.hfSearchResults);
  const hfRepoFiles = useAppStore((s) => s.hfRepoFiles);
  const computeOptimizationPlan = useAppStore((s) => s.computeOptimizationPlan);
  const loadModelWithTier = useAppStore((s) => s.loadModelWithTier);
  const removeInstalledModel = useAppStore((s) => s.removeInstalledModel);
  const searchHuggingFace = useAppStore((s) => s.searchHuggingFace);
  const fetchHuggingFaceFiles = useAppStore((s) => s.fetchHuggingFaceFiles);

  const handleInspect = (model: InstalledModel) => {
    setSelectedModel(model);
    computeOptimizationPlan(model);
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.heading, { color: theme.textPrimary }]}>Model Library</Text>

      {loadingProgress !== null && (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
          <ActivityIndicator color={theme.accent} />
          <Text style={[styles.meta, { color: theme.textPrimary, marginTop: 6 }]}>
            Loading GGUF into local runtime: {Math.round(loadingProgress)}%
          </Text>
        </View>
      )}

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Installed Local Models ({installedModels.length})
        </Text>
        {installedModels.length === 0 ? (
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            Import a local .gguf file from device storage or search Hugging Face below.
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
          <View key={repo.repoId} style={[styles.modelRow, { borderColor: theme.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.modelName, { color: theme.textPrimary }]}>
                {repo.repoId} {repo.gated ? '· Gated' : ''}
              </Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>
                Downloads: {repo.downloads.toLocaleString()} · Likes: {repo.likes.toLocaleString()}
              </Text>
              {hfRepoFiles[repo.repoId]?.map((f) => (
                <Text key={f.filename} style={[styles.fileItem, { color: theme.textSecondary }]}>
                  • {f.filename} ({f.quantization}, {formatBytes(f.sizeBytes)})
                </Text>
              ))}
            </View>
            <TouchableOpacity
              style={[styles.smallBtnOutline, { borderColor: theme.accent }]}
              onPress={() => fetchHuggingFaceFiles(repo.repoId)}
            >
              <Text style={{ color: theme.accent, fontSize: 12, fontWeight: '600' }}>Quantizations</Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16 },
  heading: { fontSize: 24, fontWeight: '800', marginBottom: 14 },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 10 },
  modelRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: 1, gap: 10 },
  modelName: { fontSize: 14, fontWeight: '700' },
  meta: { fontSize: 12, marginTop: 2 },
  rowBtns: { flexDirection: 'row', gap: 8 },
  smallBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  smallBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  smallBtnOutline: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  searchInput: { flex: 1, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  fileItem: { fontSize: 12, marginTop: 3 },
  warnBox: { fontSize: 13, fontWeight: '600', marginBottom: 10 },
});
