import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { BenchmarkRunner } from '../benchmark/BenchmarkRunner';
import { MetricBadge } from '../components/MetricBadge';
import { useAppStore } from '../state/useAppStore';
import { formatBytes } from '../theme/tokens';
import { useResponsiveLayout } from '../theme/useResponsiveLayout';

export const PerformanceScreen: React.FC = () => {
  const { theme } = useResponsiveLayout();
  const benchmarks = useAppStore((s) => s.benchmarks);
  const benchmarkStatus = useAppStore((s) => s.benchmarkStatus);
  const comparisonRows = BenchmarkRunner.compareRecords(benchmarks);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.heading, { color: theme.textPrimary }]}>Performance & Benchmarks</Text>
      <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
        All figures below are directly measured on this device. Theoretical estimates are never mixed with measured benchmarks.
      </Text>

      {benchmarkStatus && (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.accent }]}>
          <Text style={{ color: theme.accent, fontWeight: '700' }}>{benchmarkStatus}</Text>
        </View>
      )}

      {comparisonRows.length === 0 ? (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.empty, { color: theme.textMuted }]}>
            No measured benchmarks recorded yet. Load an installed GGUF model and run a repeatable benchmark to compare quantizations on your hardware.
          </Text>
        </View>
      ) : (
        comparisonRows.map((row, idx) => (
          <View
            key={`${row.modelName}-${row.quantization}-${idx}`}
            style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              {row.modelName} · {row.quantization}
            </Text>
            <Text style={[styles.meta, { color: theme.textSecondary }]}>
              Backend: {row.backend} · Context: {row.contextLength} · Stability:{' '}
              {row.contextStabilityPassed ? 'Passed' : 'Context Full'}
            </Text>
            <View style={styles.badgeWrap}>
              <MetricBadge
                label="Generation"
                value={`${row.generationTokensPerSec} tok/s`}
                source="measured"
                theme={theme}
              />
              <MetricBadge
                label="Prompt Prefill"
                value={`${row.promptTokensPerSec} tok/s`}
                source="measured"
                theme={theme}
              />
              <MetricBadge
                label="Load Time"
                value={`${row.loadTimeMs} ms`}
                source="measured"
                theme={theme}
              />
              <MetricBadge
                label="Peak RAM"
                value={formatBytes(row.peakMemoryBytes)}
                source="measured"
                theme={theme}
              />
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16 },
  heading: { fontSize: 24, fontWeight: '800' },
  subtitle: { fontSize: 13, marginTop: 4, marginBottom: 14 },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 12 },
  title: { fontSize: 16, fontWeight: '700' },
  meta: { fontSize: 12, marginTop: 3 },
  badgeWrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
  empty: { fontSize: 13, lineHeight: 20 },
});
