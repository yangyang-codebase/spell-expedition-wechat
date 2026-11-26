import { describe, expect, it } from "vitest";
import { calculateUiLayout } from "../../../src/renderer/ui/UiLayout";
import { createSnapshot, createViewport, rectanglesOverlap } from "./testSupport";

describe("UI layout", () => {
  it("keeps the HUD, pause button, and task banner clear of the notch and menu capsule", () => {
    const viewport = createViewport();
    const layout = calculateUiLayout(viewport, createSnapshot({
      task: {
        id: "t_zone",
        name: "守住区域",
        position: { x: 800, y: 500 },
        radiusPx: 60,
        round: 1,
        directionFromPlayer: { x: 1, y: 0 },
        secondsRemaining: 30,
        progress: 0.5,
        requiredProgress: 1,
      },
    }));
    const capsule = viewport.menuButtonRect!;
    const topRegions = [
      layout.hud,
      layout.pause.rect,
    ];
    for (const region of topRegions) {
      expect(rectanglesOverlap(region, capsule)).toBe(false);
      expect(region.y).toBeGreaterThanOrEqual(viewport.safeAreaTop);
    }
    expect(layout.task).toBeDefined();
    expect(rectanglesOverlap(layout.task!, capsule)).toBe(false);
    expect(layout.pause.rect.x + layout.pause.rect.width).toBeLessThanOrEqual(layout.width - 12);
  });

  it("places only the two unlocked manual-skill slots in the lower-right thumb area", () => {
    const snapshot = createSnapshot({
      player: {
        ...createSnapshot().player,
        skills: [
          { skillId: "s_holy", phase: "ready", durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
          { skillId: "s_life", phase: "cooldown", durationRemainingSec: 0, cooldownRemainingSec: 20, reflectionLayers: 0 },
          { skillId: "s_demon", phase: "ready", durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
        ],
      },
    });
    const layout = calculateUiLayout(createViewport(), snapshot);
    expect(layout.skills).toHaveLength(2);
    expect(layout.skills.every(({ center }) => center.x > layout.width / 2)).toBe(true);
    expect(layout.skills.every(({ center }) => center.y > layout.height * 0.55)).toBe(true);
  });

  it("adapts canvas scale and modal bounds to a narrower viewport", () => {
    const layout = calculateUiLayout(
      { ...createViewport(), width: 300, height: 600, dpr: 3 },
      createSnapshot({ pendingModal: { type: "pause" } }),
    );
    expect(layout.scale).toBeCloseTo(0.8);
    expect(layout.pixelScale).toBeCloseTo(1.6);
    expect(layout.modal?.rect.x).toBeGreaterThanOrEqual(0);
    expect(layout.modal?.buttons).toHaveLength(3);
  });

  it("keeps both settlement buttons within the portrait viewport", () => {
    const layout = calculateUiLayout(createViewport(), createSnapshot({
      pendingModal: {
        type: "settlement",
        result: {
          outcome: "defeat",
          survivalSeconds: 90,
          finalLevel: 8,
          killCount: 12,
          metaGoldEarned: 20,
          completedTaskCount: 0,
          timedOutTaskCount: 0,
          completedTaskIds: [],
          timedOutTaskIds: [],
          damageBySource: { weapon: 0, reflection: 0, plant: 0 },
          damageSharePct: { weapon: 0, reflection: 0, plant: 0 },
          damageTakenBySource: { collision: 0, projectile: 0, boss_red_area: 0, self_destruct: 0 },
          damageByWeapon: {},
          weaponDamageSharePct: {},
          peakVisibleEntityCount: 0,
          bossRedAreaAttackCount: 0,
          bossRedAreaHitCount: 0,
          bossRedAreaMitigatedHitCount: 0,
        },
      },
    }));
    expect(layout.modal?.buttons.map(({ action }) => action.type)).toEqual(["restart", "return_menu"]);
    expect(layout.modal?.buttons.every(({ rect }) => rect.y + rect.height <= layout.height)).toBe(true);
  });
});
