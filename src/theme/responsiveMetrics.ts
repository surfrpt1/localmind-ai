export type DeviceSizeClass =
  | 'compact_phone'
  | 'phone'
  | 'tablet_portrait'
  | 'tablet_landscape';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  sizeClass: DeviceSizeClass;
  isCompactPhone: boolean;
  isTablet: boolean;
  isLandscape: boolean;
  columns: number;
  sidebarWidth: number;
  showPersistentSidebar: boolean;
  contentMaxWidth: number;
  horizontalPadding: number;
}

/**
 * Pure responsive breakpoint computation tested across:
 * - Small Android phones (e.g. 360x740 -> compact_phone)
 * - Standard/large phones & iPhones (e.g. 390x844, 430x932 -> phone)
 * - iPad Air 5 portrait (820x1180 -> tablet_portrait)
 * - iPad Air 5 landscape & larger tablets (1180x820, 1366x1024 -> tablet_landscape)
 */
export function computeResponsiveMetrics(width: number, height: number): ResponsiveMetrics {
  const safeW = Math.max(320, width);
  const safeH = Math.max(320, height);
  const shortestSide = Math.min(safeW, safeH);
  const isLandscape = safeW > safeH;
  const isTablet = shortestSide >= 600 || safeW >= 768;
  const isCompactPhone = !isTablet && safeW < 380;

  let sizeClass: DeviceSizeClass;
  if (isTablet) {
    sizeClass = isLandscape ? 'tablet_landscape' : 'tablet_portrait';
  } else if (isCompactPhone) {
    sizeClass = 'compact_phone';
  } else {
    sizeClass = 'phone';
  }

  const showPersistentSidebar = isTablet && isLandscape;
  // Compact docked drawer on iPad landscape so chat retains maximum readable width.
  const sidebarWidth = showPersistentSidebar
    ? safeW >= 1280
      ? 260
      : safeW >= 1024
        ? 244
        : 224
    : 0;
  const columns = isTablet ? 2 : 1;
  const contentMaxWidth = isTablet ? 860 : safeW;
  const horizontalPadding = isCompactPhone ? 12 : isTablet ? 24 : 16;

  return {
    width: safeW,
    height: safeH,
    sizeClass,
    isCompactPhone,
    isTablet,
    isLandscape,
    columns,
    sidebarWidth,
    showPersistentSidebar,
    contentMaxWidth,
    horizontalPadding,
  };
}
