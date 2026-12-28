import { useColorScheme, useWindowDimensions } from 'react-native';
import { useAppStore } from '../state/useAppStore';
import {
  computeResponsiveMetrics,
  DeviceSizeClass,
  ResponsiveMetrics,
} from './responsiveMetrics';
import { DARK_THEME, LIGHT_THEME, ThemePalette } from './tokens';

export type { DeviceSizeClass, ResponsiveMetrics };
export { computeResponsiveMetrics };

export interface ResponsiveLayout extends ResponsiveMetrics {
  theme: ThemePalette;
}

export function useResponsiveLayout(): ResponsiveLayout {
  const { width, height } = useWindowDimensions();
  const systemScheme = useColorScheme();
  const themeSetting = useAppStore((s) => s.settings.theme);

  const metrics = computeResponsiveMetrics(width, height);
  const resolvedDark =
    themeSetting === 'dark' || (themeSetting === 'system' && systemScheme === 'dark');

  return {
    ...metrics,
    theme: resolvedDark ? DARK_THEME : LIGHT_THEME,
  };
}
