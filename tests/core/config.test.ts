import { describe, expect, it } from "vitest";
import { config } from "../../src/config";

const verifyConfigReadOnlyType = (): void => {
  // @ts-expect-error Config values must remain read-only.
  config.game.runDurationSec = 480;
};

void verifyConfigReadOnlyType;

describe("static game configuration", () => {
  it("loads all seven configuration files through the shared entry", () => {
    expect(Object.keys(config).sort()).toEqual([
      "buffs",
      "game",
      "skills",
      "talents",
      "tasks",
      "waves",
      "weapons",
    ]);
  });

  it("matches the run timing, player base stats, and experience formula", () => {
    expect(config.game.runDurationSec).toBe(480);
    expect(config.game.finalBossSpawnSec).toBe(450);
    expect(config.game.playerBaseStats).toEqual({
      maxHp: 100,
      maxHpPerLevel: 15,
      moveSpeedPxPerSec: 180,
      moveSpeedBonusCapPct: 100,
      maxMoveSpeedPxPerSec: 360,
      critRatePct: 5,
      critOvercapConversion: "one_to_one_crit_damage",
      critDamagePct: 150,
      pickupRadiusPx: 60,
      luck: 0,
    });
    expect(config.game.nextLevelExperience).toEqual({
      rounding: "floor",
      constant: 12,
      levelLinear: 8,
      levelQuadratic: 2.2,
    });
    expect(config.waves.phases.map(({ startSec, endSec }) => [startSec, endSec])).toEqual([
      [0, 150],
      [150, 330],
      [330, 450],
      [450, 480],
    ]);
    expect(config.waves.phases[1]?.eliteSpawnIntervalSec).toBe(60);
    expect(config.waves.phases[1]?.eliteFirstSpawnSec).toBe(210);
    expect(config.waves.phases[1]?.eliteGuaranteedDropChoice).toEqual([
      "experience_magnet",
      "healing_orb",
    ]);
    expect(config.waves.phases[1]?.eliteGuaranteedDropCount).toBe(1);
    expect(config.waves.simulation.stepSeconds).toBe(0.1);
    expect(config.waves.simulation.maxAliveEnemies).toBe(80);
    expect(config.waves.simulation.viewportWidthPx).toBe(375);
    expect(config.waves.simulation.viewportHeightPx).toBe(667);
    expect(config.waves.simulation.attackVisualLifetimeSec).toBe(0.2);
    expect(config.waves.simulation.bossEngagementDistancePx).toBe(190);
    expect(config.waves.enemyTypes).toHaveLength(5);
    expect(config.waves.enemyTypes.every((enemy) =>
      [enemy.health, enemy.moveSpeedPxPerSec, enemy.collisionDamage, enemy.attackIntervalSec,
        enemy.attackRangePx, enemy.radiusPx, enemy.experienceDrop].every(Number.isFinite),
    )).toBe(true);
    expect(config.waves.boss).toMatchObject({
      health: 36000,
      redAreaAttack: {
        damage: 66,
        radiusPx: 142,
        warningDurationSec: 1.4,
        intervalSec: 5.2,
      },
    });
    expect(config.waves.rewards).toMatchObject({
      goldPerSurvivalMinute: 5,
      goldPerTaskCompletion: 20,
      clearBonusGold: 100,
    });
  });

  it("contains all six weapons and the specified growth rules", () => {
    expect(config.weapons.weapons).toHaveLength(6);
    expect(config.weapons.initialWeaponId).toBe("w_missile");
    expect(config.weapons.upgradePoolWeaponIds).toHaveLength(6);
    expect(
      config.weapons.weapons.map((weapon) => [
        weapon.id,
        weapon.baseDamage,
        weapon.attackIntervalSec ?? null,
        weapon.size.basePx,
      ]),
    ).toEqual([
      ["w_missile", 18, 0.8, 8],
      ["w_orbs", 22, null, 10],
      ["w_pulse", 35, 2.4, 85],
      ["w_meteor", 55, 2, 42],
      ["w_sword", 42, 1.5, 90],
      ["w_beam", 16, 3, 14],
    ]);
    expect(config.weapons.weapons.find(({ id }) => id === "w_beam")).toMatchObject({
      beamDurationSec: 1.2,
      damageTickIntervalSec: 0.2,
    });
    expect(config.weapons.growth).toEqual({
      damageMultiplierPerLevel: 2,
      areaMultiplierPerLevel: 2,
      radiusMultiplierBase: 2,
      radiusExponentPerLevel: 0.5,
    });
    expect(config.weapons.levelCap).toBe(4);
  });

  it("contains all ten buffs and the card, rarity, and stat limits", () => {
    expect(config.buffs.buffs).toHaveLength(10);
    expect(
      config.buffs.buffs.map(({ id, rarityValues }) => [
        id,
        rarityValues.common,
        rarityValues.rare,
        rarityValues.epic,
        rarityValues.legendary,
      ]),
    ).toEqual([
      ["b_dmg", 12, 20, 32, 50],
      ["b_aspd", 10, 18, 28, 42],
      ["b_crit", 5, 9, 14, 22],
      ["b_cdmg", 20, 35, 55, 85],
      ["b_hp", 20, 35, 55, 85],
      ["b_regen", 2, 4, 7, 12],
      ["b_spd", 8, 14, 22, 32],
      ["b_pickup", 25, 45, 70, 110],
      ["b_luck", 10, 18, 30, 50],
      ["b_cdr", -5, -9, -14, -20],
    ]);
    expect(config.buffs.cardSelection).toMatchObject({
      weaponWeightPct: 22,
      buffWeightPct: 78,
      offerChoiceCount: 3,
      maxWeaponCardsPerOffer: 1,
      weaponGuaranteedByPlayerLevel: 3,
      pityAfterConsecutiveMisses: 4,
      pityForcesWeaponOnNextOffer: true,
    });
    expect(config.buffs.rarityBaseWeightsPct).toEqual({
      common: 60,
      rare: 25,
      epic: 12,
      legendary: 3,
    });
    expect(config.buffs.luckRarityFormula).toEqual({
      luckDivisor: 100,
      common: { base: 60, luckCoefficient: -30, minimum: 15 },
      rare: { base: 25, luckCoefficient: 5 },
      epic: { base: 12, luckCoefficient: 15 },
      legendary: { base: 3, luckCoefficient: 10 },
      normalization: "normalize_weights_to_total",
    });
    expect(config.buffs.limits).toMatchObject({
      attackSpeedBonusCapPct: 250,
      attackSpeedOverflowDamageFormula: "1 + delta",
      critRateCapPct: 100,
      moveSpeedBonusCapPct: 100,
      cooldownReductionCapPct: 40,
      minimumActiveSkillCooldownSec: 27,
    });
  });

  it("contains the three skills and their cooldown and boundary rules", () => {
    expect(config.skills.skills).toHaveLength(3);
    expect(config.skills.selection).toEqual({
      unlockLevels: [4, 12],
      firstSelectionChoices: 3,
      secondSelectionChoices: 2,
      maxSkillsPerRun: 2,
      activationMode: "manual_button",
    });
    expect(config.skills.cooldown).toEqual({
      baseSec: 45,
      startsAfterSkillDurationEnds: true,
      cooldownReductionCapPct: 40,
      minimumSec: 27,
    });
    expect(config.skills.healthScaling).toMatchObject({
      maxHpFormula: "baseMaxHp * (1 + buffHpRatio + skillHpBonus)",
      preserveCurrentHpRatioOnStateChange: true,
      rounding: "ceil",
      minimumCurrentHp: 1,
      combineBonusesByAddition: true,
    });
    expect(config.skills.skills.map(({ id, durationSec }) => [id, durationSec])).toEqual([
      ["s_demon", 15],
      ["s_holy", 30],
      ["s_life", 45],
    ]);
    expect(config.skills.skills[0]?.effectsPerPlayerLevelPct).toEqual({
      attackSpeed: 20,
      damage: 20,
      critRate: 2,
      critDamage: 15,
      moveSpeed: 10,
    });
    expect(config.skills.skills[0]?.bounds).toMatchObject({
      attackSpeedBonusCapPct: 250,
      attackSpeedOverflowDamageFormula: "1 + delta",
      moveSpeedBonusCapPct: 100,
      critRateCapPct: 100,
    });
    expect(config.skills.skills[1]?.reflection).toMatchObject({
      layersPerWeaponHit: 1,
      damagePctOfCurrentMaxHpPerLayer: 5,
      maxLayers: 20,
      layerTriggerCooldownSec: 0.15,
      clearsOnEnd: true,
      lifestealOnlyFromDirectWeaponDamage: true,
      bossDamagePct: 20,
      normalAndEliteDamagePct: 100,
      reflectionTriggersLifesteal: false,
    });
    expect(config.skills.skills[1]).toMatchObject({
      damageReductionPct: 90,
      lifestealPctPerPlayerLevel: 5,
      maxHpBonusPctPerPlayerLevel: 20,
    });
    expect(config.skills.skills[2]?.carnivorousPlant).toMatchObject({
      damagePctOfCurrentMaxHpPerPlayerLevel: 2,
      lifestealPct: 100,
      lifestealRecipient: "player",
      lifetimeSec: 20,
      attackRangePx: 150,
      attackIntervalSec: 1,
      maxRenderedEntities: 8,
      entityCountAboveLevelLimit: 8,
      aboveEntityLimitDamageMultiplier: "player_level / max_rendered_entities",
      aboveEntityLimitRadiusMultiplier: {
        formula: "min(maximum, base + perPlayerLevelAboveEntityLimit * (playerLevel - maxRenderedEntities))",
        maximum: 1.8,
        base: 1,
        perPlayerLevelAboveEntityLimit: 0.04,
      },
      maxHealingPctOfCurrentMaxHpPerSecond: 25,
      bossDamagePct: 15,
    });
    expect(config.skills.skills[2]).toMatchObject({
      maxHpBonusPct: 200,
      experienceMagnetOnActivation: true,
      experienceGainMultiplierPct: 400,
    });
  });

  it("contains all task timings, round formulas, and reward guarantees", () => {
    expect(config.tasks.tasks).toHaveLength(3);
    expect(config.tasks.rounds).toBe(4);
    expect(config.tasks.refreshTimesSec).toEqual([90, 180, 270, 360]);
    expect(config.tasks.spawnDistanceFromPlayerPx).toEqual({ minimum: 220, maximum: 320 });
    expect(config.tasks.tasks.map(({ id, timeoutSec }) => [id, timeoutSec])).toEqual([
      ["t_zone", 50],
      ["t_crystal", 40],
      ["t_sacrifice", 45],
    ]);
    expect(config.tasks.tasks[0]).toMatchObject({
      radiusPx: 90,
      requiredStandingSec: 12,
      progressPausesWhenLeaving: true,
    });
    expect(config.tasks.tasks[1]?.crystalHealth).toEqual({
      baseHpPerRoundSquared: 250,
      formula: "baseHpPerRoundSquared * round^2",
    });
    expect(config.tasks.tasks[2]).toMatchObject({
      radiusPx: 130,
      requiredKills: {
        baseKills: 15,
        killsPerRound: 5,
        formula: "baseKills + killsPerRound * round",
      },
    });
    expect(config.tasks.rewards).toMatchObject({
      guaranteedDarkGoldChest: true,
      chestChoiceCount: 3,
      healPct: 30,
      temporaryLuckBonus: 10,
      extraMetaGold: true,
      timeoutPenalty: "none",
    });
  });

  it("contains all five talents and the exact default save schema", () => {
    expect(config.talents.talents).toHaveLength(5);
    expect(config.talents.levelCap).toBe(5);
    expect(config.talents.upgradeCostGoldPerLevel).toEqual([50, 120, 250, 450, 800]);
    expect(config.talents.talents.map(({ id, bonusPerLevel }) => [id, bonusPerLevel])).toEqual([
      ["t_hp", 15],
      ["t_atk", 10],
      ["t_spd", 5],
      ["t_pickup", 15],
      ["t_luck", 5],
    ]);
    expect(config.talents.save).toEqual({
      storageKey: "black_rogue_save_v1",
      schemaVersion: 1,
      defaultValue: {
        schemaVersion: 1,
        gold: 0,
        talents: { t_hp: 0, t_atk: 0, t_spd: 0, t_pickup: 0, t_luck: 0 },
        bestSurvivalSec: 0,
        totalClears: 0,
        settings: { sfx: true, vibrate: true },
      },
    });
  });
});
