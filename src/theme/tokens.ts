export interface ThemePalette {
  mode: 'light' | 'dark';
  bg: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  borderSubtle: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  userBubbleBg: string;
  userBubbleBorder: string;
  assistantBubbleBg: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  codeBg: string;
  codeHeaderBg: string;
  inlineCodeBg: string;
  overlayBackdrop: string;
}

export const LIGHT_THEME: ThemePalette = {
  mode: 'light',
  bg: '#F4F6F9',
  surface: '#FFFFFF',
  surfaceElevated: '#EDF1F6',
  border: '#D7DFE9',
  borderSubtle: '#E6ECF3',
  textPrimary: '#0F172A',
  textSecondary: '#334155',
  textMuted: '#64748B',
  accent: '#0D9488',
  accentSoft: '#CCFBF1',
  accentText: '#FFFFFF',
  userBubbleBg: '#0D9488',
  userBubbleBorder: '#0F766E',
  assistantBubbleBg: '#FFFFFF',
  success: '#15803D',
  successSoft: '#DCFCE7',
  warning: '#B45309',
  warningSoft: '#FEF3C7',
  danger: '#B91C1C',
  dangerSoft: '#FEE2E2',
  codeBg: '#0F172A',
  codeHeaderBg: '#1E293B',
  inlineCodeBg: '#E2E8F0',
  overlayBackdrop: 'rgba(15, 23, 42, 0.45)',
};

export const DARK_THEME: ThemePalette = {
  mode: 'dark',
  bg: '#090E14',
  surface: '#111923',
  surfaceElevated: '#182433',
  border: '#243447',
  borderSubtle: '#1B2838',
  textPrimary: '#F1F5F9',
  textSecondary: '#CBD5E1',
  textMuted: '#8FA3B8',
  accent: '#2DD4BF',
  accentSoft: '#133D3B',
  accentText: '#042F2E',
  userBubbleBg: '#123A3B',
  userBubbleBorder: '#1F5E5E',
  assistantBubbleBg: '#111923',
  success: '#4ADE80',
  successSoft: '#123322',
  warning: '#FBBF24',
  warningSoft: '#3B2B10',
  danger: '#F87171',
  dangerSoft: '#3B161B',
  codeBg: '#060A0F',
  codeHeaderBg: '#0F1722',
  inlineCodeBg: '#1E2D3D',
  overlayBackdrop: 'rgba(2, 6, 12, 0.68)',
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
