import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MetricBadge } from '../components/MetricBadge';
import { useAppStore } from '../state/useAppStore';
import { formatBytes } from '../theme/tokens';
import { useResponsiveLayout } from '../theme/useResponsiveLayout';

export const HomeScreen: React.FC<{ onNavigate?: (tab: string) => void }> = ({ onNavigate }) => {
  const { theme, isTablet } = useResponsiveLayout();
  const deviceProfile = useAppStore((s) => s.deviceProfile);
  const loadedModel = useAppStore((s) => s.loadedModel);
  const loadedModelMeta = useAppStore((s) => s.loadedModelMeta);
  const installedModels = useAppStore((s) => s.installedModels);
  const conversations = useAppStore((s) => s.conversations);
  const selectConversation = useAppStore((s) => s.selectConversation);
  const unloadCurrentModel = useAppStore((s) => s.unloadCurrentModel);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.heading, { color: theme.textPrimary }]}>LocalMind AI</Text>
      <Text style={[styles.subheading, { color: theme.textSecondary }]}>
        Private on-device GGUF inference · Balanced intelligence, speed, and stability
      </Text>

      <View style={isTablet ? styles.tabletRow : undefined}>
        <View style={[styles.card, isTablet && styles.halfCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Active Model</Text>
          {loadedModel && loadedModelMeta ? (
            <>
              <Text style={[styles.boldValue, { color: theme.accent }]}>
                {loadedModelMeta.name} ({loadedModelMeta.quantization})
              </Text>
              <Text style={[styles.metaText, { color: theme.textSecondary }]}>
                Backend: {loadedModel.activeBackend} · Context: {loadedModel.config.contextLength} · GPU Layers: {loadedModel.config.gpuLayers}
              </Text>
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: theme.accent }]}
                  onPress={() => onNavigate?.('Chat')}
                >
                  <Text style={styles.btnText}>Open Chat</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btnOutline, { borderColor: theme.border }]}
                  onPress={() => unloadCurrentModel()}
                >
                  <Text style={[styles.btnOutlineText, { color: theme.textPrimary }]}>Unload</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <Text style={[styles.metaText, { color: theme.textMuted }]}>
                No GGUF model loaded yet. Import a local GGUF or download one from Hugging Face.
              </Text>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: theme.accent, marginTop: 10 }]}
                onPress={() => onNavigate?.('Models')}
              >
                <Text style={styles.btnText}>Browse Models</Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        <View style={[styles.card, isTablet && styles.halfCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Device Capability Profile</Text>
          {deviceProfile ? (
            <>
              <Text style={[styles.boldValue, { color: theme.textPrimary }]}>
                {deviceProfile.deviceModel} · {deviceProfile.chipset}
              </Text>
              <View style={styles.badgeWrap}>
                <MetricBadge
                  label="Total RAM"
                  value={formatBytes(deviceProfile.totalRamBytes)}
                  source="measured"
                  theme={theme}
                />
                <MetricBadge
                  label="Safe Ceiling"
                  value={formatBytes(deviceProfile.runtimeMemoryLimitBytes)}
                  source="theoretical"
                  theme={theme}
                />
                <MetricBadge
                  label="Backend"
                  value={deviceProfile.recommendedBackend}
                  theme={theme}
                />
                <MetricBadge
                  label="Memory Pressure"
                  value={deviceProfile.memoryPressure}
                  source="measured"
                  theme={theme}
                />
              </View>
            </>
          ) : (
            <Text style={[styles.metaText, { color: theme.textMuted }]}>
              Profiling device hardware and verified llama.rn backends...
            </Text>
          )}
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
          Installed Models ({installedModels.length})
        </Text>
        {installedModels.length === 0 ? (
          <Text style={[styles.metaText, { color: theme.textMuted }]}>
            No models installed locally. Use the Models tab to import GGUF files.
          </Text>
        ) : (
          installedModels.slice(0, 4).map((m) => (
            <View key={m.id} style={[styles.listRow, { borderColor: theme.border }]}>
              <Text style={[styles.rowTitle, { color: theme.textPrimary }]}>{m.name}</Text>
              <Text style={[styles.metaText, { color: theme.textSecondary }]}>
                {m.quantization} · {formatBytes(m.fileSizeBytes)} · {m.family}
              </Text>
            </View>
          ))
        )}
      </View>

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Recent Conversations</Text>
        {conversations.length === 0 ? (
          <Text style={[styles.metaText, { color: theme.textMuted }]}>
            No conversations yet. Everything stays strictly on-device.
          </Text>
        ) : (
          conversations.slice(0, 5).map((c) => (
            <TouchableOpacity
              key={c.id}
              style={[styles.listRow, { borderColor: theme.border }]}
              onPress={() => {
                selectConversation(c.id);
                onNavigate?.('Chat');
              }}
            >
              <Text style={[styles.rowTitle, { color: theme.textPrimary }]}>{c.title}</Text>
              <Text style={[styles.metaText, { color: theme.textMuted }]}>
                Updated {new Date(c.updatedAt).toLocaleString()}
              </Text>
            </TouchableOpacity>
          ))
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16 },
  heading: { fontSize: 26, fontWeight: '800' },
  subheading: { fontSize: 13, marginTop: 4, marginBottom: 16 },
  tabletRow: { flexDirection: 'row', gap: 12 },
  halfCard: { flex: 1 },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  boldValue: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  metaText: { fontSize: 13 },
  badgeWrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  actionsRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, alignSelf: 'flex-start' },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  btnOutline: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, borderWidth: 1 },
  btnOutlineText: { fontWeight: '600', fontSize: 13 },
  listRow: { paddingVertical: 10, borderTopWidth: 1 },
  rowTitle: { fontSize: 14, fontWeight: '600' },
});
