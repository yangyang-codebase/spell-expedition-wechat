import type { SafeAreaInsets, SafeAreaRect } from "./IPlatformAdapter";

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

export const ZERO_SAFE_AREA_INSETS: SafeAreaInsets = Object.freeze({ left: 0, right: 0, bottom: 0 });
/** Insets larger than this share of the screen are treated as bogus platform data. */
const MAX_SAFE_AREA_INSET_RATIO = 0.25;

/**
 * Converts a platform safe-area rectangle (left/right/bottom are coordinates) into edge insets.
 * Missing or implausible values fall back to zero.
 */
export function readSafeAreaInsets(
  screenWidth: number,
  screenHeight: number,
  safeArea: { readonly left?: number; readonly right?: number; readonly bottom?: number } | undefined,
): SafeAreaInsets {
  if (!safeArea) return ZERO_SAFE_AREA_INSETS;
  const clampInset = (value: number | undefined, dimension: number): number => {
    if (value === undefined || !Number.isFinite(value) || !Number.isFinite(dimension) || dimension <= 0) return 0;
    if (value <= 0 || value > dimension * MAX_SAFE_AREA_INSET_RATIO) return 0;
    return value;
  };
  return {
    left: clampInset(safeArea.left, screenWidth),
    right: clampInset(safeArea.right === undefined ? undefined : screenWidth - safeArea.right, screenWidth),
    bottom: clampInset(safeArea.bottom === undefined ? undefined : screenHeight - safeArea.bottom, screenHeight),
  };
}

/** Scales platform-pixel insets into the 375px-high logical UI space. */
export function logicalSafeAreaInsets(insets: SafeAreaInsets | undefined, scale: number): SafeAreaInsets {
  if (!insets || !Number.isFinite(scale) || scale <= 0) return ZERO_SAFE_AREA_INSETS;
  return {
    left: Math.max(0, insets.left / scale),
    right: Math.max(0, insets.right / scale),
    bottom: Math.max(0, insets.bottom / scale),
  };
}
