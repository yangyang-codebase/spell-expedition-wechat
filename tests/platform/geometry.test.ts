import { describe, expect, it, vi } from "vitest";
import {
  calculateTopBarInsets,
  clampDevicePixelRatio,
  logicalSafeAreaInsets,
  MAX_DEVICE_PIXEL_RATIO,
  readSafeAreaInsets,
} from "../../src/platform/geometry";
import { WeChatAdapter } from "../../src/platform/WeChatAdapter";

describe("platform screen geometry", () => {
  it("clamps device pixel ratio to the supported range", () => {
    expect(clampDevicePixelRatio(1)).toBe(1);
    expect(clampDevicePixelRatio(1.5)).toBe(1.5);
    expect(clampDevicePixelRatio(3)).toBe(MAX_DEVICE_PIXEL_RATIO);
    expect(clampDevicePixelRatio(0)).toBe(1);
    expect(clampDevicePixelRatio(Number.NaN)).toBe(1);
  });

  it("moves a top bar below the safe area and capsule rectangle", () => {
    expect(
      calculateTopBarInsets(375, 24, { x: 275, y: 12, width: 88, height: 32 }),
    ).toEqual({ top: 52, right: 108 });
  });

  it("uses safe-area padding when no capsule rectangle is available", () => {
    expect(calculateTopBarInsets(375, 20, null)).toEqual({ top: 20, right: 12 });
    expect(calculateTopBarInsets(375, 0, null)).toEqual({ top: 12, right: 12 });
  });

  it("falls back to system info and caps WeChat canvas pixel ratio", () => {
    const setTransform = vi.fn();
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ setTransform }) as unknown as CanvasRenderingContext2D),
    };
    const api = {
      createCanvas: () => canvas,
      getWindowInfo: () => {
        throw new Error("getWindowInfo is not available on this runtime");
      },
      getSystemInfoSync: () => ({
        screenWidth: 375,
        screenHeight: 667,
        pixelRatio: 3,
        statusBarHeight: 24,
      }),
      getMenuButtonBoundingClientRect: () => ({ x: 275, y: 12, width: 88, height: 32 }),
    };

    const adapter = new WeChatAdapter(api);

    expect(adapter.getScreenInfo()).toEqual({
      width: 375,
      height: 667,
      dpr: 2,
      safeAreaTop: 24,
      menuButtonRect: { x: 275, y: 12, width: 88, height: 32 },
      safeAreaInsets: { left: 0, right: 0, bottom: 0 },
    });
    expect(adapter.getCanvas()).toMatchObject({ width: 750, height: 1334 });
    expect(setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
  });

  it("forwards WeChat hide events to registered listeners", () => {
    let emitHide: (() => void) | undefined;
    let emitShow: (() => void) | undefined;
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ setTransform: vi.fn() }) as unknown as CanvasRenderingContext2D,
    };
    const api = {
      createCanvas: () => canvas,
      getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 1 }),
      onHide: (listener: () => void) => {
        emitHide = listener;
      },
      onShow: (listener: () => void) => {
        emitShow = listener;
      },
    };
    const adapter = new WeChatAdapter(api);
    const hideListener = vi.fn();
    const showListener = vi.fn();

    adapter.onHide(hideListener);
    adapter.onShow(showListener);
    emitHide?.();
    emitShow?.();

    expect(hideListener).toHaveBeenCalledOnce();
    expect(showListener).toHaveBeenCalledOnce();
  });

  it("reads the top edge from the WeChat safeArea.top field", () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ setTransform: vi.fn() }) as unknown as CanvasRenderingContext2D,
    };
    const adapter = new WeChatAdapter({
      createCanvas: () => canvas,
      getWindowInfo: () => ({
        windowWidth: 375,
        windowHeight: 667,
        pixelRatio: 2,
        safeArea: { top: 28 },
      }),
    });

    expect(adapter.getScreenInfo().safeAreaTop).toBe(28);
  });
  it("reads landscape left, right, and bottom safe-area insets from WeChat window info", () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ setTransform: vi.fn() }) as unknown as CanvasRenderingContext2D,
    };
    const adapter = new WeChatAdapter({
      createCanvas: () => canvas,
      getWindowInfo: () => ({
        windowWidth: 844,
        windowHeight: 390,
        pixelRatio: 3,
        statusBarHeight: 0,
        safeArea: { left: 47, right: 797, top: 0, bottom: 369 },
      }),
      getMenuButtonBoundingClientRect: () => ({ x: 700, y: 10, width: 87, height: 32 }),
    });
    expect(adapter.getScreenInfo().safeAreaInsets).toEqual({ left: 47, right: 47, bottom: 21 });
  });

  it("ignores missing or implausible safe-area values", () => {
    expect(readSafeAreaInsets(844, 390, undefined)).toEqual({ left: 0, right: 0, bottom: 0 });
    expect(readSafeAreaInsets(844, 390, { left: Number.NaN, right: 900, bottom: 10 }))
      .toEqual({ left: 0, right: 0, bottom: 0 });
    expect(logicalSafeAreaInsets({ left: 47, right: 47, bottom: 21 }, 390 / 375))
      .toEqual({ left: 47 / (390 / 375), right: 47 / (390 / 375), bottom: 21 / (390 / 375) });
  });
});
