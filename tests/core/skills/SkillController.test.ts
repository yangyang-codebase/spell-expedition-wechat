import { describe, expect, it } from "vitest";
import { PlayerStatsState } from "../../../src/core/stats";
import { SkillController } from "../../../src/core/skills";

function createController(level: number, currentHp?: number) {
  const stats = new PlayerStatsState({ playerLevel: level }, currentHp);
  return { stats, controller: new SkillController(stats) };
}

function selectSkill(controller: SkillController, skillId: string): void {
  const prompt = controller.getSelectionPrompt();
  if (!prompt?.availableSkillIds.includes(skillId)) {
    throw new Error(`Skill ${skillId} is not selectable at this level`);
  }
  if (!controller.selectSkill(skillId)) {
    throw new Error(`Could not select skill ${skillId}`);
  }
}

describe("active skill controller", () => {
  it("unlocks a first skill at level 4 and a second different skill at level 12", () => {
    const { stats, controller } = createController(3);
    expect(controller.getSelectionPrompt()).toBeUndefined();

    stats.updateInput({ playerLevel: 4 });
    expect(controller.getSelectionPrompt()).toMatchObject({
      availableSkillIds: ["s_demon", "s_holy", "s_life"],
      choiceCount: 3,
    });
    selectSkill(controller, "s_holy");
    expect(controller.selectSkill("s_holy")).toBe(false);
    expect(controller.getSelectionPrompt()).toBeUndefined();

    stats.updateInput({ playerLevel: 12 });
    expect(controller.getSelectionPrompt()).toMatchObject({
      availableSkillIds: ["s_demon", "s_life"],
      choiceCount: 2,
    });
    selectSkill(controller, "s_life");
    expect(controller.getSelectionPrompt()).toBeUndefined();
    expect(controller.getStatuses().map(({ skillId }) => skillId)).toEqual([
      "s_holy",
      "s_life",
    ]);
  });

  it.each([
    ["s_demon", 15],
    ["s_holy", 30],
    ["s_life", 45],
  ] as const)("starts %s cooldown only after its %s-second duration", (skillId, durationSec) => {
    const { controller } = createController(4);
    selectSkill(controller, skillId);
    expect(controller.activate(skillId)).toBe(true);

    controller.update(durationSec / 2);
    expect(controller.getStatus(skillId)).toMatchObject({
      phase: "active",
      cooldownRemainingSec: 0,
    });
    controller.update(durationSec / 2);
    expect(controller.getStatus(skillId)).toMatchObject({
      phase: "cooldown",
      durationRemainingSec: 0,
      cooldownRemainingSec: 45,
    });
    controller.update(45);
    expect(controller.getStatus(skillId)?.phase).toBe("ready");
  });

  it("uses the configured skill-haste cap and carries elapsed time beyond skill end", () => {
    const stats = new PlayerStatsState({
      playerLevel: 4,
      buffs: [{ id: "b_cdr", rarity: "legendary", stacks: 4 }],
    });
    const controller = new SkillController(stats);
    selectSkill(controller, "s_demon");
    expect(controller.activate("s_demon")).toBe(true);

    controller.update(16);
    expect(controller.getStatus("s_demon")).toMatchObject({
      phase: "cooldown",
      cooldownRemainingSec: 26,
    });
  });

  it("keeps health alive and proportional while Holy and Life end in sequence", () => {
    const { stats, controller } = createController(12, 132.5);
    const baseMaxHp = stats.maxHp;
    selectSkill(controller, "s_holy");
    selectSkill(controller, "s_life");

    expect(controller.activate("s_holy")).toBe(true);
    const afterHoly = stats.currentHp / stats.maxHp;
    expect(stats.maxHp).toBe(baseMaxHp * (1 + 1.2));

    expect(controller.activate("s_life")).toBe(true);
    expect(stats.maxHp).toBe(baseMaxHp * (1 + 1.2 + 1));
    expect(stats.currentHp).toBe(Math.ceil(afterHoly * stats.maxHp));

    controller.update(30);
    expect(controller.getStatus("s_holy")?.phase).toBe("cooldown");
    expect(controller.getStatus("s_life")?.phase).toBe("active");
    expect(stats.maxHp).toBe(baseMaxHp * 2);
    expect(stats.currentHp).toBeGreaterThanOrEqual(1);

    controller.update(15);
    expect(controller.getStatus("s_life")?.phase).toBe("cooldown");
    expect(stats.maxHp).toBe(baseMaxHp);
    expect(stats.currentHp).toBeGreaterThanOrEqual(1);
  });

  it("emits the Life magnet event and merges level-30 plants into eight entities", () => {
    const { stats, controller } = createController(30);
    selectSkill(controller, "s_life");
    expect(controller.activate("s_life")).toBe(true);

    const events = controller.consumeEvents();
    expect(events[0]).toEqual({ type: "experience_magnet", skillId: "s_life" });
    expect(events[1]?.type).toBe("plants_spawned");
    if (events[1]?.type !== "plants_spawned") {
      throw new Error("Plant spawn event was not emitted");
    }

    const plantEvent = events[1];
    expect(plantEvent.plants).toHaveLength(8);
    expect(plantEvent.plants.every((plant) => plant.damageMultiplier === 30 / 8)).toBe(true);
    expect(plantEvent.plants.every((plant) => plant.radiusMultiplier === 1.8)).toBe(true);
    const mergedDamage = plantEvent.plants.reduce((total, plant) => total + plant.damagePerHit, 0);
    const thirtySeparatePlantDamage =
      30 * (stats.maxHp * (30 * 1) / 100);
    expect(mergedDamage).toBeCloseTo(thirtySeparatePlantDamage);
    expect(plantEvent.plants.every((plant) => plant.invincible)).toBe(true);
  });

  it("applies Holy mitigation data, Boss reflection scaling, and direct-hit-only lifesteal", () => {
    const { stats, controller } = createController(4, 100);
    selectSkill(controller, "s_holy");
    expect(controller.activate("s_holy")).toBe(true);
    stats.setCurrentHp(1);
    const healthBeforeHit = stats.currentHp;

    const hit = controller.resolveDirectWeaponHit(100);
    expect(hit).toEqual({ healingApplied: 10, reflectionLayerAdded: true });
    const healthAfterDirectHit = stats.currentHp;
    expect(healthAfterDirectHit).toBeGreaterThan(healthBeforeHit);
    expect(stats.stats.incomingDamageMultiplier).toBeCloseTo(0.55);
    expect(controller.resolveReflectionDamage("normal")).toBeCloseTo(stats.maxHp * 0.025);
    expect(controller.resolveReflectionDamage("boss")).toBeCloseTo(stats.maxHp * 0.025 * 0.2);
    expect(stats.currentHp).toBe(healthAfterDirectHit);

    expect(controller.resolveDirectWeaponHit(100).reflectionLayerAdded).toBe(false);
    controller.update(0.14);
    expect(controller.resolveDirectWeaponHit(100).reflectionLayerAdded).toBe(false);
    controller.update(0.01);
    expect(controller.resolveDirectWeaponHit(100).reflectionLayerAdded).toBe(true);
    expect(controller.getStatus("s_holy")?.reflectionLayers).toBe(2);
    expect(controller.resolveReflectionDamage("boss")).toBeCloseTo(stats.maxHp * 0.025 * 2 * 0.2);
  });

  it("reduces plant Boss damage and caps their combined healing each second", () => {
    const { stats, controller } = createController(4, 1);
    selectSkill(controller, "s_life");
    expect(controller.activate("s_life")).toBe(true);
    stats.setCurrentHp(1);
    const maxHp = stats.maxHp;

    const firstHit = controller.resolvePlantHit(1000, "normal");
    const secondHit = controller.resolvePlantHit(1000, "normal");
    expect(firstHit.damage).toBe(1000);
    expect(firstHit.healingApplied).toBe(maxHp * 0.125);
    expect(secondHit.healingApplied).toBe(0);
    expect(stats.currentHp).toBe(1 + maxHp * 0.125);

    controller.update(1);
    stats.setCurrentHp(1);
    const bossHit = controller.resolvePlantHit(1000, "boss");
    expect(bossHit.damage).toBe(150);
    expect(bossHit.healingApplied).toBe(maxHp * 0.125);
    expect(bossHit.healingApplied).toBeLessThanOrEqual(maxHp * 0.125);
  });
});
