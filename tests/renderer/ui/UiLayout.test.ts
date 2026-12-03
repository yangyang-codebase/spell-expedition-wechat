import { describe, expect, it } from "vitest";
import { calculateUiLayout } from "../../../src/renderer/ui/UiLayout";
import { createResult, createSnapshot, createViewport, rectanglesOverlap } from "./testSupport";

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
    const topRegions = [layout.hud, layout.timer, layout.pause.rect];
    for (const region of topRegions) {
      expect(rectanglesOverlap(region, capsule)).toBe(false);
      expect(region.y).toBeGreaterThanOrEqual(viewport.safeAreaTop);
    }
    expect(layout.task).toBeDefined();
    expect(rectanglesOverlap(layout.task!, capsule)).toBe(false);
    expect(layout.pause.rect).toMatchObject({ width: 34, height: 32, y: 20, x: 508 });
    expect(layout.hud).toMatchObject({ x: 10, y: 20, width: 204, height: 44 });
    expect(layout.timer.width).toBe(156);
    expect(layout.timer.height).toBe(22);
    expect(layout.task).toMatchObject({ width: 220, height: 24, y: 46 });
    expect(layout.task!.y + layout.task!.height).toBeLessThanOrEqual(75);
    expect(layout.weaponChips).toHaveLength(6);
    expect(layout.weaponChips.every(({ width, height }) => width === 32 && height === 14)).toBe(true);
    expect(layout.weaponChips[0]!.y).toBe(layout.hud.y + layout.hud.height + 3);
    expect(layout.weaponChips[5]!.x + layout.weaponChips[5]!.width - layout.weaponChips[0]!.x).toBe(202);
    expect(layout.topInset).toBe(70);
    expect(layout.hud.x + layout.hud.width).toBeLessThan(layout.timer.x);
    expect(layout.timer.x + layout.timer.width).toBeLessThan(layout.pause.rect.x);
    expect(layout.task!.x + layout.task!.width).toBeLessThan(layout.pause.rect.x);
    expect(layout.weaponChips.every((chip) => !rectanglesOverlap(chip, layout.task!))).toBe(true);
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
    expect(layout.scale).toBeCloseTo(1.6);
    expect(layout.pixelScale).toBeCloseTo(3.2);
    expect(layout.modal?.rect.x).toBeGreaterThanOrEqual(0);
    expect(layout.modal?.buttons).toHaveLength(4);
    expect(layout.hud.width).toBeGreaterThanOrEqual(0);
    expect(layout.timer.width).toBeGreaterThanOrEqual(0);
    expect(layout.task?.width ?? 0).toBeGreaterThanOrEqual(0);
    expect(layout.weaponChips.every(({ x, y, width, height }) =>
      [x, y, width, height].every(Number.isFinite) && width >= 0 && height >= 0 && x + width <= layout.width,
    )).toBe(true);
  });

  it("keeps both settlement buttons within the landscape viewport", () => {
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

  it("keeps HUD, pause, skills, and every modal inside 667×375 and 844×390 screens", () => {
    const viewportSizes = [
      { width: 667, height: 375 },
      { width: 844, height: 390 },
    ];
    const modals = [
      { type: "upgrade_choice" as const, cards: [
        { type: "buff" as const, cardId: "one", buffId: "b_dmg", name: "全局伤害", rarity: "common" as const },
        { type: "buff" as const, cardId: "two", buffId: "b_spd", name: "移动速度", rarity: "rare" as const },
        { type: "buff" as const, cardId: "three", buffId: "b_hp", name: "最大生命", rarity: "epic" as const },
      ] },
      { type: "skill_choice" as const, availableSkillIds: ["s_demon", "s_holy", "s_life"], choiceCount: 3 as const, playerLevel: 4 },
      { type: "skill_choice" as const, availableSkillIds: ["s_demon", "s_holy", "s_life"], choiceCount: 2 as const, playerLevel: 12 },
      { type: "treasure_choice" as const, cards: [
        { type: "buff" as const, cardId: "treasure-one", buffId: "b_spd", name: "移动速度", rarity: "rare" as const },
        { type: "buff" as const, cardId: "treasure-two", buffId: "b_luck", name: "幸运值", rarity: "legendary" as const },
        { type: "buff" as const, cardId: "treasure-three", buffId: "b_hp", name: "最大生命", rarity: "epic" as const },
      ] },
      { type: "pause" as const },
    ];

    for (const size of viewportSizes) {
      const viewport = {
        ...createViewport(),
        ...size,
        menuButtonRect: { x: size.width - 108, y: 12, width: 96, height: 32 },
      };
      const idle = calculateUiLayout(viewport, createSnapshot());
      expect(idle.hud.x + idle.hud.width).toBeLessThanOrEqual(idle.timer.x);
      expect(idle.timer.x + idle.timer.width).toBeLessThanOrEqual(idle.pause.rect.x);
      expect(idle.skills.every(({ center, radius }) =>
        center.x - radius > idle.width / 2 && center.x + radius <= idle.width &&
        center.y - radius >= 0 && center.y + radius <= idle.height,
      )).toBe(true);
      const capsuleLogical = {
        x: viewport.menuButtonRect.x / idle.scale,
        y: viewport.menuButtonRect.y / idle.scale,
        width: viewport.menuButtonRect.width / idle.scale,
        height: viewport.menuButtonRect.height / idle.scale,
      };
      expect(rectanglesOverlap(idle.hud, capsuleLogical)).toBe(false);
      expect(rectanglesOverlap(idle.timer, capsuleLogical)).toBe(false);
      expect(rectanglesOverlap(idle.pause.rect, capsuleLogical)).toBe(false);
      expect(idle.timer.y).toBeGreaterThanOrEqual(Math.max(8, viewport.safeAreaTop / idle.scale));

      const taskLayout = calculateUiLayout(viewport, createSnapshot({ task: {
        id: "t_zone",
        name: "守住区域",
        position: { x: 800, y: 500 },
        radiusPx: 60,
        round: 1,
        directionFromPlayer: { x: 1, y: 0 },
        secondsRemaining: 30,
        progress: 0.5,
        requiredProgress: 1,
      } }));
      expect(taskLayout.task).toBeDefined();
      expect(taskLayout.task!.y + taskLayout.task!.height).toBeLessThanOrEqual(75);
      expect(rectanglesOverlap(taskLayout.hud, taskLayout.timer)).toBe(false);
      expect(rectanglesOverlap(taskLayout.timer, taskLayout.pause.rect)).toBe(false);
      expect(rectanglesOverlap(taskLayout.task!, taskLayout.pause.rect)).toBe(false);
      expect(taskLayout.weaponChips.every((chip) => !rectanglesOverlap(chip, taskLayout.task!))).toBe(true);
      expect(rectanglesOverlap(taskLayout.task!, capsuleLogical)).toBe(false);

      for (const pendingModal of [...modals, {
        type: "settlement" as const,
        result: createResult("victory"),
      }]) {
        const layout = calculateUiLayout(viewport, createSnapshot({ pendingModal }));
        const modal = layout.modal!;
        expect(layout.attributesButton).toBeUndefined();
        expect(modal.rect.x).toBeGreaterThanOrEqual(0);
        expect(modal.rect.y).toBeGreaterThanOrEqual(0);
        expect(modal.rect.x + modal.rect.width).toBeLessThanOrEqual(layout.width);
        expect(modal.rect.y + modal.rect.height).toBeLessThanOrEqual(layout.height);
        expect(modal.buttons.every(({ rect }) =>
          rect.x >= modal.rect.x && rect.y >= modal.rect.y &&
          rect.x + rect.width <= modal.rect.x + modal.rect.width &&
          rect.y + rect.height <= modal.rect.y + modal.rect.height,
        )).toBe(true);
        if (modal.damageRows) {
          expect(modal.damageRows).toHaveLength(9);
          expect(modal.damageRows[1]!.y - modal.damageRows[0]!.y).toBe(25);
          expect(modal.damageRows.every(({ x, y, width, height }) =>
            x >= modal.rect.x && y >= modal.rect.y &&
            x + width <= modal.rect.x + modal.rect.width &&
            y + height <= modal.rect.y + modal.rect.height,
          )).toBe(true);
          expect(modal.buttons.every(({ rect }) => modal.damageRows!.every((row) =>
            !rectanglesOverlap(rect, row),
          ))).toBe(true);
          expect(modal.rect.y).toBeGreaterThanOrEqual(
            viewport.menuButtonRect.y / layout.scale + viewport.menuButtonRect.height / layout.scale + 8,
          );
        }
      }
    }
  });

  it("places the attribute entry beside pause and keeps the panel inside all safe edges", () => {
    const viewports = [
      createViewport(),
      {
        ...createViewport(),
        width: 844,
        height: 390,
        safeAreaTop: 0,
        menuButtonRect: { x: 844 - 47 - 96, y: 10, width: 87, height: 32 },
        safeAreaInsets: { left: 47, right: 47, bottom: 21 },
      },
    ];

    for (const viewport of viewports) {
      const idle = calculateUiLayout(viewport, createSnapshot());
      expect(idle.attributesButton).toBeDefined();
      expect(idle.attributesButton!.rect.x + idle.attributesButton!.rect.width)
        .toBeLessThan(idle.pause.rect.x);
      expect(rectanglesOverlap(idle.attributesButton!.rect, idle.pause.rect)).toBe(false);
      expect(rectanglesOverlap(idle.attributesButton!.rect, viewport.menuButtonRect!)).toBe(false);

      const open = calculateUiLayout(viewport, createSnapshot({ pendingModal: { type: "pause" } }), true);
      const panel = open.attributesPanel!.rect;
      const scale = open.scale;
      expect(open.modal).toBeUndefined();
      expect(panel.x).toBeGreaterThanOrEqual((viewport.safeAreaInsets?.left ?? 0) / scale);
      expect(panel.x + panel.width).toBeLessThanOrEqual(open.width - (viewport.safeAreaInsets?.right ?? 0) / scale);
      expect(panel.y).toBeGreaterThanOrEqual(
        viewport.menuButtonRect!.y / scale + viewport.menuButtonRect!.height / scale,
      );
      expect(panel.y + panel.height).toBeLessThanOrEqual(open.height - (viewport.safeAreaInsets?.bottom ?? 0) / scale);
      expect(rectanglesOverlap(panel, {
        x: viewport.menuButtonRect!.x / scale,
        y: viewport.menuButtonRect!.y / scale,
        width: viewport.menuButtonRect!.width / scale,
        height: viewport.menuButtonRect!.height / scale,
      })).toBe(false);
      const capsuleSafeTop = Math.max(
        viewport.safeAreaTop / scale,
        viewport.menuButtonRect!.y / scale + viewport.menuButtonRect!.height / scale + 8,
      );
      const weaponChipsBottom = Math.max(...open.weaponChips.map((chip) => chip.y + chip.height));
      expect(panel.y).toBeGreaterThanOrEqual(Math.max(capsuleSafeTop, weaponChipsBottom + 4));
      expect(open.attributesPanel!.close!.rect.x + open.attributesPanel!.close!.rect.width)
        .toBeLessThanOrEqual(panel.x + panel.width);
    }
  });

  it("lays out Tab peek without a close button and gives priority to gameplay modals", () => {
    for (const viewport of [
      createViewport(),
      {
        ...createViewport(),
        width: 844,
        height: 390,
        safeAreaTop: 0,
        menuButtonRect: { x: 844 - 47 - 96, y: 10, width: 87, height: 32 },
        safeAreaInsets: { left: 47, right: 47, bottom: 21 },
      },
    ]) {
      const peek = calculateUiLayout(viewport, createSnapshot(), "peek");
      expect(peek.attributesMode).toBe("peek");
      expect(peek.attributesOpen).toBe(true);
      expect(peek.attributesPanel?.close).toBeUndefined();
      expect(peek.modal).toBeUndefined();

      const upgrade = calculateUiLayout(viewport, createSnapshot({
        pendingModal: { type: "upgrade_choice", cards: [] },
      }), "peek");
      expect(upgrade.attributesOpen).toBe(false);
      expect(upgrade.attributesPanel).toBeUndefined();
      expect(upgrade.modal?.modal.type).toBe("upgrade_choice");
    }
  });
});
