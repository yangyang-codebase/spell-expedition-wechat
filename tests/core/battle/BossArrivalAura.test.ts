import { describe, expect, it } from "vitest";
import { game, waves } from "../../../src/config";
import { BattleEngine } from "../../../src/core/battle";

const AURA = waves.boss.arrivalAura;
const HEALTH_SCALE = 1 + AURA.enemyHealthBonusPct / 100;
const ENEMY_MULTIPLIER = 1 - AURA.enemyDamageReductionPct / 100;
const BOSS_MULTIPLIER = 1 - (AURA.enemyDamageReductionPct + waves.boss.damageReductionPct) / 100;

interface Enemy {
  id: string;
  kind: string;
  health: number;
  maxHealth: number;
  incomingDamageMultiplier: number;
}

interface Internals {
  playerX: number;
  playerY: number;
  elapsedSeconds: number;
  readonly activeEnemies: Enemy[];
  spawnBoss(position: { x: number; y: number }): void;
  spawnEnemyFromType(typeId: string, position: { x: number; y: number }): void;
  applyDamageToEnemy(enemy: object, damage: number, source: string, critical: boolean, weaponId?: string): void;
}

function setup(): { engine: BattleEngine; internals: Internals } {
  const engine = new BattleEngine({ seed: 6100 });
  const internals = engine as unknown as Internals;
  internals.elapsedSeconds = game.finalBossSpawnSec;
  return { engine, internals };
}

describe("Boss arrival aura", () => {
  it("leaves enemies untouched before the Boss appears", () => {
    const { internals } = setup();
    internals.spawnEnemyFromType("stalker", { x: internals.playerX + 200, y: internals.playerY });
    const stalker = internals.activeEnemies[0]!;
    expect(stalker.incomingDamageMultiplier).toBe(1);
    const before = stalker.health;
    internals.applyDamageToEnemy(stalker, 10, "weapon", false, "w_missile");
    expect(before - stalker.health).toBe(10);
  });

  it("gives every enemy already on the field +10% health and 15% damage reduction when the Boss appears", () => {
    const { internals } = setup();
    internals.spawnEnemyFromType("stalker", { x: internals.playerX + 200, y: internals.playerY });
    internals.spawnEnemyFromType("charger", { x: internals.playerX - 200, y: internals.playerY });
    const before = internals.activeEnemies.map(({ health, maxHealth }) => ({ health, maxHealth }));
    internals.spawnBoss({ x: internals.playerX, y: internals.playerY + 300 });
    internals.activeEnemies.filter(({ kind }) => kind !== "boss").forEach((enemy, index) => {
      expect(enemy.maxHealth).toBeCloseTo(before[index]!.maxHealth * HEALTH_SCALE);
      expect(enemy.health).toBeCloseTo(before[index]!.health * HEALTH_SCALE);
      expect(enemy.incomingDamageMultiplier).toBeCloseTo(ENEMY_MULTIPLIER);
    });
  });

  it("applies the aura to enemies spawned during the Boss fight", () => {
    const { internals } = setup();
    internals.spawnBoss({ x: internals.playerX, y: internals.playerY + 300 });
    internals.spawnEnemyFromType("stalker", { x: internals.playerX + 200, y: internals.playerY });
    const stalker = internals.activeEnemies.find(({ kind }) => kind === "normal")!;
    expect(stalker.incomingDamageMultiplier).toBeCloseTo(ENEMY_MULTIPLIER);
    const before = stalker.health;
    internals.applyDamageToEnemy(stalker, 100, "weapon", false, "w_missile");
    expect(before - stalker.health).toBeCloseTo(100 * ENEMY_MULTIPLIER);
  });

  it("sets the Boss entry health to 990,000 after the aura and stacks 30% damage reduction", () => {
    const { engine, internals } = setup();
    internals.spawnBoss({ x: internals.playerX, y: internals.playerY + 300 });
    const boss = internals.activeEnemies.find(({ kind }) => kind === "boss")!;
    expect(waves.boss.health).toBe(900000);
    expect(boss.maxHealth).toBeCloseTo(waves.boss.health * HEALTH_SCALE);
    expect(boss.maxHealth).toBeCloseTo(990000);
    expect(boss.incomingDamageMultiplier).toBeCloseTo(BOSS_MULTIPLIER);
    internals.applyDamageToEnemy(boss, 1000, "weapon", false, "w_missile");
    expect(boss.maxHealth - boss.health).toBeCloseTo(1000 * BOSS_MULTIPLIER);
    const snapshotBoss = engine.getSnapshot().enemies.find(({ kind }) => kind === "boss")!;
    expect(snapshotBoss.damageReductionPct).toBe(AURA.enemyDamageReductionPct + waves.boss.damageReductionPct);
  });

  it("does not stack the aura twice if a second Boss spawn is attempted", () => {
    const { internals } = setup();
    internals.spawnEnemyFromType("stalker", { x: internals.playerX + 200, y: internals.playerY });
    internals.spawnBoss({ x: internals.playerX, y: internals.playerY + 300 });
    const stalker = internals.activeEnemies.find(({ kind }) => kind === "normal")!;
    const health = stalker.maxHealth;
    (internals as unknown as { activateBossArrivalAura(): void }).activateBossArrivalAura();
    expect(stalker.maxHealth).toBe(health);
    expect(stalker.incomingDamageMultiplier).toBeCloseTo(ENEMY_MULTIPLIER);
  });
});
