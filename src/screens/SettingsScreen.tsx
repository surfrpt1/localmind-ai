import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAppStore } from '../state/useAppStore';
import { useResponsiveLayout } from '../theme/useResponsiveLayout';
import { FlashAttentionMode, KvCacheType, OptimizationTier } from '../types';

export const SettingsScreen: React.FC = () => {
  const { theme } = useResponsiveLayout();
  const settings = useAppStore((s) => s.settings);
  const hasHfToken = useAppStore((s) => s.hasHfToken);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const saveHuggingFaceToken = useAppStore((s) => s.saveHuggingFaceToken);

  const [hfTokenInput, setHfTokenInput] = useState('');
  const overrides = settings.advancedOverrides;

  const setOverride = (key: string, value: unknown) => {
    updateSettings({
      advancedOverrides: {
        ...overrides,
        [key]: value,
      },
    });
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.heading, { color: theme.textPrimary }]}>Settings & Advanced Controls</Text>

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Optimization & Appearance</Text>
        <View style={styles.toggleRow}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>Auto-Optimize on Model Load</Text>
          <Switch
            value={settings.autoOptimizeOnLoad}
            onValueChange={(v: boolean) => updateSettings({ autoOptimizeOnLoad: v })}
          />
        </View>
        <Text style={[styles.sublabel, { color: theme.textSecondary }]}>Default Optimization Tier</Text>
        <View style={styles.pillRow}>
          {(['SAFE', 'BALANCED', 'PERFORMANCE'] as OptimizationTier[]).map((tier) => (
            <TouchableOpacity
              key={tier}
              onPress={() => updateSettings({ defaultTier: tier })}
              style={[
                styles.pill,
                {
                  backgroundColor:
                    settings.defaultTier === tier ? theme.accent : theme.surfaceElevated,
                },
              ]}
            >
              <Text
                style={{
                  color: settings.defaultTier === tier ? '#FFFFFF' : theme.textPrimary,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {tier}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[styles.sublabel, { color: theme.textSecondary, marginTop: 10 }]}>Theme</Text>
        <View style={styles.pillRow}>
          {(['system', 'light', 'dark'] as const).map((t) => (
            <TouchableOpacity
              key={t}
              onPress={() => updateSettings({ theme: t })}
              style={[
                styles.pill,
                {
                  backgroundColor: settings.theme === t ? theme.accent : theme.surfaceElevated,
                },
              ]}
            >
              <Text
                style={{
                  color: settings.theme === t ? '#FFFFFF' : theme.textPrimary,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {t.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Advanced Inference Overrides (Manual Control)
        </Text>
        <Text style={[styles.hint, { color: theme.textMuted }]}>
          Leave blank to use automatic hardware-aware recommendations.
        </Text>

        {(
          [
            ['Context Length', 'contextLength', 'e.g. 4096'],
            ['Max Generation Tokens', 'maxTokens', 'e.g. 1024'],
            ['Temperature', 'temperature', 'e.g. 0.7'],
            ['Top-K', 'topK', 'e.g. 40'],
            ['Top-P', 'topP', 'e.g. 0.9'],
            ['Min-P', 'minP', 'e.g. 0.05'],
            ['Repetition Penalty', 'repeatPenalty', 'e.g. 1.1'],
            ['CPU Threads', 'threads', 'e.g. 6'],
            ['GPU Layers Offload', 'gpuLayers', 'e.g. 32'],
            ['Batch Size', 'batchSize', 'e.g. 512'],
            ['Micro-Batch Size', 'microBatchSize', 'e.g. 256'],
          ] as const
        ).map(([label, key, placeholder]) => (
          <View key={key} style={styles.fieldRow}>
            <Text style={[styles.label, { color: theme.textPrimary, flex: 1 }]}>{label}</Text>
            <TextInput
              keyboardType="numeric"
              placeholder={placeholder}
              placeholderTextColor={theme.textMuted}
              value={overrides[key] !== undefined ? String(overrides[key]) : ''}
              onChangeText={(txt: string) => {
                const parsed = Number(txt);
                setOverride(key, txt.trim() === '' || Number.isNaN(parsed) ? undefined : parsed);
              }}
              style={[styles.numInput, { color: theme.textPrimary, borderColor: theme.border }]}
            />
          </View>
        ))}

        <Text style={[styles.sublabel, { color: theme.textSecondary, marginTop: 8 }]}>KV Cache Type</Text>
        <View style={styles.pillRow}>
          {(['q4_0', 'q8_0', 'f16'] as KvCacheType[]).map((kv) => (
            <TouchableOpacity
              key={kv}
              onPress={() => {
                setOverride('kvCacheTypeK', kv);
                setOverride('kvCacheTypeV', kv);
              }}
              style={[
                styles.pill,
                {
                  backgroundColor:
                    overrides.kvCacheTypeK === kv ? theme.accent : theme.surfaceElevated,
                },
              ]}
            >
              <Text
                style={{
                  color: overrides.kvCacheTypeK === kv ? '#FFFFFF' : theme.textPrimary,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {kv.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[styles.sublabel, { color: theme.textSecondary, marginTop: 8 }]}>Flash Attention</Text>
        <View style={styles.pillRow}>
          {(['auto', 'on', 'off'] as FlashAttentionMode[]).map((fa) => (
            <TouchableOpacity
              key={fa}
              onPress={() => setOverride('flashAttention', fa)}
              style={[
                styles.pill,
                {
                  backgroundColor:
                    overrides.flashAttention === fa ? theme.accent : theme.surfaceElevated,
                },
              ]}
            >
              <Text
                style={{
                  color: overrides.flashAttention === fa ? '#FFFFFF' : theme.textPrimary,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {fa.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={[styles.toggleRow, { marginTop: 10 }]}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>Memory Mapping (mmap)</Text>
          <Switch
            value={overrides.useMmap ?? true}
            onValueChange={(v: boolean) => setOverride('useMmap', v)}
          />
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
          Privacy & Hugging Face Access
        </Text>
        <View style={styles.toggleRow}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>
            Allow Network for Model Downloads Only
          </Text>
          <Switch
            value={settings.allowNetworkForDownloads}
            onValueChange={(v: boolean) => updateSettings({ allowNetworkForDownloads: v })}
          />
        </View>
        <Text style={[styles.hint, { color: theme.success }]}>
          Telemetry & Prompt Collection: Permanently Disabled (Offline-First Guarantee).
        </Text>

        <Text style={[styles.sublabel, { color: theme.textSecondary, marginTop: 10 }]}>
          Hugging Face Token ({hasHfToken ? 'Stored Securely in Keychain' : 'Not Configured'})
        </Text>
        <View style={styles.tokenRow}>
          <TextInput
            secureTextEntry
            value={hfTokenInput}
            onChangeText={setHfTokenInput}
            placeholder="hf_... (optional, for gated repos)"
            placeholderTextColor={theme.textMuted}
            style={[styles.tokenInput, { color: theme.textPrimary, borderColor: theme.border }]}
          />
          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: theme.accent }]}
            onPress={() => {
              saveHuggingFaceToken(hfTokenInput);
              setHfTokenInput('');
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>Save</Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16 },
  heading: { fontSize: 24, fontWeight: '800', marginBottom: 14 },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  label: { fontSize: 13, fontWeight: '600' },
  sublabel: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  hint: { fontSize: 12, marginBottom: 8 },
  pillRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  pill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  numInput: { width: 110, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, fontSize: 13 },
  tokenRow: { flexDirection: 'row', gap: 8 },
  tokenInput: { flex: 1, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, fontSize: 13 },
  saveBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8, justifyContent: 'center' },
});
