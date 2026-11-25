import { describe, expect, it } from "vitest";
import { UiInputController } from "../../../src/renderer/ui/UiInputController";
import { UiRenderer } from "../../../src/renderer/ui/UiRenderer";
import { createMockContext, createResult, createSnapshot, createViewport } from "./testSupport";

describe("UI renderer", () => {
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
});
