import { describe, expect, it } from "vitest";
import { config } from "../../src/config";

const verifyConfigReadOnlyType = (): void => {
  // @ts-expect-error Config values must remain read-only.
  config.game.automatedRunSafetyLimitSec = 900;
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
    expect(config.game.automatedRunSafetyLimitSec).toBe(900);
    expect(config.game.finalBossSpawnSec).toBe(675);
    expect(config.game.playerBaseStats).toEqual({
      maxHp: 80,
      maxHpPerLevel: 8,
      moveSpeedPxPerSec: 180,
      moveSpeedBasePct: 100,
      moveSpeedBonusCapPct: 300,
      maxMoveSpeedPxPerSec: 720,
      critRatePct: 5,
      critOvercapConversion: "one_to_one_crit_damage",
      critDamagePct: 150,
      pickupRadiusPx: 90,
      luck: 0,
    });
    expect(config.game.nextLevelExperience).toEqual({
      rounding: "floor",
      segments: [
        { minLevel: 1, maxLevel: 19, levelOffset: 0, constant: 12, levelLinear: 8, levelQuadratic: 2.2 },
        { minLevel: 20, maxLevel: 29, levelOffset: 20, constant: 1052, levelLinear: 35, levelQuadratic: 0 },
        { minLevel: 30, levelOffset: 29, constant: 1400, levelLinear: 260, levelQuadratic: 22 },
      ],
    });
    expect(config.waves.phases.map(({ startSec, endSec }) => [startSec, endSec])).toEqual([
      [0, 225],
      [225, 495],
      [495, 675],
      [675, undefined],
    ]);
    expect(config.waves.phases[3]?.finalBossSpawnSec).toBe(config.game.finalBossSpawnSec);
    expect(config.waves.phases[3]?.startSec).toBe(config.game.finalBossSpawnSec);
    expect(config.waves.phases[1]?.eliteSpawnIntervalSec).toBe(60);
    expect(config.waves.phases[1]?.eliteFirstSpawnSec).toBe(285);
    expect(config.waves.phases[1]?.eliteGuaranteedDropChoice).toEqual([
      "experience_magnet",
      "healing_orb",
    ]);
    expect(config.waves.phases[1]?.eliteGuaranteedDropCount).toBe(1);
    expect(config.waves.simulation.stepSeconds).toBe(0.1);
    expect(config.waves.simulation.maxAliveEnemies).toBe(200);
    expect(config.waves.simulation.playerContactInvulnerabilitySec).toBe(0.45);
    expect(config.waves.simulation.spawnRifts).toEqual({
      normalWarningSec: 0.9,
      eliteBossWarningSec: 1.2,
      normalRadiusPx: 34,
      eliteRadiusPx: 42,
      bossRadiusPx: 54,
    });
    expect(config.waves.simulation.arenaWidthPx).toBe(2400);
    expect(config.waves.simulation.arenaHeightPx).toBe(2400);
    expect(config.waves.simulation.arenaSpawnPoints).toHaveLength(5);
    expect(config.waves.simulation.arenaObstacles).toHaveLength(25);
    expect(config.waves.simulation.arenaObstacles).not.toContainEqual({
      x: 1200,
      y: 1200,
      radiusPx: expect.any(Number),
    });
    expect(config.waves.simulation.monsterHealthGrowth).toEqual({
      linearPerMinute: 0.28,
      quadraticPerMinuteSquared: 0.16,
      maximumMultiplier: 26,
    });
    expect(config.waves.simulation.monsterDamageGrowth).toEqual({
      linearPerMinute: 0.07,
      maximumMultiplier: 1.8,
    });
    expect(config.waves.simulation.monsterMoveSpeedGrowth).toEqual({
      linearPerMinute: 0.04,
      maximumMultiplier: 1.5,
    });
    expect(config.waves.simulation.selfDestruct).toMatchObject({
      triggerRadiusPx: 105, fuseSeconds: 2, blastRadiusPx: 81,
      bossDamagePct: 20, playerMaxHpDamagePct: 50,
      playerMinTrueDamagePctOfMaxHp: 44,
      enemyBaseDamage: 120,
      primedMoveSpeedMultiplier: 1.2,
      flashMinimumAlphaPct: 24, flashAlphaVariationPct: 76,
    });
    expect(config.waves.simulation.arenaVisuals.ancientRoad).toMatchObject({
      widthPx: 112,
      slabLengthPx: 84,
      crackCountPerRoad: 4,
      crackBendRatio: 0.4,
      crackEndRatio: 1,
    });
    expect(config.waves.simulation.maxActiveExperienceOrbs).toBe(100);
    expect(config.waves.simulation.maxActiveDamageTexts).toBe(45);
    expect(config.waves.simulation.poolCapacity).toMatchObject({
      enemies: 210,
      experienceOrbs: 100,
      damageTexts: 45,
    });
    expect(config.waves.simulation).toMatchObject({
      autoEvadeDistancePx: 80,
      autoBomberEvadeDistancePx: 360,
      autoProjectileEvadeDistancePx: 180,
      autoPickupChaseDistancePx: 700,
      autoPickupThreatDistancePx: 80,
      autoOrbitRadiusPx: 320,
      autoOrbitCorrectionGain: 4,
    });
    expect(config.waves.simulation.arenaVisuals).toMatchObject({
      voidStripeSpacingPx: 28,
      voidStripeWidthPx: 1,
      voidStripeAlphaPct: 12,
      spawnRiftMinScaleRatio: 0.72,
      spawnRiftRuneCount: 4,
      spawnRiftRuneRotationRadPerSec: 1.8,
      terrain: {
        tileSizePx: 256,
        baseColor: "#1E1916",
        spawnNestRadiusPx: 44,
      },
    });
    expect(config.waves.boss).toMatchObject({
      health: 900000,
      goldDrop: 30,
      moveSpeedPxPerSec: 34,
      collisionDamage: 68,
      redAreaAttack: { damage: 120 },
    });
    expect(config.waves.simulation.enemyPackSize).toEqual({ minimum: 4, maximum: 8 });
    expect(config.waves.enemyTypes.map(({ experienceDrop }) => experienceDrop)).toEqual([8, 8, 10, 12, 30, 3]);
    expect(config.waves.enemyTypes.map(({ health }) => health)).toEqual([
      130, 100, 145, 360, 1450, 95,
    ]);
    expect(config.waves.enemyTypes.map(({ goldDrop }) => goldDrop)).toEqual([
      0, 0, 0, 0, 5, 0,
    ]);
    expect(config.waves.enemyTypes.map(({ attackIntervalSec }) => attackIntervalSec))
      .toEqual([1.5, 1.2, 3.2, 1.8, 2.4, 2]);
    expect(config.waves.phases.slice(0, 3).map(({ enemySpawnIntervalSec }) => enemySpawnIntervalSec))
      .toEqual([3.2, 1.9, 1.4]);
    expect(config.waves.simulation.viewportWidthPx).toBe(667);
    expect(config.waves.simulation.viewportHeightPx).toBe(375);
    expect(config.waves.simulation.attackVisualLifetimeSec).toBe(0.2);
    expect(config.waves.simulation.bossEngagementDistancePx).toBe(190);
    expect(config.waves.enemyTypes).toHaveLength(6);
    for (const phase of config.waves.phases.slice(0, 3)) {
      const typeIds = phase.enemyTypeIds ?? [];
      expect(new Set(typeIds).size).toBe(typeIds.length);
      expect(Object.values(phase.enemySpawnWeights ?? {})
        .reduce<number>((sum, weight) => sum + (weight ?? 0), 0))
        .toBeCloseTo(1);
      expect(phase.enemySpawnWeights?.bomber).toBeCloseTo(0.1);
    }
    expect(config.waves.enemyTypes.map(({ collisionDamage }) => collisionDamage))
      .toEqual([20, 20, 28, 36, 48, 24]);
    expect(config.waves.enemyTypes.every((enemy) =>
      [enemy.health, enemy.moveSpeedPxPerSec, enemy.collisionDamage, enemy.attackIntervalSec,
        enemy.attackRangePx, enemy.radiusPx, enemy.experienceDrop].every(Number.isFinite),
    )).toBe(true);
    expect(config.waves.boss).toMatchObject({
      health: 900000,
      moveSpeedPxPerSec: 34,
      collisionDamage: 68,
      redAreaAttack: {
        damage: 120,
        radiusPx: 142,
        warningDurationSec: 1.4,
        intervalSec: 5.2,
      },
    });
    expect(config.waves.rewards).toMatchObject({
      goldPerSurvivalMinute: 3,
      goldPerTaskCompletion: 10,
      clearBonusGold: 40,
    });
  });

  it("keeps the sword hit sector angle and visual parameters configured together", () => {
    const sword = config.weapons.weapons.find(({ id }) => id === "w_sword");

    expect(sword?.slashArcDeg).toBe(120);
    expect(sword?.swordVisual).toMatchObject({
      fillAlphaPct: expect.any(Number),
      innerFillAlphaPct: expect.any(Number),
      innerRadiusRatio: expect.any(Number),
      outerBladeAlphaPct: expect.any(Number),
      outerBladeWidthRatio: expect.any(Number),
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
      ["w_missile", 15, 0.8, 8],
      ["w_fireball", 26, 1.4, 54],
      ["w_pulse", 28, 2.4, 85],
      ["w_meteor", 44, 2, 42],
      ["w_sword", 34, 1.5, 90],
      ["w_beam", 13, 3, 14],
    ]);
    expect(config.weapons.weapons.find(({ id }) => id === "w_beam")).toMatchObject({
      beamDurationSec: 1.2,
      damageTickIntervalSec: 0.2,
    });
    expect(config.weapons.weapons.find(({ id }) => id === "w_fireball")).toMatchObject({
      projectileSpeedPxPerSec: 380,
      projectileRadiusPx: 10,
      maxRangePx: 900,
      explosionVisualDurationSec: 0.35,
      fireballVisual: { projectileSpriteScale: 3 },
    });
    expect(config.weapons.growth).toEqual({
      damageMultiplierPerLevel: 2.8,
      areaMultiplierPerLevel: 2,
      radiusMultiplierBase: 2,
      radiusExponentPerLevel: 0.5,
    });
    expect(config.weapons.levelCap).toBe(4);
  });

  it("contains all eleven buffs and the card, rarity, and stat limits", () => {
    expect(config.buffs.buffs).toHaveLength(11);
    expect(
      config.buffs.buffs.map(({ id, rarityValues }) => [
        id,
        rarityValues.common,
        rarityValues.rare,
        rarityValues.epic,
        rarityValues.legendary,
      ]),
    ).toEqual([
      ["b_dmg", 18, 32, 50, 80],
      ["b_atk", 20, 35, 55, 85],
      ["b_aspd", 14, 24, 38, 55],
      ["b_crit", 7, 12, 18, 28],
      ["b_cdmg", 28, 48, 75, 115],
      ["b_hp", 12, 20, 32, 50],
      ["b_regen", 2, 4, 7, 12],
      ["b_spd", 8, 14, 22, 32],
      ["b_pickup", 25, 45, 70, 110],
      ["b_luck", 2, 4, 6, 10],
      ["b_cdr", -5, -9, -14, -20],
    ]);
    expect(config.buffs.cardSelection).toMatchObject({
      weaponWeightPct: 12,
      buffWeightPct: 88,
      weaponWeightBonusAtMaxLuckPct: 12,
      ownedWeaponWeightMultiplier: 2.5,
      offerChoiceCount: 3,
      maxWeaponCardsPerOffer: 1,
      weaponGuaranteedByPlayerLevel: 3,
      pityAfterConsecutiveMisses: 6,
      pityForcesWeaponOnNextOffer: true,
    });
    expect(config.buffs.rarityBaseWeightsPct).toEqual({
      common: 60,
      rare: 25,
      epic: 12,
      legendary: 3,
    });
    expect(config.buffs.luckRarityFormula).toEqual({
      luckDivisor: 30,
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
      moveSpeedBonusCapPct: 300,
      maxLuck: 30,
      cardStopThresholds: { b_crit: 91, b_spd: 400, b_luck: 30 },
      cooldownReductionCapPct: 40,
      minimumActiveSkillCooldownSec: 36,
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
      baseSec: 60,
      startsAfterSkillDurationEnds: true,
      cooldownReductionCapPct: 40,
      minimumSec: 36,
    });
    expect(config.skills.healthScaling).toMatchObject({
      maxHpFormula: "baseMaxHp * (1 + buffHpRatio + skillHpBonus)",
      preserveCurrentHpRatioOnStateChange: true,
      rounding: "ceil",
      minimumCurrentHp: 1,
      combineBonusesByAddition: true,
    });
    expect(config.skills.skills.map(({ id, durationSec }) => [id, durationSec])).toEqual([
      ["s_demon", 10],
      ["s_holy", 15],
      ["s_life", 20],
    ]);
    expect(config.skills.skills[0]?.effectsPerPlayerLevelPct).toEqual({
      attackSpeed: 2.5,
      damage: 2.5,
      critRate: 0.25,
      critDamage: 1.875,
      moveSpeed: 1.25,
    });
    expect(config.skills.skills[0]?.lifestealPct).toBe(2);
    expect(config.skills.skills[0]?.bounds).toMatchObject({
      attackSpeedBonusCapPct: 250,
      attackSpeedOverflowDamageFormula: "1 + delta",
      moveSpeedBonusCapPct: 300,
      critRateCapPct: 100,
    });
    expect(config.skills.skills[1]?.reflection).toMatchObject({
      layersPerWeaponHit: 1,
      damagePctOfCurrentMaxHpPerLayer: 0.415,
      maxLayers: 20,
      layerTriggerCooldownSec: 0.15,
      clearsOnEnd: true,
      lifestealOnlyFromDirectWeaponDamage: true,
      bossDamagePct: 20,
      normalAndEliteDamagePct: 100,
      reflectionTriggersLifesteal: false,
    });
    expect(
      config.skills.skills[1]!.reflection!.maxLayers *
        config.skills.skills[1]!.reflection!.damagePctOfCurrentMaxHpPerLayer,
    ).toBeCloseTo(8.3);
    expect(config.skills.skills[1]).toMatchObject({
      durationSec: 15,
      damageReductionPct: 7.5,
      lifestealPctPerPlayerLevel: 0.28,
      maxHpBonusPctPerPlayerLevel: 1.665,
    });
    expect(config.skills.skills[2]?.carnivorousPlant).toMatchObject({
      damagePctOfCurrentMaxHpPerPlayerLevel: 0.25,
      lifestealPct: 33.3,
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
      maxHealingPctOfCurrentMaxHpPerSecond: 4.17,
      bossDamagePct: 15,
    });
    expect(config.skills.skills[2]).toMatchObject({
      durationSec: 20,
      maxHpBonusPct: 25,
      experienceMagnetOnActivation: true,
      experienceGainMultiplierPct: 125,
    });
  });

  it("contains all task timings, round formulas, and reward guarantees", () => {
    expect(config.tasks.tasks).toHaveLength(3);
    expect(config.tasks.rounds).toBe(5);
    expect(config.tasks.refreshTimesSec).toEqual([120, 240, 360, 480, 600]);
    expect(config.tasks.spawnDistanceFromPlayerPx).toEqual({ minimum: 220, maximum: 320 });
    expect(config.tasks.tasks.map(({ id, timeoutSec }) => [id, timeoutSec])).toEqual([
      ["t_zone", 75],
      ["t_crystal", 60],
      ["t_sacrifice", 65],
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
      temporaryLuckBonus: 3,
      extraMetaGold: true,
      timeoutPenalty: "none",
    });
  });

  it("contains all six talents and the exact default save schema", () => {
    expect(config.talents.talents).toHaveLength(6);
    expect(config.talents.levelCap).toBe(5);
    expect(config.talents.upgradeCostGoldPerLevel).toEqual([50, 120, 250, 450, 800]);
    expect(config.talents.talents.map(({ id, bonusPerLevel }) => [id, bonusPerLevel])).toEqual([
      ["t_hp", 8],
      ["t_atk", 5],
      ["t_spd", 3],
      ["t_pickup", 8],
      ["t_luck", 1],
      ["t_lifesteal", 0.16],
    ]);
    expect(config.talents.talents.find(({ id }) => id === "t_lifesteal"))
      .toMatchObject({ name: "鲜血汲取", maxLevel: 5, valueUnit: "percent" });
    expect(config.talents.save).toEqual({
      storageKey: "black_rogue_save_v1",
      schemaVersion: 2,
      migratableSchemaVersions: [1],
      defaultValue: {
        schemaVersion: 2,
        gold: 0,
        talents: { t_hp: 0, t_atk: 0, t_spd: 0, t_pickup: 0, t_luck: 0, t_lifesteal: 0 },
        bestSurvivalSec: 0,
        totalClears: 0,
        settings: {
          sfx: true,
          vibrate: true,
          quality: "high",
          screenShake: true,
          damageNumbers: true,
          joystickMode: "floating",
        },
      },
    });
    expect(config.talents.saveCode).toEqual({ prefix: "BR2", maxLength: 512 });
  });
});
