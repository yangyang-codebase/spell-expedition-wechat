import { describe, expect, it } from "vitest";
import { calculateWebCanvasSize, clientPointToScreen } from "../../src/platform/WebAdapter";

describe("WebAdapter landscape geometry", () => {
  it("fits a centered 16:9 canvas within the configured desktop limit", () => {
    expect(calculateWebCanvasSize(1920, 1080)).toEqual({ width: 960, height: 540 });
    const fitted = calculateWebCanvasSize(844, 390);
    expect(fitted.width).toBeCloseTo(390 * 16 / 9);
    expect(fitted.height).toBe(390);
    expect(calculateWebCanvasSize(390, 844)).toEqual({ width: 390, height: 219.375 });
  });

  it("maps client coordinates through the actual canvas rectangle without drift", () => {
    expect(clientPointToScreen(580, 290, {
      left: 100,
      top: 20,
      width: 960,
      height: 540,
    }, { width: 960, height: 540 })).toEqual({ x: 480, y: 270 });
    expect(clientPointToScreen(100, 20, {
      left: 100,
      top: 20,
      width: 0,
      height: 540,
    }, { width: 960, height: 540 })).toBeUndefined();
  });
});
