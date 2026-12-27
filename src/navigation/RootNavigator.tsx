import React, { useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChatScreen } from '../screens/ChatScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { ModelsScreen } from '../screens/ModelsScreen';
import { PerformanceScreen } from '../screens/PerformanceScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { useResponsiveLayout } from '../theme/useResponsiveLayout';

export type NavTab = 'Home' | 'Chat' | 'Models' | 'Performance' | 'Settings';

const TABS: NavTab[] = ['Home', 'Chat', 'Models', 'Performance', 'Settings'];

/**
 * Adaptive 5-section navigation shell:
 * - Phone: Bottom tab bar
 * - Tablet (iPad / Android tablets): Left vertical navigation rail maximizing screen space
 */
export const RootNavigator: React.FC = () => {
  const { theme, isTablet } = useResponsiveLayout();
  const [activeTab, setActiveTab] = useState<NavTab>('Home');

  const renderScreen = () => {
    switch (activeTab) {
      case 'Home':
        return <HomeScreen onNavigate={(t) => setActiveTab(t as NavTab)} />;
      case 'Chat':
        return <ChatScreen />;
      case 'Models':
        return <ModelsScreen />;
      case 'Performance':
        return <PerformanceScreen />;
      case 'Settings':
        return <SettingsScreen />;
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <View style={[styles.shell, isTablet && styles.tabletShell]}>
        {isTablet && (
          <View style={[styles.rail, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.brand, { color: theme.accent }]}>LM</Text>
            {TABS.map((tab) => {
              const active = activeTab === tab;
              return (
                <TouchableOpacity
                  key={tab}
                  onPress={() => setActiveTab(tab)}
                  style={[
                    styles.railItem,
                    active && { backgroundColor: theme.accentSoft },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? theme.accent : theme.textSecondary,
                      fontWeight: active ? '700' : '500',
                      fontSize: 12,
                    }}
                  >
                    {tab}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <View style={styles.main}>{renderScreen()}</View>

        {!isTablet && (
          <View style={[styles.tabBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {TABS.map((tab) => {
              const active = activeTab === tab;
              return (
                <TouchableOpacity
                  key={tab}
                  onPress={() => setActiveTab(tab)}
                  style={styles.tabItem}
                >
                  <Text
                    style={{
                      color: active ? theme.accent : theme.textMuted,
                      fontWeight: active ? '700' : '500',
                      fontSize: 12,
                    }}
                  >
                    {tab}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  shell: { flex: 1, flexDirection: 'column' },
  tabletShell: { flexDirection: 'row' },
  main: { flex: 1 },
  rail: { width: 92, borderRightWidth: 1, paddingVertical: 14, alignItems: 'center', gap: 8 },
  brand: { fontSize: 18, fontWeight: '900', marginBottom: 10 },
  railItem: { width: 76, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  tabBar: { flexDirection: 'row', borderTopWidth: 1, paddingVertical: 10 },
  tabItem: { flex: 1, alignItems: 'center' },
});
