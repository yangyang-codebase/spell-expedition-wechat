import { describe, expect, it } from "vitest";
import { ComplianceRenderer } from "../../../src/renderer/compliance/ComplianceRenderer";
import { calculateComplianceLayout } from "../../../src/renderer/compliance/ComplianceLayout";
import { ComplianceState, PRIVACY_ACK_STORAGE_KEY } from "../../../src/renderer/compliance/ComplianceState";
import type { UiViewport } from "../../../src/renderer/ui/UiLayout";

const viewport: UiViewport = {
  width: 667,
  height: 375,
  dpr: 2,
  safeAreaTop: 20,
  menuButtonRect: { x: 550, y: 8, width: 105, height: 32 },
};

describe("compliance panels", () => {
  it("requires first-launch privacy acknowledgement and persists it under an independent key", () => {
    const storage = new Map<string, unknown>();
    const port = {
      getLocalValue: <Value>(key: string) => (storage.get(key) as Value | undefined) ?? null,
      setLocalValue: <Value>(key: string, value: Value) => { storage.set(key, value); },
    };
    const firstRun = new ComplianceState(port);
    expect(firstRun.panel).toBe("privacy");
    firstRun.acknowledgePrivacy();
    expect(storage.get(PRIVACY_ACK_STORAGE_KEY)).toBe(true);
    expect(new ComplianceState(port).panel).toBeUndefined();
  });

  it("keeps both panels below the notch and capsule and within landscape bounds", () => {
    for (const size of [
      { width: 667, height: 375 },
      { width: 844, height: 390 },
    ]) {
      const nextViewport: UiViewport = {
        ...viewport,
        ...size,
        menuButtonRect: { x: size.width - 108, y: 12, width: 96, height: 32 },
      };
      for (const kind of ["privacy", "age_rating"] as const) {
        const layout = calculateComplianceLayout(kind, nextViewport);
        const scale = nextViewport.height / 375;
        const capsuleBottom = nextViewport.menuButtonRect!.y / scale + nextViewport.menuButtonRect!.height / scale;
        expect(layout.panel.x).toBeGreaterThanOrEqual(0);
        expect(layout.panel.y).toBeGreaterThanOrEqual(0);
        expect(layout.panel.y).toBeGreaterThanOrEqual(capsuleBottom + 8);
        expect(layout.panel.width).toBeLessThanOrEqual(480);
        expect(layout.panel.y + layout.panel.height).toBeLessThanOrEqual(layout.height);
        expect(layout.buttons.every(({ rect }) =>
          rect.x >= layout.panel.x && rect.y >= layout.panel.y &&
          rect.x + rect.width <= layout.panel.x + layout.panel.width &&
          rect.y + rect.height <= layout.panel.y + layout.panel.height,
        )).toBe(true);
      }
    }
  });

  it("draws both compliance notices without real-time shadow blur", () => {
    let shadowBlurWrites = 0;
    const gradient = { addColorStop: () => undefined };
    const context = new Proxy({} as Record<string, unknown>, {
      get(_target, property) {
        if (property === "createRadialGradient" || property === "createLinearGradient") return () => gradient;
        return () => undefined;
      },
      set(target, property, value) {
        if (property === "shadowBlur") shadowBlurWrites += 1;
        target[String(property)] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const renderer = new ComplianceRenderer(context, viewport);

    expect(() => renderer.render("privacy")).not.toThrow();
    expect(() => renderer.render("age_rating")).not.toThrow();
    expect(shadowBlurWrites).toBe(0);
  });
});
