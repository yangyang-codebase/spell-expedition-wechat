import { describe, expect, it } from "vitest";
import {
  game,
  skills as skillsConfig,
  talents,
  tasks as tasksConfig,
  waves,
  weapons as weaponsConfig,
} from "../../../src/config";
import { BattleEngine } from "../../../src/core/battle";
import type { BattleModal } from "../../../src/core/battle";

describe("headless battle engine", () => {
  it("spawns the final Boss with configured health", () => {
    const engine = new BattleEngine({ seed: 20261127 });
    const internals = engine as unknown as {
      playerX: number;
      playerY: number;
      spawnBoss(position: { x: number; y: number }): void;
    };

    internals.spawnBoss({
      x: internals.playerX + waves.simulation.bossEngagementDistancePx,
      y: internals.playerY,
    });

    const boss = engine.getSnapshot().enemies.find(({ kind }) => kind === "boss");
    const arrivalHealth = waves.boss.health * (1 + waves.boss.arrivalAura.enemyHealthBonusPct / 100);
    expect(boss?.maxHp).toBeCloseTo(arrivalHealth);
    expect(boss?.currentHp).toBeCloseTo(arrivalHealth);
  });

  it("keeps configured meta talents through level and Buff stat refreshes", () => {
    const engine = new BattleEngine({ seed: 10, talentLevels: { t_hp: 2, t_atk: 3, t_lifesteal: 5 } });
    const hpTalent = talents.talents.find(({ id }) => id === "t_hp")!;
    const attackTalent = talents.talents.find(({ id }) => id === "t_atk")!;
    const lifestealTalent = talents.talents.find(({ id }) => id === "t_lifesteal")!;
    expect(engine.getSnapshot().player.stats.layers.talents.maxHpBonusPct)
      .toBe(hpTalent.bonusPerLevel * 2);
    expect(engine.getSnapshot().player.stats.layers.talents.damageBonusPct)
      .toBe(attackTalent.bonusPerLevel * 3);
    expect(engine.getSnapshot().player.stats.layers.talents.lifestealPct)
      .toBe(lifestealTalent.bonusPerLevel * lifestealTalent.maxLevel!);

    engine.grantExperience(engine.getSnapshot().player.experienceToNextLevel);
    const modal = engine.getSnapshot().pendingModal;
    expect(modal?.type).toBe("upgrade_choice");
    if (modal?.type === "upgrade_choice") chooseFirstCard(engine, modal);

    expect(engine.getSnapshot().player.stats.layers.talents.maxHpBonusPct)
      .toBe(hpTalent.bonusPerLevel * 2);
    expect(engine.getSnapshot().player.stats.layers.talents.damageBonusPct)
      .toBe(attackTalent.bonusPerLevel * 3);
    expect(engine.getSnapshot().player.stats.layers.talents.lifestealPct)
      .toBe(lifestealTalent.bonusPerLevel * lifestealTalent.maxLevel!);
  });

  it("applies talent and active-skill lifesteal to weapon hits without healing from reflection", () => {
    const engine = new BattleEngine({
      seed: 13,
      initialCurrentHp: 1,
      talentLevels: { t_lifesteal: 5 },
    });
    engine.grantExperience(113);
    while (engine.getSnapshot().pendingModal?.type === "upgrade_choice") {
      chooseFirstCard(engine, engine.getSnapshot().pendingModal);
    }
    expect(engine.getSnapshot().pendingModal?.type).toBe("skill_choice");
    expect(engine.selectSkill("s_holy")).toBe(true);
    const skillUpgrade = engine.getSnapshot().pendingModal;
    expect(skillUpgrade?.type).toBe("upgrade_choice");
    if (skillUpgrade?.type !== "upgrade_choice") throw new Error("Expected a skill-upgrade modal");
    chooseFirstCard(engine, skillUpgrade);
    expect(engine.activateSkill("s_holy")).toBe(true);

    const internals = engine as unknown as {
      playerX: number;
      playerY: number;
      playerStats: {
        readonly currentHp: number;
        readonly stats: { readonly lifestealPct: number; readonly incomingDamageMultiplier: number };
        setCurrentHp(currentHp: number): void;
      };
      activeEnemies: object[];
      spawnEnemyFromType(typeId: string, position: { x: number; y: number }): void;
      resolveWeaponAttack(
        attack: { readonly damage: number; readonly critical: boolean; readonly weaponId: string },
        target: object,
      ): void;
      damagePlayer(baseDamage: number, attacker: object, source: "collision"): void;
    };
    internals.playerStats.setCurrentHp(1);
    internals.spawnEnemyFromType("stalker", { x: internals.playerX + 100, y: internals.playerY });
    const target = internals.activeEnemies[0]!;
    const lifestealTalent = talents.talents.find(({ id }) => id === "t_lifesteal")!;
    const level = engine.getSnapshot().player.level;
    const totalLifestealPct = lifestealTalent.bonusPerLevel * lifestealTalent.maxLevel! +
      skillsConfig.skills.find(({ id }) => id === "s_holy")!.lifestealPctPerPlayerLevel! * level;

    internals.resolveWeaponAttack({ damage: 10, critical: false, weaponId: "w_missile" }, target);

    expect(internals.playerStats.stats.lifestealPct).toBeCloseTo(totalLifestealPct);
    expect(internals.playerStats.currentHp).toBeCloseTo(1 + 10 * totalLifestealPct / 100);

    internals.playerStats.setCurrentHp(50);
    internals.damagePlayer(10, target, "collision");
    expect(internals.playerStats.currentHp).toBeCloseTo(
      50 - 10 * internals.playerStats.stats.incomingDamageMultiplier,
    );
  });

  it("keeps active skill multipliers through level and Buff refreshes", () => {
    const engine = new BattleEngine({ seed: 11 });
    engine.grantExperience(113);
    while (engine.getSnapshot().pendingModal?.type === "upgrade_choice") {
      chooseFirstCard(engine, engine.getSnapshot().pendingModal);
    }
    expect(engine.getSnapshot().pendingModal?.type).toBe("skill_choice");

    expect(engine.selectSkill("s_holy")).toBe(true);
    const skillDraft = engine.getSnapshot().pendingModal;
    expect(skillDraft?.type).toBe("upgrade_choice");
    chooseFirstCard(engine, skillDraft);
    expect(engine.activateSkill("s_holy")).toBe(true);
    const holyReduction = 1 - skillsConfig.skills.find(({ id }) => id === "s_holy")!.damageReductionPct! / 100;
    expect(engine.getSnapshot().player.stats.incomingDamageMultiplier).toBeCloseTo(holyReduction);

    engine.grantExperience(79);
    const activeBeforeChoice = engine.getSnapshot().player.skills.find(
      (skill) => skill.skillId === "s_holy",
    );
    expect(activeBeforeChoice?.phase).toBe("active");
    const upgradeDraft = engine.getSnapshot().pendingModal;
    expect(upgradeDraft?.type).toBe("upgrade_choice");
    chooseFirstCard(engine, upgradeDraft);

    const refreshed = engine.getSnapshot();
    expect(refreshed.player.skills.find((skill) => skill.skillId === "s_holy")?.phase)
      .toBe("active");
    expect(refreshed.player.stats.incomingDamageMultiplier).toBeCloseTo(holyReduction);
    const holySkill = skillsConfig.skills.find(({ id }) => id === "s_holy")!;
    expect(refreshed.player.stats.layers.skills.maxHpBonusPct).toBeCloseTo(
      holySkill.maxHpBonusPctPerPlayerLevel! * refreshed.player.level,
    );
  });

  it("records immediate defeat and freezes its settlement snapshot", () => {
    const engine = new BattleEngine({ seed: 12, initialCurrentHp: 0 });
    const snapshot = engine.getSnapshot();

    expect(snapshot.outcome).toBe("defeat");
    expect(snapshot.result?.outcome).toBe("defeat");
    expect(snapshot.result?.survivalSeconds).toBe(0);
    expect(snapshot.pendingModal?.type).toBe("settlement");
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.player)).toBe(true);
  });

  it("spawns a small group from the configured wave pack", () => {
    const engine = new BattleEngine({ seed: 20261125 });
    engine.simulateFor(waves.simulation.stepSeconds);
    const snapshot = engine.getSnapshot();
    expect(snapshot.enemies).toHaveLength(0);
    expect(snapshot.spawnRifts).toHaveLength(1);
    expect(snapshot.spawnRifts[0]?.type).toBe("normal");

    const rift = snapshot.spawnRifts[0]!;
    engine.simulateFor(Math.max(
      0,
      rift.secondsRemaining - waves.simulation.stepSeconds,
    ));
    expect(engine.getSnapshot().enemies).toHaveLength(0);

    engine.simulateFor(waves.simulation.stepSeconds * 2);
    const enemies = engine.getSnapshot().enemies;
    expect(enemies.length).toBeGreaterThanOrEqual(waves.simulation.enemyPackSize.minimum);
    expect(enemies.length).toBeLessThanOrEqual(waves.simulation.enemyPackSize.maximum);
    expect(engine.getSnapshot().spawnRifts).toHaveLength(0);
  });

  it("keeps bomber spawn share between eight and twelve percent in every wave", () => {
    const engine = new BattleEngine({ seed: 20261126 });
    const internals = engine as unknown as {
      pickEnemyType(
        typeIds: readonly string[],
        weights: Readonly<Partial<Record<string, number>>>,
      ): string;
    };
    const sampleCount = 10_000;
    const rates: Record<string, number> = {};

    for (const phase of waves.phases.slice(0, 3)) {
      const weights = phase.enemySpawnWeights;
      if (!phase.enemyTypeIds || !weights?.bomber) {
        throw new Error(`Missing spawn weights for ${phase.id}`);
      }
      const bombers = Array.from({ length: sampleCount }, () =>
        internals.pickEnemyType(phase.enemyTypeIds!, weights),
      ).filter((typeId) => typeId === "bomber").length;
      const rate = bombers / sampleCount;
      rates[phase.id] = rate;
      expect(rate).toBeGreaterThanOrEqual(0.08);
      expect(rate).toBeLessThanOrEqual(0.12);
    }
    console.warn("EP09 weighted bomber spawn sampling", JSON.stringify(rates));
  });

  it("spawns a bomber during the first thirty seconds", () => {
    const engine = new BattleEngine({ seed: 20261126, autoPlay: true });
    const internals = engine as unknown as {
      activeEnemies: readonly { typeId: string }[];
    };
    let observedBomber = false;
    for (let elapsed = 0; elapsed < 30 && !observedBomber; elapsed += waves.simulation.stepSeconds) {
      engine.simulateFor(waves.simulation.stepSeconds);
      observedBomber = internals.activeEnemies.some(({ typeId }) => typeId === "bomber");
    }
    expect(observedBomber).toBe(true);
  });

  it("turns auto-evade direction back into the arena near a corner", () => {
    const engine = new BattleEngine({ seed: 20261128 });
    const internals = engine as unknown as {
      playerX: number;
      playerY: number;
      getAutoEvadeDirection(nearest: { x: number; y: number }): { x: number; y: number };
    };
    internals.playerX = waves.simulation.arenaWidthPx - waves.simulation.playerRadiusPx;
    internals.playerY = waves.simulation.arenaHeightPx - waves.simulation.playerRadiusPx;
    const direction = internals.getAutoEvadeDirection({
      x: internals.playerX - waves.simulation.playerRadiusPx,
      y: internals.playerY,
    });

    expect(direction.x).toBeLessThan(0);
    expect(direction.y).toBeLessThan(0);
  });

  it("damages on first enemy contact, preserves contact cooldown after separation, and limits same-frame swarm hits", () => {
    const engine = new BattleEngine({ seed: 20261127, autoMovement: false });
    const internals = engine as unknown as {
      playerX: number;
      playerY: number;
      playerContactInvulnerabilityRemaining: number;
      playerStats: { readonly currentHp: number };
      activeEnemies: Array<{
        readonly typeId: string;
        x: number;
        y: number;
        moveSpeed: number;
        contactCooldown: number;
      }>;
      spawnEnemyFromType(typeId: string, position: { x: number; y: number }): void;
      updateEnemies(deltaSeconds: number): void;
    };
    const center = { x: 1200, y: 1200 };
    internals.playerX = center.x;
    internals.playerY = center.y;
    internals.spawnEnemyFromType("stalker", center);
    internals.spawnEnemyFromType("stalker", center);
    for (const enemy of internals.activeEnemies) enemy.moveSpeed = 0;

    const hpBeforeContact = internals.playerStats.currentHp;
    internals.updateEnemies(waves.simulation.stepSeconds);
    expect(hpBeforeContact - internals.playerStats.currentHp)
      .toBe(waves.enemyTypes.find(({ id }) => id === "stalker")?.collisionDamage);
    expect(internals.playerContactInvulnerabilityRemaining)
      .toBe(waves.simulation.playerContactInvulnerabilitySec);

    const first = internals.activeEnemies[0]!;
    internals.activeEnemies.splice(1);
    first.x += waves.simulation.playerRadiusPx + waves.simulation.autoPickupThreatDistancePx;
    internals.playerContactInvulnerabilityRemaining = 0;
    internals.updateEnemies(0.3);
    const cooldownAfterSeparation = first.contactCooldown;
    expect(cooldownAfterSeparation).toBeLessThan(
      waves.enemyTypes.find(({ id }) => id === "stalker")!.attackIntervalSec,
    );
    first.x = center.x;
    const hpBeforeEarlyRecontact = internals.playerStats.currentHp;
    internals.updateEnemies(cooldownAfterSeparation / 2);
    expect(internals.playerStats.currentHp).toBe(hpBeforeEarlyRecontact);
    internals.updateEnemies(cooldownAfterSeparation / 2 + waves.simulation.stepSeconds);
    expect(internals.playerStats.currentHp).toBeLessThan(hpBeforeEarlyRecontact);
  });

  it("publishes the fixed five spawn nests and composite terrain", () => {
    const snapshot = new BattleEngine({ seed: 20261125 }).getSnapshot();
    expect(snapshot.spawnPoints.map(({ id, position }) => [id, position.x, position.y]))
      .toEqual(waves.simulation.arenaSpawnPoints.map(({ id, x, y }) => [id, x, y]));
    expect(waves.simulation.arenaTerrainGroups.filter(({ kind }) => kind === "ruined_wall")).toHaveLength(5);
    expect(waves.simulation.arenaTerrainGroups.filter(({ kind }) => kind === "deadwood")).toHaveLength(5);
    expect(snapshot.arena.obstacles).toHaveLength(waves.simulation.arenaObstacles.length);
  });

  it("primes a bomber for two seconds and applies its true-damage floor to the player through Holy", () => {
    const engine = new BattleEngine({ seed: 20261129 });
    const internals = engine as unknown as {
      playerX: number; playerY: number; elapsedSeconds: number;
      readonly playerStats: { readonly currentHp: number; readonly maxHp: number; readonly stats: { readonly incomingDamageMultiplier: number }; setActiveSkills(ids: readonly string[]): void };
      readonly activeEnemies: { x: number; y: number; kind: string; typeId: string; health: number; selfDestructAt: number | undefined }[];
      spawnEnemyFromType(id: string, position: { x: number; y: number }): void;
      spawnBoss(position: { x: number; y: number }): void;
      rebuildSpatialGrid(): void; updateSelfDestructs(): void;
      readonly activeDamageTexts: readonly { readonly source: string }[];
    };
    internals.playerStats.setActiveSkills(["s_holy"]);
    const playerHp = internals.playerStats.currentHp;
    const damageMultiplier = internals.playerStats.stats.incomingDamageMultiplier;
    const bomberPosition = { x: internals.playerX + 50, y: internals.playerY };
    internals.spawnEnemyFromType("bomber", bomberPosition);
    internals.spawnEnemyFromType("stalker", { x: bomberPosition.x + 12, y: bomberPosition.y });
    internals.spawnEnemyFromType("bomber", { x: bomberPosition.x + 70, y: bomberPosition.y });
    internals.spawnBoss({ x: bomberPosition.x + 20, y: bomberPosition.y });
    const chainedBomber = internals.activeEnemies.filter(({ typeId }) => typeId === "bomber")[1]!;
    chainedBomber.health = 1000;
    chainedBomber.selfDestructAt = 10;
    const chainedBomberHealth = chainedBomber.health;
    internals.rebuildSpatialGrid();
    internals.updateSelfDestructs();
    const bomber = internals.activeEnemies.find((enemy) => enemy.kind === "normal")!;
    expect(bomber.selfDestructAt).toBe(waves.simulation.selfDestruct.fuseSeconds);
    const beforeExplosionStalker = internals.activeEnemies.find((enemy) => enemy !== bomber && enemy.health < waves.boss.health)!;
    const stalkerHp = beforeExplosionStalker.health;
    const boss = internals.activeEnemies.find((enemy) => enemy.kind === "boss")!;
    const bossHp = boss.health;
    internals.elapsedSeconds = waves.simulation.selfDestruct.fuseSeconds;
    internals.rebuildSpatialGrid();
    internals.updateSelfDestructs();
    const selfDestruct = waves.simulation.selfDestruct;
    // Holy reduction applies first; the configured true-damage floor applies when the mitigated hit is lower.
    const mitigated = internals.playerStats.maxHp * selfDestruct.playerMaxHpDamagePct / 100 * damageMultiplier;
    const floor = internals.playerStats.maxHp * selfDestruct.playerMinTrueDamagePctOfMaxHp / 100;
    expect(damageMultiplier).toBeLessThan(1);
    expect(internals.playerStats.currentHp).toBeCloseTo(playerHp - Math.max(mitigated, floor));
    expect(beforeExplosionStalker.health).toBeLessThan(stalkerHp);
    expect(chainedBomber.health).toBeLessThan(chainedBomberHealth);
    expect(internals.activeEnemies).toContain(chainedBomber);
    const healthGrowth = waves.simulation.monsterHealthGrowth;
    const elapsedMinutes = waves.simulation.selfDestruct.fuseSeconds / waves.simulation.secondsPerMinute;
    const expectedGrowth = Math.min(healthGrowth.maximumMultiplier,
      1 + healthGrowth.linearPerMinute * elapsedMinutes +
        healthGrowth.quadraticPerMinuteSquared * elapsedMinutes * elapsedMinutes);
    const bossDamageTaken = 1 - (waves.boss.arrivalAura.enemyDamageReductionPct + waves.boss.damageReductionPct) / 100;
    expect(boss.health).toBeCloseTo(bossHp - waves.simulation.selfDestruct.enemyBaseDamage *
      expectedGrowth * waves.simulation.selfDestruct.bossDamagePct / 100 * bossDamageTaken);
    expect(internals.activeEnemies).not.toContain(bomber);
    expect(internals.activeDamageTexts.some(({ source }) => source === "self_destruct")).toBe(true);
  });

  it("applies the self-destruct true-damage floor when reduction would push damage below it", () => {
    const engine = new BattleEngine({ seed: 20261131 });
    const internals = engine as unknown as {
      playerX: number; playerY: number;
      readonly playerStats: { readonly currentHp: number; readonly maxHp: number; readonly stats: object };
      readonly activeEnemies: { typeId: string; selfDestructAt: number | undefined }[];
      elapsedSeconds: number;
      spawnEnemyFromType(id: string, position: { x: number; y: number }): void;
      rebuildSpatialGrid(): void; updateSelfDestructs(): void;
    };
    const original = internals.playerStats.stats;
    Object.defineProperty(internals.playerStats, "stats", {
      get: () => ({ ...original, incomingDamageMultiplier: 0.5 }),
    });
    const playerHp = internals.playerStats.currentHp;
    internals.spawnEnemyFromType("bomber", { x: internals.playerX + 40, y: internals.playerY });
    internals.rebuildSpatialGrid();
    internals.updateSelfDestructs();
    internals.elapsedSeconds = waves.simulation.selfDestruct.fuseSeconds;
    internals.rebuildSpatialGrid();
    internals.updateSelfDestructs();
    const floor = internals.playerStats.maxHp * waves.simulation.selfDestruct.playerMinTrueDamagePctOfMaxHp / 100;
    expect(waves.simulation.selfDestruct.playerMaxHpDamagePct * 0.5).toBeLessThan(
      waves.simulation.selfDestruct.playerMinTrueDamagePctOfMaxHp,
    );
    expect(internals.playerStats.currentHp).toBeCloseTo(playerHp - floor);
  });

  it("uses the configured regular self-destruct damage when it exceeds its true-damage floor", () => {
    const engine = new BattleEngine({ seed: 20261130 });
    const internals = engine as unknown as {
      playerX: number; playerY: number; elapsedSeconds: number;
      readonly playerStats: { readonly currentHp: number; readonly maxHp: number };
      spawnEnemyFromType(id: string, position: { x: number; y: number }): void;
      rebuildSpatialGrid(): void; updateSelfDestructs(): void;
    };
    const initialHp = internals.playerStats.currentHp;
    internals.spawnEnemyFromType("bomber", {
      x: internals.playerX + waves.simulation.selfDestruct.triggerRadiusPx / 2,
      y: internals.playerY,
    });
    internals.rebuildSpatialGrid();
    internals.updateSelfDestructs();
    internals.elapsedSeconds = waves.simulation.selfDestruct.fuseSeconds;
    internals.rebuildSpatialGrid();
    internals.updateSelfDestructs();

    expect(internals.playerStats.currentHp).toBeCloseTo(initialHp - internals.playerStats.maxHp *
      waves.simulation.selfDestruct.playerMaxHpDamagePct / 100);
  });

  it("lets bombers approach before priming and preserves the fuse once primed", () => {
    const engine = new BattleEngine({ seed: 20261131 });
    const internals = engine as unknown as {
      playerX: number; playerY: number; elapsedSeconds: number;
      readonly activeEnemies: { x: number; y: number; moveSpeed: number; selfDestructAt: number | undefined }[];
      spawnEnemyFromType(id: string, position: { x: number; y: number }): void;
      updateEnemies(deltaSeconds: number): void;
      updateSelfDestructs(): void;
      rebuildSpatialGrid(): void;
      applyDamageToEnemy(
        enemy: object,
        damage: number,
        source: string,
        critical: boolean,
        weaponId?: string,
      ): void;
    };
    const initial = { x: internals.playerX + 200, y: internals.playerY };
    internals.spawnEnemyFromType("bomber", initial);
    const bomber = internals.activeEnemies[0]!;

    internals.updateEnemies(1);
    expect(bomber.x).toBeLessThan(initial.x);
    expect(bomber.selfDestructAt).toBeUndefined();
    internals.updateEnemies(0.4);
    internals.elapsedSeconds = 1.4;
    internals.rebuildSpatialGrid();
    internals.updateSelfDestructs();
    expect(bomber.selfDestructAt).toBe(1.4 + waves.simulation.selfDestruct.fuseSeconds);

    const primedPosition = { x: bomber.x, y: bomber.y };
    internals.updateEnemies(1);
    internals.applyDamageToEnemy(bomber, Number.MAX_SAFE_INTEGER, "weapon", false);
    expect(bomber.x).toBeCloseTo(
      primedPosition.x - bomber.moveSpeed * waves.simulation.selfDestruct.primedMoveSpeedMultiplier,
    );
    expect(bomber.y).toBe(primedPosition.y);
    expect(internals.activeEnemies).toContain(bomber);
    expect(bomber.selfDestructAt).toBe(1.4 + waves.simulation.selfDestruct.fuseSeconds);

    internals.elapsedSeconds = 1.4 + waves.simulation.selfDestruct.fuseSeconds;
    internals.rebuildSpatialGrid();
    internals.updateSelfDestructs();
    expect(internals.activeEnemies).not.toContain(bomber);
  });

  it("merges overflow experience orbs without losing value and caps damage texts", () => {
    const engine = new BattleEngine({ seed: 20261130 });
    const internals = engine as unknown as {
      spawnExperienceOrb(x: number, y: number, value: number): void;
      createDamageText(x: number, y: number, damage: number, source: string, critical: boolean): void;
      readonly activeOrbs: readonly { readonly kind: string; readonly value: number }[];
      readonly activeDamageTexts: readonly { readonly damage: number }[];
    };
    for (let index = 0; index < waves.simulation.maxActiveExperienceOrbs + 25; index += 1) {
      internals.spawnExperienceOrb(400 + index, 400, 2);
    }
    expect(internals.activeOrbs.filter(({ kind }) => kind === "experience")).toHaveLength(100);
    expect(internals.activeOrbs.reduce((sum, orb) => sum + (orb.kind === "experience" ? orb.value : 0), 0))
      .toBe((waves.simulation.maxActiveExperienceOrbs + 25) * 2);
    for (let index = 0; index < waves.simulation.maxActiveDamageTexts + 15; index += 1) {
      internals.createDamageText(index, 0, index, "weapon", false);
    }
    expect(internals.activeDamageTexts).toHaveLength(waves.simulation.maxActiveDamageTexts);
    expect(internals.activeDamageTexts[0]?.damage).toBe(15);
  });
  it("grows enemy health smoothly with elapsed battle minutes", () => {
    const engine = new BattleEngine({ seed: 20261130 });
    const internals = engine as unknown as {
      elapsedSeconds: number;
      readonly activeEnemies: { readonly health: number; readonly healthMultiplier: number }[];
      spawnEnemyFromType(typeId: string, position: { x: number; y: number }): void;
    };
    internals.elapsedSeconds = waves.simulation.secondsPerMinute;
    internals.spawnEnemyFromType("stalker", { x: 1200, y: 1200 });

    const growth = waves.simulation.monsterHealthGrowth;
    const expectedMultiplier = 1 + growth.linearPerMinute +
      growth.quadraticPerMinuteSquared;
    expect(internals.activeEnemies[0]?.healthMultiplier).toBeCloseTo(expectedMultiplier);
    expect(internals.activeEnemies[0]?.health).toBeCloseTo(
      waves.enemyTypes[0]!.health * expectedMultiplier,
    );
  });

  it("scales newly spawned monster movement and damage with battle time", () => {
    const engine = new BattleEngine({ seed: 20261131 });
    const internals = engine as unknown as {
      elapsedSeconds: number;
      readonly activeEnemies: {
        readonly health: number;
        readonly healthMultiplier: number;
        readonly moveSpeed: number;
        readonly collisionDamage: number;
      }[];
      spawnEnemyFromType(typeId: string, position: { x: number; y: number }): void;
    };
    internals.elapsedSeconds = waves.simulation.secondsPerMinute * 2;
    internals.spawnEnemyFromType("stalker", { x: 1200, y: 1200 });

    const enemy = internals.activeEnemies[0]!;
    const damageGrowth = waves.simulation.monsterDamageGrowth;
    const moveGrowth = waves.simulation.monsterMoveSpeedGrowth;
    const damageMultiplier = Math.min(
      damageGrowth.maximumMultiplier,
      1 + damageGrowth.linearPerMinute * 2,
    );
    const moveMultiplier = Math.min(
      moveGrowth.maximumMultiplier,
      1 + moveGrowth.linearPerMinute * 2,
    );
    const definition = waves.enemyTypes.find(({ id }) => id === "stalker")!;

    expect(enemy.collisionDamage).toBeCloseTo(definition.collisionDamage * damageMultiplier);
    expect(enemy.moveSpeed).toBeCloseTo(definition.moveSpeedPxPerSec * moveMultiplier);
  });

  it("applies the configured monster growth at the 11.25-minute Boss boundary", () => {
    const engine = new BattleEngine({ seed: 20261202 });
    const internals = engine as unknown as {
      elapsedSeconds: number;
      readonly activeEnemies: {
        readonly health: number;
        readonly healthMultiplier: number;
        readonly moveSpeed: number;
        readonly collisionDamage: number;
      }[];
      spawnEnemyFromType(typeId: string, position: { x: number; y: number }): void;
    };
    internals.elapsedSeconds = game.finalBossSpawnSec;
    internals.spawnEnemyFromType("stalker", { x: 1200, y: 1200 });

    const enemy = internals.activeEnemies[0]!;
    const elapsedMinutes = game.finalBossSpawnSec / waves.simulation.secondsPerMinute;
    const healthGrowth = waves.simulation.monsterHealthGrowth;
    const damageGrowth = waves.simulation.monsterDamageGrowth;
    const moveGrowth = waves.simulation.monsterMoveSpeedGrowth;
    const healthMultiplier = Math.min(
      healthGrowth.maximumMultiplier,
      1 + healthGrowth.linearPerMinute * elapsedMinutes +
        healthGrowth.quadraticPerMinuteSquared * elapsedMinutes * elapsedMinutes,
    );
    const damageMultiplier = Math.min(
      damageGrowth.maximumMultiplier,
      1 + damageGrowth.linearPerMinute * elapsedMinutes,
    );
    const moveMultiplier = Math.min(
      moveGrowth.maximumMultiplier,
      1 + moveGrowth.linearPerMinute * elapsedMinutes,
    );
    const definition = waves.enemyTypes.find(({ id }) => id === "stalker")!;

    expect(enemy.healthMultiplier).toBeCloseTo(healthMultiplier);
    expect(enemy.health).toBeCloseTo(definition.health * healthMultiplier);
    expect(enemy.collisionDamage).toBeCloseTo(definition.collisionDamage * damageMultiplier);
    expect(enemy.moveSpeed).toBeCloseTo(definition.moveSpeedPxPerSec * moveMultiplier);
  });

  it("flies fireballs straight, detonates on the first enemy, and damages nearby enemies", () => {
    const engine = new BattleEngine({ seed: 20261201 });
    const internals = engine as unknown as {
      playerX: number;
      playerY: number;
      elapsedSeconds: number;
      inventory: { applyUpgrade(weaponId: string): unknown };
      readonly activeEnemies: { x: number; y: number; health: number }[];
      readonly activeAttacks: { attackKind?: string; x: number; y: number; vx: number; resolved: boolean }[];
      readonly damageByWeapon: Record<string, number>;
      spawnEnemyFromType(typeId: string, position: { x: number; y: number }): void;
      rebuildSpatialGrid(): void;
      advanceWeapons(deltaSeconds: number): void;
      updateAttacks(deltaSeconds: number): void;
    };
    internals.inventory.applyUpgrade("w_fireball");
    internals.spawnEnemyFromType("stalker", { x: internals.playerX + 160, y: internals.playerY });
    internals.spawnEnemyFromType("raider", { x: internals.playerX + 190, y: internals.playerY });
    const originalHealth = internals.activeEnemies.map(({ health }) => health);
    internals.rebuildSpatialGrid();
    internals.advanceWeapons(0.1);

    const projectile = internals.activeAttacks.find(({ attackKind }) => attackKind === "fireball")!;
    expect(projectile.vx).toBeGreaterThan(0);
    expect(projectile.y).toBe(internals.playerY);
    expect(internals.activeEnemies.map(({ health }) => health)).toEqual(originalHealth);

    internals.elapsedSeconds = 0.5;
    internals.updateAttacks(0.4);

    expect(internals.activeEnemies).toHaveLength(2);
    expect(internals.activeEnemies.every(({ health }, index) => health < originalHealth[index]!)).toBe(true);
    expect(internals.damageByWeapon.w_fireball).toBeGreaterThan(0);
    expect(internals.activeAttacks.some(({ attackKind, resolved }) =>
      attackKind === "fireball" && resolved,
    )).toBe(true);
  });

  it("detonates fireballs on magic crystals and splashes nearby enemies", () => {
    const engine = new BattleEngine({ seed: 20261202 });
    const internals = engine as unknown as {
      playerX: number;
      playerY: number;
      elapsedSeconds: number;
      inventory: { applyUpgrade(weaponId: string): unknown };
      activeTask: {
        kind: string;
        targetId: string;
        x: number;
        y: number;
        health: number;
        maxHealth: number;
      } | undefined;
      readonly activeEnemies: { x: number; y: number; health: number }[];
      rebuildSpatialGrid(): void;
      advanceWeapons(deltaSeconds: number): void;
      updateAttacks(deltaSeconds: number): void;
      spawnEnemyFromType(typeId: string, position: { x: number; y: number }): void;
    };
    internals.inventory.applyUpgrade("w_fireball");
    internals.activeTask = {
      kind: "destroy_crystal",
      targetId: "crystal-1",
      x: internals.playerX + 160,
      y: internals.playerY,
      health: 500,
      maxHealth: 500,
    };
    internals.spawnEnemyFromType("stalker", { x: internals.playerX + 190, y: internals.playerY });
    const healthBefore = internals.activeEnemies[0]!.health;
    internals.rebuildSpatialGrid();
    internals.advanceWeapons(0.1);
    internals.elapsedSeconds = 0.5;
    internals.updateAttacks(0.4);

    expect(internals.activeTask.health).toBeLessThan(500);
    expect(internals.activeEnemies[0]!.health).toBeLessThan(healthBefore);
  });

  it("applies boss red-area damage and Holy mitigation to the locked player position", () => {
    const simulateWarning = (withHoly: boolean): { before: number; after: number; multiplier: number } => {
      const engine = new BattleEngine({ seed: withHoly ? 20261203 : 20261202 });
      const internals = engine as unknown as {
        playerX: number;
        playerY: number;
        readonly playerStats: {
          readonly currentHp: number;
          readonly stats: { readonly incomingDamageMultiplier: number };
          setActiveSkills(skillIds: readonly string[]): void;
        };
        readonly activeEnemies: {
          kind: string;
          warningRemaining: number;
          warningX: number;
          warningY: number;
        }[];
        spawnBoss(position: { x: number; y: number }): void;
        updateBossWarning(boss: object, deltaSeconds: number): void;
      };
      if (withHoly) internals.playerStats.setActiveSkills(["s_holy"]);
      const before = internals.playerStats.currentHp;
      const multiplier = internals.playerStats.stats.incomingDamageMultiplier;
      internals.spawnBoss({ x: internals.playerX + 300, y: internals.playerY });
      const boss = internals.activeEnemies[0]!;
      boss.warningX = internals.playerX;
      boss.warningY = internals.playerY;
      boss.warningRemaining = waves.boss.redAreaAttack.warningDurationSec;
      internals.updateBossWarning(boss, waves.boss.redAreaAttack.warningDurationSec);
      return { before, after: internals.playerStats.currentHp, multiplier };
    };

    const unmitigated = simulateWarning(false);
    const holy = simulateWarning(true);
    expect(unmitigated.before - unmitigated.after).toBeCloseTo(
      Math.min(unmitigated.before, waves.boss.redAreaAttack.damage),
    );
    expect(holy.before - holy.after).toBeCloseTo(
      Math.min(holy.before, waves.boss.redAreaAttack.damage * holy.multiplier),
    );
    expect(holy.multiplier).toBeLessThan(unmitigated.multiplier);
  });

  it("centers a new boss red-area warning on the player beside an obstacle", () => {
    const engine = new BattleEngine({ seed: 20261204 });
    const internals = engine as unknown as {
      playerX: number;
      playerY: number;
      readonly activeEnemies: {
        kind: string;
        redAreaCooldown: number;
        warningRemaining: number;
        warningX: number;
        warningY: number;
      }[];
      spawnBoss(position: { x: number; y: number }): void;
      updateBossWarning(boss: object, deltaSeconds: number): void;
    };
    const obstacle = waves.simulation.arenaObstacles[0]!;
    internals.playerX = obstacle.x + obstacle.radiusPx + waves.simulation.playerRadiusPx;
    internals.playerY = obstacle.y;
    internals.spawnBoss({ x: internals.playerX + waves.simulation.playerRadiusPx, y: internals.playerY });
    const boss = internals.activeEnemies[0]!;
    boss.redAreaCooldown = 0;

    internals.updateBossWarning(boss, 0);

    expect(boss.warningX).toBe(internals.playerX);
    expect(boss.warningY).toBe(internals.playerY);
  });

  it("finds a safe sacrifice-task position when the player is pressed into a map corner", () => {
    const engine = new BattleEngine({ seed: 20261201 });
    const internals = engine as unknown as {
      elapsedSeconds: number;
      playerX: number;
      playerY: number;
      nextTaskIndex: number;
      spawnScheduledTask(): void;
    };
    internals.elapsedSeconds = tasksConfig.refreshTimesSec[2]!;
    internals.playerX = waves.simulation.playerRadiusPx;
    internals.playerY = waves.simulation.playerRadiusPx;
    internals.nextTaskIndex = 2;

    expect(() => internals.spawnScheduledTask()).not.toThrow();
    expectTaskAvoidsPillars(engine);
    const task = engine.getSnapshot().task!;
    expect(task.id).toBe("t_sacrifice");
    expect(task.radiusPx).toBe(130);
    expect(task.position.x).toBeGreaterThanOrEqual(task.radiusPx);
    expect(task.position.y).toBeGreaterThanOrEqual(task.radiusPx);
    expect(task.position.x).toBeLessThanOrEqual(waves.simulation.arenaWidthPx - task.radiusPx);
    expect(task.position.y).toBeLessThanOrEqual(waves.simulation.arenaHeightPx - task.radiusPx);
  });

  it("keeps the player, enemies, rifts, and tasks outside the configured pillars", () => {
    const engine = new BattleEngine({
      seed: 20261126,
      autoPlay: true,
      autoMovement: false,
    });
    const step = waves.simulation.stepSeconds;
    for (let elapsed = 0; elapsed < 5; elapsed += step) {
      engine.setMovementDirection(0, -1);
      engine.advance(step);
      const snapshot = engine.getSnapshot();
      for (const obstacle of snapshot.arena.obstacles) {
        const playerDistance = Math.hypot(
          snapshot.player.position.x - obstacle.x,
          snapshot.player.position.y - obstacle.y,
        );
        expect(playerDistance).toBeGreaterThanOrEqual(
          waves.simulation.playerRadiusPx + obstacle.radiusPx - waves.simulation.obstacleCollisionSkinPx,
        );
        for (const enemy of snapshot.enemies) {
          const enemyDistance = Math.hypot(
            enemy.position.x - obstacle.x,
            enemy.position.y - obstacle.y,
          );
          expect(enemyDistance).toBeGreaterThanOrEqual(
            enemy.radiusPx + obstacle.radiusPx - waves.simulation.obstacleCollisionSkinPx,
          );
        }
        for (const rift of snapshot.spawnRifts) {
          const riftDistance = Math.hypot(
            rift.position.x - obstacle.x,
            rift.position.y - obstacle.y,
          );
          expect(riftDistance).toBeGreaterThanOrEqual(
            rift.radiusPx + obstacle.radiusPx,
          );
        }
      }
    }

    const refreshTimes = tasksConfig.refreshTimesSec;
    simulateWhileWandering(engine, refreshTimes[0]!, true);
    expectTaskAvoidsPillars(engine);
    simulateWhileWandering(
      engine,
      refreshTimes[1]! - refreshTimes[0]! + waves.simulation.stepSeconds,
      true,
    );
    expect(engine.getSnapshot().task?.id).toBe("t_crystal");
    expectTaskAvoidsPillars(engine);
    simulateWhileWandering(
      engine,
      refreshTimes[2]! - refreshTimes[1]! + waves.simulation.stepSeconds,
      true,
    );
    expect(engine.getSnapshot().task?.id).toBe("t_sacrifice");
    expectTaskAvoidsPillars(engine);
  });

  it("destroys enemy projectiles when they reach a pillar", () => {
    const engine = new BattleEngine({ seed: 20261127 });
    const internals = engine as unknown as {
      playerX: number; playerY: number;
      readonly playerStats: { readonly currentHp: number };
      createEnemyAttack(enemy: object, distance: number): void;
      updateAttacks(deltaSeconds: number): void;
      readonly activeAttacks: readonly unknown[];
    };
    const initialHp = internals.playerStats.currentHp;
    const pillar = waves.simulation.arenaObstacles[0]!;
    internals.playerX = pillar.x + 320;
    internals.playerY = pillar.y;

    internals.createEnemyAttack({
      id: "ranger-behind-pillar",
      x: pillar.x - 180,
      y: pillar.y,
      projectileSpeed: 210,
      collisionDamage: 2,
    }, 500);
    internals.updateAttacks(0.7);

    expect(internals.activeAttacks).toHaveLength(0);
    expect(internals.playerStats.currentHp).toBe(initialHp);
  });

  it("keeps active attack entities within the configured pool capacity", () => {
    const engine = new BattleEngine({ seed: 20261126 });
    const internals = engine as unknown as {
      acquireAttack(): object;
      activeAttacks: object[];
    };
    for (let index = 0; index <= waves.simulation.poolCapacity.attacks; index += 1) {
      internals.activeAttacks.push(internals.acquireAttack());
    }
    expect(internals.activeAttacks).toHaveLength(waves.simulation.poolCapacity.attacks);
  });

  it("caps live enemies and makes room for the final Boss without exceeding the cap", () => {
    const engine = new BattleEngine({ seed: 20261201 });
    const internals = engine as unknown as {
      readonly activeEnemies: readonly { readonly kind: string }[];
      spawnEnemyFromType(typeId: string, position: { x: number; y: number }): void;
      spawnBoss(position: { x: number; y: number }): void;
      rebuildSpatialGrid(): void;
      getPoolStatistics(): { readonly enemies: { readonly active: number } };
    };
    for (let index = 0; index < waves.simulation.maxAliveEnemies + 10; index += 1) {
      internals.spawnEnemyFromType("stalker", { x: 600 + index, y: 600 });
    }
    expect(internals.activeEnemies).toHaveLength(waves.simulation.maxAliveEnemies);

    internals.rebuildSpatialGrid();
    internals.spawnBoss({ x: 1200, y: 1200 });
    expect(internals.activeEnemies).toHaveLength(waves.simulation.maxAliveEnemies);
    expect(internals.activeEnemies.some(({ kind }) => kind === "boss")).toBe(true);
    expect(internals.getPoolStatistics().enemies.active).toBe(waves.simulation.maxAliveEnemies);
  });

  it("lets an enemy slide around a pillar and keep approaching its target", () => {
    const engine = new BattleEngine({ seed: 20261128 });
    const internals = engine as unknown as {
      moveWithPillarSliding(
        position: { x: number; y: number },
        destination: { x: number; y: number },
        entityRadius: number,
        target: { x: number; y: number },
      ): { x: number; y: number };
    };
    const pillar = waves.simulation.arenaObstacles[0]!;
    const target = { x: pillar.x, y: pillar.y };
    const entityRadius = waves.enemyTypes[0]!.radiusPx;
    let position = { x: pillar.x, y: pillar.y - 400 };
    const initialDistance = Math.hypot(target.x - position.x, target.y - position.y);

    for (let step = 0; step < 80; step += 1) {
      const dx = target.x - position.x;
      const dy = target.y - position.y;
      const distance = Math.hypot(dx, dy);
      const nextPosition = {
        x: position.x + dx / distance * 5,
        y: position.y + dy / distance * 5,
      };
      position = internals.moveWithPillarSliding(
        position,
        nextPosition,
        entityRadius,
        target,
      );
    }

    expect(Math.hypot(position.x - pillar.x, position.y - pillar.y)).toBeGreaterThanOrEqual(
      entityRadius + pillar.radiusPx - waves.simulation.obstacleCollisionSkinPx,
    );
    expect(Math.hypot(target.x - position.x, target.y - position.y)).toBeLessThan(initialDistance);
  });

  it("records victory and damage breakdowns when the configured final Boss is defeated", () => {
    const engine = new BattleEngine({
      seed: 20261125,
      autoPlay: true,
      skillLoadout: ["s_demon", "s_life"],
    });
    const internals = engine as unknown as {
      playerX: number;
      playerY: number;
      elapsedSeconds: number;
      spawnBoss(position: { x: number; y: number }): void;
      applyDamageToEnemy(
        enemy: object,
        damage: number,
        source: string,
        critical: boolean,
        weaponId?: string,
      ): void;
      readonly activeEnemies: { readonly kind: string; readonly health: number }[];
    };
    internals.elapsedSeconds = game.finalBossSpawnSec;
    internals.spawnBoss({ x: internals.playerX + waves.simulation.bossEngagementDistancePx, y: internals.playerY });
    internals.elapsedSeconds += waves.simulation.stepSeconds;
    const boss = internals.activeEnemies.find(({ kind }) => kind === "boss")!;
    expect(boss.health).toBeCloseTo(waves.boss.health * (1 + waves.boss.arrivalAura.enemyHealthBonusPct / 100));
    internals.applyDamageToEnemy(
      boss,
      // Large enough to cover the arrival-aura and Boss damage reduction.
      boss.health * 10,
      "weapon",
      false,
      weaponsConfig.initialWeaponId,
    );
    const result = engine.result;
    expect(result?.outcome).toBe("victory");
    expect(result?.bossKillSeconds).toBeGreaterThan(0);
    expect(result?.survivalSeconds).toBeGreaterThanOrEqual(game.finalBossSpawnSec);
    expect(result?.damageBySource.weapon).toBeGreaterThan(0);
    expect(result?.weaponDamageSharePct.w_missile).toBeGreaterThan(0);
    expect(engine.getSnapshot().pendingModal?.type).toBe("settlement");
  });

  it("keeps the battle running beyond eight minutes while the player and final Boss remain alive", () => {
    const engine = new BattleEngine({ seed: 20261129 });
    const internals = engine as unknown as {
      advanceWeapons(deltaSeconds: number): void;
      damagePlayer(...args: unknown[]): void;
    };
    internals.advanceWeapons = () => {};
    internals.damagePlayer = () => {};

    const playerStats = (engine as unknown as {
      playerStats: { readonly maxHp: number; setCurrentHp(currentHp: number): void };
    }).playerStats;
    const stepSeconds = waves.simulation.stepSeconds;
    const stepCount = Math.ceil(game.automatedRunSafetyLimitSec / stepSeconds);
    for (let step = 0; step < stepCount && engine.currentOutcome === "running"; step += 1) {
      const modal = engine.getSnapshot().pendingModal;
      if (modal?.type === "skill_choice") {
        expect(engine.selectSkill(modal.availableSkillIds[0]!)).toBe(true);
      } else if (modal?.type === "upgrade_choice" || modal?.type === "treasure_choice") {
        chooseFirstCard(engine, modal);
      } else if (modal?.type === "pause") {
        engine.resume();
      }
      playerStats.setCurrentHp(playerStats.maxHp);
      engine.advance(stepSeconds);
    }

    expect(engine.elapsed).toBeGreaterThan(480);
    expect(engine.currentOutcome).toBe("running");
    expect(engine.getSnapshot().enemies.some(({ kind }) => kind === "boss")).toBe(true);
  });

  it("keeps choice snapshots read-only and resumes after a paused choice", () => {
    const engine = new BattleEngine({ seed: 13 });
    engine.grantExperience(113);
    const snapshot = engine.getSnapshot();
    const modal = snapshot.pendingModal;
    expect(modal?.type).toBe("upgrade_choice");
    expect(Object.isFrozen(modal)).toBe(true);
    if (modal?.type !== "upgrade_choice") {
      throw new Error("Expected an upgrade choice");
    }
    expect(Object.isFrozen(modal.cards)).toBe(true);
    expect(Object.isFrozen(modal.cards[0])).toBe(true);

    engine.pause();
    expect(engine.getSnapshot().pendingModal?.type).toBe("pause");
    engine.resume();
    expect(engine.getSnapshot().pendingModal?.type).toBe("upgrade_choice");
  });

  it("returns summoned plants to their pool after their configured lifetime", () => {
    const engine = new BattleEngine({ seed: 21 });
    engine.grantExperience(3000);
    let selectedSkills = 0;
    while (engine.getSnapshot().pendingModal) {
      const modal = engine.getSnapshot().pendingModal;
      if (modal?.type === "skill_choice") {
        const skillId = selectedSkills === 0 ? "s_demon" : "s_life";
        expect(engine.selectSkill(skillId)).toBe(true);
        selectedSkills += 1;
      } else {
        chooseFirstCard(engine, modal);
      }
    }

    expect(selectedSkills).toBe(2);
    expect(engine.activateSkill("s_life")).toBe(true);
    const spawnedPlants = engine.getSnapshot().plants.length;
    expect(spawnedPlants).toBeGreaterThan(0);
    expect(engine.getPoolStatistics().plants.active).toBe(spawnedPlants);

    engine.simulateFor(20);

    const pool = engine.getPoolStatistics().plants;
    expect(engine.getSnapshot().plants).toHaveLength(0);
    expect(pool.active).toBe(0);
    expect(pool.available).toBe(pool.created);
    expect(pool.created).toBe(spawnedPlants);
  });

  it("lets an unfinished task expire without blocking later battle time", () => {
    const engine = new BattleEngine({
      seed: 31,
      autoPlay: true,
      autoMovement: false,
      skillLoadout: ["s_holy", "s_life"],
    });
    const firstRefreshSec = tasksConfig.refreshTimesSec[0]!;
    simulateWhileWandering(engine, firstRefreshSec, true);
    const firstTask = engine.getSnapshot().task;
    expect(firstTask?.id).toBe("t_zone");
    expect(firstTask?.round).toBe(1);
    expect(firstTask?.position.x).toBeGreaterThanOrEqual(0);
    const distance = Math.hypot(
      firstTask!.position.x - engine.getSnapshot().player.position.x,
      firstTask!.position.y - engine.getSnapshot().player.position.y,
    );
    expect(distance).toBeGreaterThanOrEqual(
      tasksConfig.spawnDistanceFromPlayerPx.minimum - Number.EPSILON * 512,
    );
    expect(distance).toBeLessThanOrEqual(320);

    const zoneTimeout = tasksConfig.tasks.find(({ id }) => id === "t_zone")!.timeoutSec;
    simulateWhileWandering(engine, zoneTimeout + 0.9, true);
    expect(engine.getTaskStatistics().timedOutTaskIds).toEqual(["t_zone"]);
    simulateWhileWandering(engine, tasksConfig.refreshTimesSec[1]! - engine.elapsed, true);
    const snapshot = engine.getSnapshot();
    expect(snapshot.task?.id).toBe("t_crystal");
    expect(snapshot.task?.targetId).toBeDefined();
    expect(snapshot.task?.round).toBe(2);
    expect(snapshot.task?.currentHealth).toBe(1000);
    simulateWhileWandering(
      engine,
      tasksConfig.refreshTimesSec[2]! - engine.elapsed,
      true,
    );
    const sacrificeTask = engine.getSnapshot().task;
    expect(sacrificeTask?.id).toBe("t_sacrifice");
    expect(sacrificeTask?.round).toBe(3);
    expect(sacrificeTask?.requiredKills).toBe(30);

    expect(snapshot.elapsedSeconds).toBeGreaterThanOrEqual(firstRefreshSec + zoneTimeout);
  });
});

function simulateWhileWandering(
  engine: BattleEngine,
  durationSeconds: number,
  keepPlayerAlive = false,
): void {
  const playerStats = (engine as unknown as {
    playerStats: { readonly maxHp: number; setCurrentHp(currentHp: number): void };
  }).playerStats;
  const stepSeconds = waves.simulation.stepSeconds;
  const stepCount = Math.round(durationSeconds / stepSeconds);
  for (let step = 0; step < stepCount; step += 1) {
    if (keepPlayerAlive && engine.currentOutcome === "running") {
      playerStats.setCurrentHp(playerStats.maxHp);
    }
    const angle = step * stepSeconds * 0.7;
    engine.setMovementDirection(Math.cos(angle), Math.sin(angle));
    engine.advance(stepSeconds);
  }
}

function chooseFirstCard(engine: BattleEngine, modal: BattleModal | undefined): void {
  if (modal?.type !== "upgrade_choice" && modal?.type !== "treasure_choice") {
    throw new Error("Expected a card-choice modal");
  }
  const card = modal.cards[0];
  if (!card || !engine.chooseCard(card.cardId)) {
    throw new Error("Could not select the first offered card");
  }
}

function expectTaskAvoidsPillars(engine: BattleEngine): void {
  const task = engine.getSnapshot().task;
  expect(task).toBeDefined();
  for (const obstacle of engine.getSnapshot().arena.obstacles) {
    const distance = Math.hypot(
      task!.position.x - obstacle.x,
      task!.position.y - obstacle.y,
    );
    expect(distance).toBeGreaterThanOrEqual(task!.radiusPx + obstacle.radiusPx);
  }
}
