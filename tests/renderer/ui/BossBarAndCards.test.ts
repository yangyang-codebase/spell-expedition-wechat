import { describe, expect, it } from "vitest";
import { waves } from "../../../src/config";
import { calculateUiLayout } from "../../../src/renderer/ui/UiLayout";
import { UiInputController } from "../../../src/renderer/ui/UiInputController";
import { UiRenderer } from "../../../src/renderer/ui/UiRenderer";
import { createMockContext, createResult, createSnapshot, createViewport, rectanglesOverlap } from "./testSupport";

const BOSS = {
  id: "boss-1", kind: "boss" as const, typeId: waves.boss.id, position: { x: 1300, y: 1200 },
  radiusPx: waves.boss.radiusPx, currentHp: 40000, maxHp: waves.boss.health, healthMultiplier: 1,
  boss: { phase: 2 as const, transitionSecondsRemaining: 0, transitionDurationSeconds: 2 },
};

describe("V1.1 battle UI", () => {
  it("places the Boss bar in the banner slot without overlapping the top bar", () => {
    const layout = calculateUiLayout(createViewport(), createSnapshot({ enemies: [BOSS] }));
    expect(layout.bossBar).toBeDefined();
    expect(layout.task).toBeUndefined();
    expect(rectanglesOverlap(layout.bossBar!, layout.timer)).toBe(false);
    expect(rectanglesOverlap(layout.bossBar!, layout.pause.rect)).toBe(false);
    expect(layout.topInset).toBe(layout.bossBar!.y + layout.bossBar!.height);
    expect(calculateUiLayout(createViewport(), createSnapshot()).bossBar).toBeUndefined();
  });

  it("names the Boss and its phase in the bar", () => {
    const labels: string[] = [];
    const main = createMockContext((method, args) => {
      if (method === "fillText") labels.push(String(args[0]));
    });
    new UiRenderer(main.context, createViewport()).render(createSnapshot({ enemies: [BOSS] }), new UiInputController());
    expect(labels).toContain("熔岩巨像");
    expect(labels).toContain("二阶段");
  });

  it("shows task completion and Boss progress on the settlement panel", () => {
    const labels: string[] = [];
    const main = createMockContext((method, args) => {
      if (method === "fillText") labels.push(String(args[0]));
    });
    new UiRenderer(main.context, createViewport()).render(createSnapshot({
      outcome: "defeat",
      result: { ...createResult("defeat"), bossPhaseReached: 2 },
    }), new UiInputController());
    expect(labels).toContain("3/4");
    expect(labels).toContain("二阶段");
    expect(main.shadowBlurWrites).toBe(0);
  });
});
