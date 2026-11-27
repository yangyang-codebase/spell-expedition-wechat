import { describe, expect, it } from "vitest";
import { skills as skillsConfig } from "../../../src/config";
import { PlayerStatsState } from "../../../src/core/stats";
import { SkillController } from "../../../src/core/skills";

const skillDefinition = (skillId: string) =>
  skillsConfig.skills.find(({ id }) => id === skillId)!;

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
    ...skillsConfig.skills.map(({ id, durationSec }) => [id, durationSec] as const),
  ])("starts %s cooldown only after its %s-second duration", (skillId, durationSec) => {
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
      cooldownRemainingSec: skillsConfig.cooldown.baseSec,
    });
    controller.update(skillsConfig.cooldown.baseSec);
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

    const demonDuration = skillDefinition("s_demon").durationSec;
    controller.update(demonDuration + 1);
    expect(controller.getStatus("s_demon")).toMatchObject({
      phase: "cooldown",
      cooldownRemainingSec: skillsConfig.cooldown.minimumSec - 1,
    });
  });

  it("keeps health alive and proportional while Holy and Life end in sequence", () => {
    const { stats, controller } = createController(12, 132.5);
    const baseMaxHp = stats.maxHp;
    const holy = skillDefinition("s_holy");
    const life = skillDefinition("s_life");
    const holyHealthBonusRatio = holy.maxHpBonusPctPerPlayerLevel! * stats.playerLevel / 100;
    const lifeHealthBonusRatio = life.maxHpBonusPct! / 100;
    selectSkill(controller, "s_holy");
    selectSkill(controller, "s_life");

    expect(controller.activate("s_holy")).toBe(true);
    const afterHoly = stats.currentHp / stats.maxHp;
    expect(stats.maxHp).toBeCloseTo(baseMaxHp * (1 + holyHealthBonusRatio));

    expect(controller.activate("s_life")).toBe(true);
    expect(stats.maxHp).toBeCloseTo(baseMaxHp * (1 + holyHealthBonusRatio + lifeHealthBonusRatio));
    expect(stats.currentHp).toBe(Math.ceil(afterHoly * stats.maxHp));

    controller.update(holy.durationSec);
    expect(controller.getStatus("s_holy")?.phase).toBe("cooldown");
    expect(controller.getStatus("s_life")?.phase).toBe("active");
    expect(stats.maxHp).toBe(baseMaxHp * (1 + lifeHealthBonusRatio));
    expect(stats.currentHp).toBeGreaterThanOrEqual(1);

    controller.update(life.durationSec - holy.durationSec);
    expect(controller.getStatus("s_life")?.phase).toBe("cooldown");
    expect(stats.maxHp).toBe(baseMaxHp);
    expect(stats.currentHp).toBeGreaterThanOrEqual(1);
  });

  it("emits the Life magnet event and merges level-30 plants into eight entities", () => {
    const { stats, controller } = createController(30);
    const life = skillDefinition("s_life");
    const plantConfig = life.carnivorousPlant!;
    const baseMaxHp = stats.maxHp;
    selectSkill(controller, "s_life");
    expect(controller.activate("s_life")).toBe(true);
    expect(stats.maxHp).toBeCloseTo(baseMaxHp * (1 + life.maxHpBonusPct! / 100));
    expect(stats.stats.experienceGainMultiplier).toBeCloseTo(
      life.experienceGainMultiplierPct! / 100,
    );

    const events = controller.consumeEvents();
    expect(events[0]).toEqual({ type: "experience_magnet", skillId: "s_life" });
    expect(events[1]?.type).toBe("plants_spawned");
    if (events[1]?.type !== "plants_spawned") {
      throw new Error("Plant spawn event was not emitted");
    }

    const plantEvent = events[1];
    expect(plantEvent.plants).toHaveLength(plantConfig.maxRenderedEntities);
    expect(plantEvent.plants.every((plant) =>
      plant.damageMultiplier === stats.playerLevel / plantConfig.maxRenderedEntities,
    )).toBe(true);
    expect(plantEvent.plants.every((plant) =>
      plant.radiusMultiplier === plantConfig.aboveEntityLimitRadiusMultiplier.maximum,
    )).toBe(true);
    const mergedDamage = plantEvent.plants.reduce((total, plant) => total + plant.damagePerHit, 0);
    const separatePlantDamage = stats.playerLevel *
      (stats.maxHp * (stats.playerLevel * plantConfig.damagePctOfCurrentMaxHpPerPlayerLevel) / 100);
    expect(mergedDamage).toBeCloseTo(separatePlantDamage);
    expect(plantEvent.plants.every((plant) => plant.invincible)).toBe(true);
  });

  it("applies Holy mitigation, Boss reflection scaling, and direct-hit-only lifesteal", () => {
    const { stats, controller } = createController(4, 100);
    const holy = skillDefinition("s_holy");
    const reflection = holy.reflection!;
    selectSkill(controller, "s_holy");
    expect(controller.activate("s_holy")).toBe(true);
    stats.setCurrentHp(1);
    const healthBeforeHit = stats.currentHp;

    const hit = controller.resolveDirectWeaponHit(100);
    expect(hit.healingApplied).toBeCloseTo(
      100 * holy.lifestealPctPerPlayerLevel! * stats.playerLevel / 100,
    );
    expect(hit.reflectionLayerAdded).toBe(true);
    const healthAfterDirectHit = stats.currentHp;
    expect(healthAfterDirectHit).toBeGreaterThan(healthBeforeHit);
    expect(stats.stats.incomingDamageMultiplier).toBeCloseTo(
      1 - holy.damageReductionPct! / 100,
    );
    expect(controller.resolveReflectionDamage("normal")).toBeCloseTo(
      stats.maxHp * reflection.damagePctOfCurrentMaxHpPerLayer / 100,
    );
    expect(controller.resolveReflectionDamage("boss")).toBeCloseTo(
      stats.maxHp * reflection.damagePctOfCurrentMaxHpPerLayer / 100 * reflection.bossDamagePct / 100,
    );
    expect(stats.currentHp).toBe(healthAfterDirectHit);

    expect(controller.resolveDirectWeaponHit(100).reflectionLayerAdded).toBe(false);
    controller.update(0.14);
    expect(controller.resolveDirectWeaponHit(100).reflectionLayerAdded).toBe(false);
    controller.update(0.01);
    expect(controller.resolveDirectWeaponHit(100).reflectionLayerAdded).toBe(true);
    expect(controller.getStatus("s_holy")?.reflectionLayers).toBe(2);
    expect(controller.resolveReflectionDamage("boss")).toBeCloseTo(
      stats.maxHp * reflection.damagePctOfCurrentMaxHpPerLayer / 100 * 2 *
        reflection.bossDamagePct / 100,
    );
  });

  it("heals direct weapon damage from Demon lifesteal without Holy", () => {
    const { stats, controller } = createController(4, 1);
    const demon = skillDefinition("s_demon");
    selectSkill(controller, "s_demon");
    expect(controller.activate("s_demon")).toBe(true);
    stats.setCurrentHp(1);

    const hit = controller.resolveDirectWeaponHit(100);

    expect(stats.stats.layers.skills.lifestealPct).toBe(demon.lifestealPct);
    expect(hit.healingApplied).toBeCloseTo(demon.lifestealPct!);
    expect(hit.reflectionLayerAdded).toBe(false);
    expect(stats.currentHp).toBeCloseTo(1 + demon.lifestealPct!);
  });

  it("adds Demon and Holy lifesteal while reflection damage grants no extra healing", () => {
    const { stats, controller } = createController(12, 1);
    const demon = skillDefinition("s_demon");
    const holy = skillDefinition("s_holy");
    selectSkill(controller, "s_demon");
    selectSkill(controller, "s_holy");
    expect(controller.activate("s_demon")).toBe(true);
    expect(controller.activate("s_holy")).toBe(true);
    stats.setCurrentHp(1);

    const totalLifestealPct = demon.lifestealPct! +
      holy.lifestealPctPerPlayerLevel! * stats.playerLevel;
    const hit = controller.resolveDirectWeaponHit(100);
    const healthAfterDirectHit = stats.currentHp;
    const reflectionDamage = controller.resolveReflectionDamage("normal");

    expect(stats.stats.layers.skills.lifestealPct).toBeCloseTo(totalLifestealPct);
    expect(hit.healingApplied).toBeCloseTo(totalLifestealPct);
    expect(hit.reflectionLayerAdded).toBe(true);
    expect(reflectionDamage).toBeGreaterThan(0);
    expect(stats.currentHp).toBe(healthAfterDirectHit);
  });

  it("reduces plant Boss damage and caps their combined healing each second", () => {
    const { stats, controller } = createController(4, 1);
    const plantConfig = skillDefinition("s_life").carnivorousPlant!;
    const bossDamagePct = plantConfig.bossDamagePct;
    const healingCap = plantConfig.maxHealingPctOfCurrentMaxHpPerSecond / 100;
    selectSkill(controller, "s_life");
    expect(controller.activate("s_life")).toBe(true);
    stats.setCurrentHp(1);
    const maxHp = stats.maxHp;

    const firstHit = controller.resolvePlantHit(1000, "normal");
    const secondHit = controller.resolvePlantHit(1000, "normal");
    expect(firstHit.damage).toBe(1000 * plantConfig.normalAndEliteDamagePct / 100);
    expect(firstHit.healingApplied).toBe(maxHp * healingCap);
    expect(secondHit.healingApplied).toBe(0);
    expect(stats.currentHp).toBe(1 + maxHp * healingCap);

    controller.update(1);
    stats.setCurrentHp(1);
    const bossHit = controller.resolvePlantHit(1000, "boss");
    expect(bossHit.damage).toBe(1000 * bossDamagePct / 100);
    expect(bossHit.healingApplied).toBe(maxHp * healingCap);
    expect(bossHit.healingApplied).toBeLessThanOrEqual(maxHp * healingCap);
  });
});
