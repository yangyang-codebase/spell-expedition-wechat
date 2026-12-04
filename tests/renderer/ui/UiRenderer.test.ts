import { describe, expect, it } from "vitest";
import { game, skills, weapons } from "../../../src/config";
import { UiInputController } from "../../../src/renderer/ui/UiInputController";
import { UiRenderer } from "../../../src/renderer/ui/UiRenderer";
import { calculatePlayerStats } from "../../../src/core/stats";
import { RUIN, SKILL_COLORS } from "../../../src/renderer/theme";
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

    expect(labels).toContain("Boss 0:30");
    expect(labels).toContain("生存 10:45");
    expect(labels).toContain("BOSS 战");
    expect(labels).toContain("生存 11:16");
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

  it("renders live layered player attributes in three sections without shadow blur", () => {
    const main = createAttributeRenderCapture();
    const renderer = new UiRenderer(main.context, {
      ...createViewport(),
      width: 844,
      height: 390,
      safeAreaTop: 0,
      menuButtonRect: { x: 844 - 47 - 96, y: 10, width: 87, height: 32 },
      safeAreaInsets: { left: 47, right: 47, bottom: 21 },
    });
    const snapshot = createSnapshot({
      player: {
        ...createSnapshot().player,
        level: 12,
        currentHp: 123,
        stats: calculatePlayerStats({
          playerLevel: 12,
          talentLevels: { t_hp: 2, t_atk: 2, t_spd: 1, t_pickup: 2, t_luck: 3, t_lifesteal: 5 },
          buffs: [
            { id: "b_regen", rarity: "rare" },
            { id: "b_atk", rarity: "epic" },
            { id: "b_dmg", rarity: "rare" },
            { id: "b_aspd", rarity: "legendary" },
            { id: "b_crit", rarity: "rare" },
            { id: "b_cdmg", rarity: "epic" },
            { id: "b_pickup", rarity: "common" },
            { id: "b_luck", rarity: "common" },
            { id: "b_cdr", rarity: "rare" },
          ],
          activeSkillIds: ["s_demon", "s_holy"],
        }),
        skills: [
          { skillId: "s_demon", phase: "active", durationRemainingSec: 5, cooldownRemainingSec: 0, reflectionLayers: 0 },
          { skillId: "s_holy", phase: "cooldown", durationRemainingSec: 0, cooldownRemainingSec: 25, reflectionLayers: 0 },
        ],
      },
      weapons: [{
        weaponId: "w_fireball",
        level: 2,
        position: { x: 1200, y: 1200 },
        sizePx: 54,
        damageMultiplier: 2,
      }],
      pendingModal: { type: "pause" },
    });
    renderer.setAttributesOpen(true);

    const layout = renderer.render(snapshot, new UiInputController());
    const labels = main.texts.map(({ text }) => text);

    expect(layout.modal).toBeUndefined();
    expect(layout.attributesPanel).toBeDefined();
    expect(labels).toEqual(expect.arrayContaining([
      "角色属性", "生存", "输出", "功能", "生命", "生命回复", "伤害减免", "实时吸血",
      "最终伤害", "攻击力加成", "全局伤害", "攻击速度", "暴击率", "暴击伤害",
      "移动速度", "拾取范围", "幸运值", "技能极速", "当前技能冷却", "经验倍率",
      "关闭",
    ]));
    expect(labels.some((label) => label.includes("HP/s"))).toBe(true);
    expect(labels.some((label) => label.includes("魔化"))).toBe(true);
    expect(labels.some((label) => label.includes("圣御"))).toBe(true);
    expect(labels).toContain("武器：火球2 | 技能：魔化生效0:05·圣御0:25");
    expect(labels).toContain("天+0.8% 技+5.36%");
    expect(main.texts.find(({ text }) => text === "6.16%")?.fillStyle).toBe(SKILL_COLORS.s_demon);
    expect(labels.some((label) => label.includes("Buff +0%"))).toBe(false);
    expect(labels).not.toContain("Buff+0%");
    expect(labels.some((label) => label.includes("来源："))).toBe(false);
    expect(labels).not.toContain("最低冷却受规则限制");
    expect(labels).not.toContain("技能效果 1 倍");
    const summary = main.texts.find(({ text }) => text.startsWith("武器："));
    const close = layout.attributesPanel!.close!.rect;
    expect(summary?.align).toBe("right");
    expect(summary?.x).toBeLessThan(close.x);
    expect(summary?.maxWidth).toBeLessThanOrEqual(summary!.x - (layout.attributesPanel!.rect.x + 112));
    expect(main.shadowBlurWrites).toBe(0);
  });

  it("renders Tab peek without a dark screen veil or modal close button", () => {
    const main = createAttributeRenderCapture();
    const renderer = new UiRenderer(main.context, createViewport());
    renderer.setAttributesOpen(true, "peek");

    const boostedStats = calculatePlayerStats({
      playerLevel: 8,
      talentLevels: { t_hp: 1, t_atk: 1 },
      buffs: [{ id: "b_dmg", rarity: "rare" }, { id: "b_regen", rarity: "common" }],
      activeSkillIds: ["s_demon"],
    });
    const layout = renderer.render(createSnapshot({
      player: {
        ...createSnapshot().player,
        stats: boostedStats,
        skills: [{
          skillId: "s_demon",
          phase: "active",
          durationRemainingSec: 5,
          cooldownRemainingSec: 0,
          reflectionLayers: 0,
        }],
      },
      weapons: [{
        weaponId: "w_missile",
        level: 1,
        position: { x: 1200, y: 1200 },
        sizePx: 16,
        damageMultiplier: 1,
      }],
    }), new UiInputController());

    expect(layout.attributesMode).toBe("peek");
    expect(layout.attributesPanel?.close).toBeUndefined();
    expect(layout.modal).toBeUndefined();
    expect(main.fullScreenFills).toEqual([]);
    const drawnTexts = main.texts.map(({ text }) => text);
    expect(drawnTexts).toContain("武器：飞弹1 | 技能：魔化生效0:05");
    expect(drawnTexts.some((text) => text.startsWith("Buff +") || text.startsWith("天 +"))).toBe(false);
    expect(main.fills).toContain("rgba(23, 18, 15, 0.88)");
    expect(main.fills.filter((fill) => fill === "rgba(14, 11, 10, 0.97)")).toHaveLength(3);
    const finalDamage = main.texts.find(({ text }) => text.startsWith("×") && text !== "×1");
    expect(finalDamage?.fillStyle).toBe(SKILL_COLORS.s_demon);
    const summary = main.texts.find(({ text }) => text.startsWith("武器："));
    const skillsTop = Math.min(...layout.skills.map(({ center, radius }) => center.y - radius));
    expect(skillsTop).toBeGreaterThan(summary!.y);
    expect(summary?.maxWidth).toBeLessThanOrEqual(
      summary!.x - (layout.attributesPanel!.rect.x + 112),
    );
    expect(main.shadowBlurWrites).toBe(0);
  });

  it("shows permanent lifesteal in the attribute panel and highlights it without an active skill", () => {
    const main = createAttributeRenderCapture();
    const renderer = new UiRenderer(main.context, createViewport());
    const stats = calculatePlayerStats({
      playerLevel: 1,
      talentLevels: { t_lifesteal: 5 },
    });
    renderer.setAttributesOpen(true);

    renderer.render(createSnapshot({
      player: {
        ...createSnapshot().player,
        stats,
      },
    }), new UiInputController());

    const drawnTexts = main.texts.map(({ text }) => text);
    expect(drawnTexts).toContain("0.8%");
    expect(drawnTexts).toContain("天+0.8%");
    expect(main.texts.find(({ text }) => text === "0.8%")?.fillStyle).toBe(RUIN.bone);
    expect(main.shadowBlurWrites).toBe(0);
  });

  it("hides default source noise and formats zero cooldown haste without negative zero", () => {
    const main = createAttributeRenderCapture();
    const renderer = new UiRenderer(main.context, createViewport());
    renderer.setAttributesOpen(true);

    renderer.render(createSnapshot(), new UiInputController());

    const drawnTexts = main.texts.map(({ text }) => text);
    expect(drawnTexts).toContain("0%");
    expect(drawnTexts).not.toContain("-0%");
    expect(drawnTexts).not.toContain("-0% 冷却");
    expect(drawnTexts).not.toContain("Buff +0%");
    expect(drawnTexts).not.toContain("临时 +0");
    expect(drawnTexts).not.toContain("最低冷却受规则限制");
    expect(drawnTexts).not.toContain("技能效果 1 倍");
    expect(drawnTexts).toContain("武器：未解锁 | 技能：未解锁");
    expect(main.texts.find(({ text }) => text === "0%")?.fillStyle).toBe(RUIN.boneMuted);
    expect(main.shadowBlurWrites).toBe(0);
  });

  it("formats luck source breakdown without a percentage suffix", () => {
    const main = createAttributeRenderCapture();
    const renderer = new UiRenderer(main.context, createViewport());
    const stats = calculatePlayerStats({
      playerLevel: 1,
      talentLevels: { t_luck: 5 },
    });
    renderer.setAttributesOpen(true);

    renderer.render(createSnapshot({
      player: {
        ...createSnapshot().player,
        stats,
      },
    }), new UiInputController());

    const drawnTexts = main.texts.map(({ text }) => text);
    expect(drawnTexts).toContain("基0 天+5");
    expect(drawnTexts).not.toContain("基0 天+5%");
    expect(drawnTexts).not.toContain("Buff+0%");
  });

  it("rounds displayed attributes to two decimals and uses the larger panel type", () => {
    const textAndFonts: Array<{ readonly text: string; readonly font: string; readonly y: number }> = [];
    let activeFont = "";
    let shadowBlurWrites = 0;
    const gradient = { addColorStop: () => undefined };
    const context = new Proxy({} as Record<string, unknown>, {
      get(_target, property) {
        if (property === "font") return activeFont;
        if (property === "createLinearGradient" || property === "createRadialGradient") return () => gradient;
        if (property === "fillText") {
          return (text: unknown, _x: unknown, y: unknown) => textAndFonts.push({
            text: String(text),
            font: activeFont,
            y: Number(y),
          });
        }
        return () => undefined;
      },
      set(target, property, value) {
        if (property === "font") activeFont = String(value);
        if (property === "shadowBlur") shadowBlurWrites += 1;
        target[String(property)] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const renderer = new UiRenderer(context, createViewport());
    const stats = calculatePlayerStats({ playerLevel: 4, talentLevels: { t_hp: 1 } });
    renderer.setAttributesOpen(true);

    const layout = renderer.render(createSnapshot({
      player: {
        ...createSnapshot().player,
        stats: {
          ...stats,
          finalDamageMultiplier: 1.25,
          attackSpeedBonusPct: 0.28,
          pickupRadiusPx: 1.005,
          experienceGainMultiplier: 2.00,
        },
      },
    }), new UiInputController());

    const texts = textAndFonts.map(({ text }) => text);
    const firstAttributeRowY = layout.attributesPanel!.rect.y + 82;
    const experienceLabel = textAndFonts.find(({ text }) => text === "经验倍率");
    const cardBottom = layout.attributesPanel!.rect.y + layout.attributesPanel!.rect.height - 14;
    expect(texts).toEqual(expect.arrayContaining(["×1.25", "+0.28%", "1.01 px", "×2"]));
    expect(textAndFonts.find(({ text }) => text === "生命")?.font).toContain("10px");
    expect(textAndFonts.find(({ text }) => text === "×1.25")?.font).toContain("11px");
    expect(textAndFonts.find(({ text }) => text === "生命")?.y).toBe(firstAttributeRowY + 8);
    expect(textAndFonts.find(({ text }) => text === "×1.25")?.y).toBe(firstAttributeRowY + 8);
    expect(textAndFonts.find(({ text }) => text.startsWith("基"))?.y).toBe(firstAttributeRowY + 20);
    expect(experienceLabel?.y).toBeLessThan(cardBottom);
    expect(shadowBlurWrites).toBe(0);
  });
});

interface CapturedAttributeText {
  readonly text: string;
  readonly font: string;
  readonly fillStyle: string;
  readonly y: number;
  readonly x: number;
  readonly maxWidth: number;
  readonly align: CanvasTextAlign;
}

function createAttributeRenderCapture(): {
  readonly context: CanvasRenderingContext2D;
  readonly texts: CapturedAttributeText[];
  readonly fills: string[];
  readonly fullScreenFills: unknown[][];
  readonly shadowBlurWrites: number;
} {
  const texts: CapturedAttributeText[] = [];
  const fills: string[] = [];
  const fullScreenFills: unknown[][] = [];
  let fillStyle = "";
  let font = "";
  let textAlign: CanvasTextAlign = "left";
  const base = createMockContext((method, args) => {
    if (method === "fill") fills.push(String(fillStyle));
    if (method === "fillText") {
      texts.push({
        text: String(args[0]),
        font,
        fillStyle,
        y: Number(args[2]),
        x: Number(args[1]),
        maxWidth: Number(args[3]),
        align: textAlign,
      });
    }
    if (method === "fillRect" && args[0] === 0 && args[1] === 0 && args[2] === 667 && args[3] === 375) {
      fullScreenFills.push([...args]);
    }
  });
  const context = new Proxy(base.context as unknown as Record<string, unknown>, {
    get(target, property, receiver) {
      if (property === "fillStyle") return fillStyle;
      if (property === "font") return font;
      if (property === "textAlign") return textAlign;
      return Reflect.get(target, property, receiver);
    },
    set(target, property, value, receiver) {
      if (property === "fillStyle") fillStyle = String(value);
      if (property === "font") font = String(value);
      if (property === "textAlign") textAlign = value as CanvasTextAlign;
      return Reflect.set(target, property, value, receiver);
    },
  }) as unknown as CanvasRenderingContext2D;
  return {
    context,
    texts,
    fills,
    fullScreenFills,
    get shadowBlurWrites() {
      return base.shadowBlurWrites;
    },
  };
}
