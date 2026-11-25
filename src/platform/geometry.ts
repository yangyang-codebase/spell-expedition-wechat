import type { SafeAreaRect } from "./IPlatformAdapter";

export const MAX_DEVICE_PIXEL_RATIO = 2;

export interface TopBarInsets {
  readonly top: number;
  readonly right: number;
}

export function clampDevicePixelRatio(requestedDpr: number): number {
  if (!Number.isFinite(requestedDpr) || requestedDpr <= 0) {
    return 1;
  }

  return Math.min(requestedDpr, MAX_DEVICE_PIXEL_RATIO);
}

export function calculateTopBarInsets(
  screenWidth: number,
  safeAreaTop: number,
  menuButtonRect: SafeAreaRect | null,
  edgePadding = 12,
  menuGap = 8,
): TopBarInsets {
  if (!menuButtonRect) {
    return {
      top: Math.max(safeAreaTop, edgePadding),
      right: edgePadding,
    };
  }

  return {
    top: Math.max(safeAreaTop, menuButtonRect.y + menuButtonRect.height + menuGap),
    right: Math.max(edgePadding, screenWidth - menuButtonRect.x + menuGap),
  };
}
