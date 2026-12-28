import React, { useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChatScreen } from '../screens/ChatScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { ModelsScreen } from '../screens/ModelsScreen';
import { PerformanceScreen } from '../screens/PerformanceScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { useResponsiveLayout } from '../theme/useResponsiveLayout';

export type NavTab = 'Chat' | 'Models' | 'Home' | 'Performance' | 'Settings';

interface NavItemConfig {
  id: NavTab;
  label: string;
  compactLabel: string;
  glyph: string;
}

const ALL_NAV_ITEMS: NavItemConfig[] = [
  { id: 'Chat', label: 'Chat', compactLabel: 'Chat', glyph: '◉' },
  { id: 'Models', label: 'Models', compactLabel: 'Models', glyph: '◈' },
  { id: 'Home', label: 'Overview', compactLabel: 'Device', glyph: '◫' },
  { id: 'Performance', label: 'Benchmarks', compactLabel: 'Bench', glyph: '⚡' },
  { id: 'Settings', label: 'Settings', compactLabel: 'Settings', glyph: '⚙' },
];

/**
 * Phones use a focused 4-tab bottom bar (Chat, Models, Bench, Settings) to avoid overcrowding;
 * Device Overview (Home) remains one tap away inside the Chat history drawer.
 * Tablets (iPad Air 5 & larger) display all 5 destinations on a clean left navigation rail.
 */
const PHONE_TABS: NavItemConfig[] = ALL_NAV_ITEMS.filter((item) => item.id !== 'Home');

export const RootNavigator: React.FC = () => {
  const { theme, isTablet, isCompactPhone } = useResponsiveLayout();
  const [activeTab, setActiveTab] = useState<NavTab>('Chat');

  const navigateTo = (tab: string) => {
    const valid = ALL_NAV_ITEMS.some((item) => item.id === tab);
    if (valid) {
      setActiveTab(tab as NavTab);
    }
  };

  const renderScreen = () => {
    switch (activeTab) {
      case 'Chat':
        return <ChatScreen onNavigate={navigateTo} />;
      case 'Models':
        return <ModelsScreen onNavigate={navigateTo} />;
      case 'Home':
        return <HomeScreen onNavigate={navigateTo} />;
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
            <View style={[styles.brandBadge, { backgroundColor: theme.accentSoft }]}>
              <Text style={[styles.brand, { color: theme.accent }]}>LM</Text>
            </View>
            {ALL_NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => setActiveTab(item.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.railItem,
                    active && { backgroundColor: theme.accentSoft },
                  ]}
                >
                  <Text
                    style={[
                      styles.railGlyph,
                      { color: active ? theme.accent : theme.textMuted },
                    ]}
                  >
                    {item.glyph}
                  </Text>
                  <Text
                    style={{
                      color: active ? theme.accent : theme.textSecondary,
                      fontWeight: active ? '700' : '500',
                      fontSize: 11,
                      marginTop: 2,
                    }}
                    numberOfLines={1}
                  >
                    {item.compactLabel}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <View style={styles.main}>
          {!isTablet && activeTab === 'Home' && (
            <View
              style={[
                styles.subHeader,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <TouchableOpacity
                onPress={() => setActiveTab('Chat')}
                style={[styles.backBtn, { backgroundColor: theme.surfaceElevated }]}
              >
                <Text style={[styles.backBtnText, { color: theme.accent }]}>← Chat</Text>
              </TouchableOpacity>
              <Text style={[styles.subHeaderTitle, { color: theme.textPrimary }]}>
                Device Overview
              </Text>
              <View style={{ width: 64 }} />
            </View>
          )}
          {renderScreen()}
        </View>

        {!isTablet && (
          <View
            style={[
              styles.tabBar,
              {
                backgroundColor: theme.surface,
                borderColor: theme.border,
                paddingHorizontal: isCompactPhone ? 4 : 10,
              },
            ]}
          >
            {PHONE_TABS.map((item) => {
              const active = activeTab === item.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => setActiveTab(item.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={styles.tabItem}
                >
                  <View
                    style={[
                      styles.tabPill,
                      active && { backgroundColor: theme.accentSoft },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabGlyph,
                        { color: active ? theme.accent : theme.textMuted },
                      ]}
                    >
                      {item.glyph}
                    </Text>
                    <Text
                      style={{
                        color: active ? theme.accent : theme.textMuted,
                        fontWeight: active ? '700' : '500',
                        fontSize: isCompactPhone ? 10 : 11,
                      }}
                      numberOfLines={1}
                    >
                      {item.compactLabel}
                    </Text>
                  </View>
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
  rail: {
    width: 82,
    borderRightWidth: 1,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 8,
  },
  brandBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  brand: { fontSize: 16, fontWeight: '900', letterSpacing: 0.5 },
  railItem: {
    width: 66,
    paddingVertical: 9,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railGlyph: { fontSize: 15 },
  subHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  backBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  subHeaderTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 6,
    paddingBottom: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    alignItems: 'center',
    minWidth: 64,
  },
  tabGlyph: {
    fontSize: 14,
    marginBottom: 2,
  },
});
