import { useColorScheme, useWindowDimensions } from 'react-native';
import { useAppStore } from '../state/useAppStore';
import { DARK_THEME, LIGHT_THEME, ThemePalette } from './tokens';

export interface ResponsiveLayout {
  width: number;
  height: number;
  isTablet: boolean;
  isLandscape: boolean;
  columns: number;
  sidebarWidth: number;
  theme: ThemePalette;
}

export function useResponsiveLayout(): ResponsiveLayout {
  const { width, height } = useWindowDimensions();
  const systemScheme = useColorScheme();
  const themeSetting = useAppStore((s) => s.settings.theme);

  const isTablet = Math.min(width, height) >= 600 || width >= 768;
  const isLandscape = width > height;
  const columns = isTablet ? (isLandscape ? 3 : 2) : 1;
  const sidebarWidth = isTablet ? 280 : 0;

  const resolvedDark =
    themeSetting === 'dark' || (themeSetting === 'system' && systemScheme === 'dark');

  return {
    width,
    height,
    isTablet,
    isLandscape,
    columns,
    sidebarWidth,
    theme: resolvedDark ? DARK_THEME : LIGHT_THEME,
  };
}
