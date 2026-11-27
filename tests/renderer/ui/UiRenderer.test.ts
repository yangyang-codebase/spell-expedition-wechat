import { describe, expect, it } from "vitest";
import { game, skills, weapons } from "../../../src/config";
import { UiInputController } from "../../../src/renderer/ui/UiInputController";
import { UiRenderer } from "../../../src/renderer/ui/UiRenderer";
import { createMockContext, createResult, createSnapshot, createViewport } from "./testSupport";

describe("UI renderer", () => {
  it("shows all six weapon short names and levels in the compact HUD", () => {
    const labels: string[] = [];
    const main = createMockContext((method, args) => {
      if (method === "fillText") labels.push(String(args[0]));
    });
    const renderer = new UiRenderer(main.context, createViewport());
    const weapons = [
      ["w_missile", 1], ["w_fireball", 2], ["w_pulse", 3],
      ["w_meteor", 4], ["w_sword", 1], ["w_beam", 2],
    ] as const;
    renderer.render(createSnapshot({
      weapons: weapons.map(([weaponId, level]) => ({
        weaponId,
        level,
        position: { x: 600, y: 600 },
        sizePx: 12,
        damageMultiplier: 2 ** (level - 1),
      })),
    }), new UiInputController());

    expect(labels).toEqual(expect.arrayContaining(["飞弹1", "火球2", "脉冲3", "陨星4", "巨剑1", "射线2"]));
  });

  it("switches the HUD timer from Boss countdown to Boss battle and keeps survival time", () => {
    const labels: string[] = [];
    const main = createMockContext((method, args) => {
      if (method === "fillText") labels.push(String(args[0]));
    });
    const renderer = new UiRenderer(main.context, createViewport());
    const input = new UiInputController();

    renderer.render(createSnapshot({ elapsedSeconds: game.finalBossSpawnSec - 30 }), input);
    renderer.render(createSnapshot({ elapsedSeconds: game.finalBossSpawnSec + 1 }), input);

    expect(labels).toContain("Boss 0:30 · 生存 7:00");
    expect(labels).toContain("BOSS 战 · 生存 7:31");
  });

  it("shows configured Demon lifesteal in the skill choice summary", () => {
    const labels: string[] = [];
    const main = createMockContext((method, args) => {
      if (method === "fillText") labels.push(String(args[0]));
    });
    const renderer = new UiRenderer(main.context, createViewport());

    renderer.render(createSnapshot({
      pendingModal: {
        type: "skill_choice",
        availableSkillIds: ["s_demon"],
        choiceCount: 1,
        playerLevel: 4,
      },
    }), new UiInputController());

    const demon = skills.skills.find(({ id }) => id === "s_demon")!;
    expect(labels.some((label) => label.includes(`吸血 +${demon.lifestealPct}%`))).toBe(true);
  });

  it("shows the configured damage multiplier on a weapon upgrade card", () => {
    const labels: string[] = [];
    const main = createMockContext((method, args) => {
      if (method === "fillText") labels.push(String(args[0]));
    });
    const renderer = new UiRenderer(main.context, createViewport());

    renderer.render(createSnapshot({
      weapons: [{
        weaponId: "w_fireball",
        level: 1,
        position: { x: 600, y: 600 },
        sizePx: 54,
        damageMultiplier: 1,
      }],
      pendingModal: {
        type: "upgrade_choice",
        cards: [{
          type: "weapon",
          cardId: "weapon:w_fireball",
          weaponId: "w_fireball",
          name: "烈焰火球",
        }],
      },
    }), new UiInputController());

    expect(labels.some((label) => label.includes(`伤害×${weapons.growth.damageMultiplierPerLevel}`)))
      .toBe(true);
  });

  it("renders every battle and modal state without errors or real-time shadow blur", () => {
    const invalidRectangles: string[] = [];
    const main = createMockContext((method, args) => {
      if (method === "fillRect" && !args.every((value) => typeof value === "number" && Number.isFinite(value))) {
        invalidRectangles.push(String(args));
      }
    });
    const renderer = new UiRenderer(main.context, createViewport());
    const input = new UiInputController();
    const upgradeCards = [
      { type: "buff" as const, cardId: "common", buffId: "b_dmg", name: "全局伤害", rarity: "common" as const },
      { type: "weapon" as const, cardId: "weapon", weaponId: "w_missile", name: "暗影飞弹" },
      { type: "buff" as const, cardId: "epic", buffId: "b_hp", name: "最大生命", rarity: "epic" as const },
    ];
    const treasureCards = [
      { type: "buff" as const, cardId: "rare", buffId: "b_spd", name: "移动速度", rarity: "rare" as const },
      { type: "buff" as const, cardId: "epic", buffId: "b_pickup", name: "拾取范围", rarity: "epic" as const },
      { type: "buff" as const, cardId: "legendary", buffId: "b_luck", name: "幸运值", rarity: "legendary" as const },
    ];
    const states = [
      createSnapshot(),
      createSnapshot({
        player: {
          ...createSnapshot().player,
          skills: [
            { skillId: "s_holy", phase: "active", durationRemainingSec: 12, cooldownRemainingSec: 0, reflectionLayers: 3 },
            { skillId: "s_life", phase: "cooldown", durationRemainingSec: 0, cooldownRemainingSec: 20, reflectionLayers: 0 },
          ],
        },
        weapons: [
          { weaponId: "w_missile", level: 3, position: { x: 600, y: 600 }, sizePx: 16, damageMultiplier: 4 },
          { weaponId: "w_beam", level: 4, position: { x: 600, y: 600 }, sizePx: 40, damageMultiplier: 8 },
        ],
        task: {
          id: "t_crystal",
          targetId: "crystal-1",
          name: "击碎魔力水晶",
          position: { x: 800, y: 600 },
          radiusPx: 22,
          round: 1,
          directionFromPlayer: { x: 1, y: 0 },
          secondsRemaining: 30,
          progress: 0.5,
          requiredProgress: 1,
          currentHealth: 500,
          maxHealth: 1000,
        },
      }),
      createSnapshot({ pendingModal: { type: "upgrade_choice", cards: upgradeCards } }),
      createSnapshot({ pendingModal: { type: "treasure_choice", cards: treasureCards } }),
      createSnapshot({
        pendingModal: { type: "skill_choice", availableSkillIds: ["s_demon", "s_holy", "s_life"], choiceCount: 3, playerLevel: 4 },
      }),
      createSnapshot({
        pendingModal: { type: "skill_choice", availableSkillIds: ["s_demon", "s_holy", "s_life"], choiceCount: 2, playerLevel: 12 },
      }),
      createSnapshot({ pendingModal: { type: "pause" } }),
      createSnapshot({ outcome: "victory", result: createResult("victory") }),
      createSnapshot({ outcome: "defeat", result: createResult("defeat") }),
    ];

    for (const snapshot of states) {
      expect(() => renderer.render(snapshot, input, { killCount: 12 })).not.toThrow();
    }
    expect(invalidRectangles).toEqual([]);
    expect(main.shadowBlurWrites).toBe(0);
  });

  it("renders the full state set at both landscape target sizes without shadow blur", () => {
    const snapshots = [
      createSnapshot(),
      createSnapshot({ pendingModal: { type: "upgrade_choice", cards: [] } }),
      createSnapshot({ pendingModal: { type: "treasure_choice", cards: [] } }),
      createSnapshot({ pendingModal: { type: "skill_choice", availableSkillIds: ["s_demon", "s_holy"], choiceCount: 2, playerLevel: 12 } }),
      createSnapshot({ pendingModal: { type: "pause" } }),
      createSnapshot({ outcome: "victory", result: createResult("victory") }),
      createSnapshot({ outcome: "defeat", result: createResult("defeat") }),
    ];
    for (const viewport of [
      createViewport(),
      {
        ...createViewport(),
        width: 844,
        height: 390,
        menuButtonRect: { x: 736, y: 12, width: 96, height: 32 },
      },
    ]) {
      const main = createMockContext();
      const renderer = new UiRenderer(main.context, viewport);
      for (const snapshot of snapshots) expect(() => renderer.render(snapshot, new UiInputController())).not.toThrow();
      expect(main.shadowBlurWrites).toBe(0);
    }
  });

  it("shows both restart and return-to-menu actions in the settlement panel", () => {
    const labels: string[] = [];
    const main = createMockContext((method, args) => {
      if (method === "fillText") labels.push(String(args[0]));
    });
    const renderer = new UiRenderer(main.context, createViewport());
    renderer.render(createSnapshot({ outcome: "defeat", result: createResult("defeat") }), new UiInputController());
    expect(labels).toContain("再来一局");
    expect(labels).toContain("返回主菜单");
  });
});
