export interface ThemePalette {
  mode: 'light' | 'dark';
  bg: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  success: string;
  warning: string;
  danger: string;
  codeBg: string;
}

export const LIGHT_THEME: ThemePalette = {
  mode: 'light',
  bg: '#F6F7F9',
  surface: '#FFFFFF',
  surfaceElevated: '#EFF2F6',
  border: '#DCE2EA',
  textPrimary: '#0F172A',
  textSecondary: '#334155',
  textMuted: '#64748B',
  accent: '#0D9488',
  accentSoft: '#CCFBF1',
  success: '#15803D',
  warning: '#B45309',
  danger: '#B91C1C',
  codeBg: '#0F172A',
};

export const DARK_THEME: ThemePalette = {
  mode: 'dark',
  bg: '#0B1117',
  surface: '#121B24',
  surfaceElevated: '#1A2633',
  border: '#253545',
  textPrimary: '#F1F5F9',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  accent: '#2DD4BF',
  accentSoft: '#134E4A',
  success: '#4ADE80',
  warning: '#FBBF24',
  danger: '#F87171',
  codeBg: '#070B10',
};

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return 'Unavailable';
  }
  const abs = Math.abs(bytes);
  if (abs >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  if (abs >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MiB`;
  if (abs >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}
