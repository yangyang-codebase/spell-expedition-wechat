import { describe, expect, it } from "vitest";
import { game, waves } from "../../../src/config";
import { BattleEngine } from "../../../src/core/battle";

const PHASE = waves.boss.phaseTwo;
const STEP = waves.simulation.stepSeconds;

interface BossEntity {
  id: string;
  kind: string;
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  incomingDamageMultiplier: number;
  moveSpeed: number;
  redAreaInterval: number;
  warningRemaining: number;
  bossPhase: number;
  phaseTransitionRemaining: number;
  chargeState: string;
  chargeCooldown: number;
  barrageCooldown: number;
}

interface Internals {
  playerX: number;
  playerY: number;
  elapsedSeconds: number;
  readonly activeEnemies: BossEntity[];
  readonly activeAttacks: { kind: string; enemyAttackKind: string; sourceId: string; vx: number; vy: number }[];
  readonly playerStats: { readonly currentHp: number; readonly maxHp: number; setCurrentHp(value: number): void };
  spawnBoss(position: { x: number; y: number }): void;
  applyDamageToEnemy(enemy: object, damage: number, source: string, critical: boolean, weaponId?: string): void;
  updateBossPhaseTwo(boss: object, deltaSeconds: number): boolean;
}

function setup(seed = 4100, offsetX = 300): { engine: BattleEngine; internals: Internals; boss: BossEntity } {
  const engine = new BattleEngine({ seed });
  const internals = engine as unknown as Internals;
  internals.elapsedSeconds = game.finalBossSpawnSec;
  internals.spawnBoss({ x: internals.playerX + offsetX, y: internals.playerY });
  const boss = internals.activeEnemies.find(({ kind }) => kind === "boss")!;
  return { engine, internals, boss };
}

/** Raw damage that lands exactly the given amount after the Boss's damage reduction. */
function raw(boss: BossEntity, effective: number): number {
  // A hair extra so floating-point rounding cannot leave the Boss just above the target.
  return effective / boss.incomingDamageMultiplier * (1 + 1e-9);
}

function damageToThreshold(internals: Internals, boss: BossEntity): void {
  const threshold = boss.maxHealth * PHASE.triggerHealthPct / 100;
  internals.applyDamageToEnemy(boss, raw(boss, boss.health - threshold), "weapon", false, "w_missile");
}

describe("final Boss phase two", () => {
  it("enters the transition once when health first reaches the configured threshold", () => {
    const { engine, internals, boss } = setup();
    const baseSpeed = boss.moveSpeed;
    const baseInterval = boss.redAreaInterval;
    internals.applyDamageToEnemy(boss, raw(boss, boss.maxHealth * 0.3), "weapon", false, "w_missile");
    expect(boss.bossPhase).toBe(1);
    damageToThreshold(internals, boss);
    expect(boss.bossPhase).toBe(2);
    expect(boss.phaseTransitionRemaining).toBe(PHASE.transitionSec);
    expect(boss.moveSpeed).toBeCloseTo(baseSpeed * PHASE.moveSpeedMultiplier);
    expect(boss.redAreaInterval).toBeCloseTo(baseInterval * PHASE.redAreaIntervalMultiplier);
    expect(boss.warningRemaining).toBe(0);
    const snapshotBoss = engine.getSnapshot().enemies.find(({ kind }) => kind === "boss")!;
    expect(snapshotBoss.boss).toMatchObject({ phase: 2, transitionSecondsRemaining: PHASE.transitionSec });
  });

  it("is invulnerable, still, and harmless during the transition", () => {
    const { internals, boss } = setup(4101, 0);
    damageToThreshold(internals, boss);
    const health = boss.health;
    internals.applyDamageToEnemy(boss, 5000, "weapon", false, "w_missile");
    expect(boss.health).toBe(health);
    const hpBefore = internals.playerStats.currentHp;
    const position = { x: boss.x, y: boss.y };
    for (let elapsed = 0; elapsed < PHASE.transitionSec - STEP; elapsed += STEP) {
      expect(internals.updateBossPhaseTwo(boss, STEP)).toBe(true);
    }
    expect({ x: boss.x, y: boss.y }).toEqual(position);
    expect(internals.playerStats.currentHp).toBe(hpBefore);
  });

  it("wins immediately when a single hit takes the Boss from full health to zero", () => {
    const { engine, internals, boss } = setup(4102);
    internals.applyDamageToEnemy(boss, raw(boss, boss.maxHealth), "weapon", false, "w_missile");
    expect(engine.result?.outcome).toBe("victory");
    expect(engine.result?.bossPhaseReached).toBe(1);
  });

  it("fires the configured ring barrage with alternating rotation after the transition", () => {
    const { internals, boss } = setup(4103, 400);
    damageToThreshold(internals, boss);
    internals.updateBossPhaseTwo(boss, PHASE.transitionSec);
    boss.chargeCooldown = Number.POSITIVE_INFINITY;
    let elapsed = 0;
    while (elapsed < PHASE.ringBarrage.firstDelaySec + STEP / 2) {
      internals.updateBossPhaseTwo(boss, STEP);
      elapsed += STEP;
    }
    const firstVolley = internals.activeAttacks.filter(({ enemyAttackKind }) => enemyAttackKind === "boss_barrage");
    expect(firstVolley).toHaveLength(PHASE.ringBarrage.projectileCount);
    expect(firstVolley.every(({ sourceId, kind }) => sourceId === boss.id && kind === "enemy_projectile")).toBe(true);
    const firstAngle = Math.atan2(firstVolley[0]!.vy, firstVolley[0]!.vx);
    for (let time = 0; time < PHASE.ringBarrage.intervalSec; time += STEP) internals.updateBossPhaseTwo(boss, STEP);
    const all = internals.activeAttacks.filter(({ enemyAttackKind }) => enemyAttackKind === "boss_barrage");
    const second = all.slice(PHASE.ringBarrage.projectileCount);
    expect(second.length).toBeGreaterThan(0);
    const secondAngle = Math.atan2(second[0]!.vy, second[0]!.vx);
    const step = Math.PI * 2 / PHASE.ringBarrage.projectileCount;
    expect(secondAngle - firstAngle).toBeCloseTo(step * PHASE.ringBarrage.volleyRotationRatio);
  });

  it("damages the player with barrage projectiles under the boss_barrage source", () => {
    const { engine, internals, boss } = setup(4104, 120);
    damageToThreshold(internals, boss);
    internals.updateBossPhaseTwo(boss, PHASE.transitionSec);
    boss.chargeCooldown = Number.POSITIVE_INFINITY;
    boss.barrageCooldown = 0;
    boss.moveSpeed = 0;
    const hpBefore = internals.playerStats.currentHp;
    for (let time = 0; time < 1; time += STEP) engine.advance(STEP);
    expect(internals.playerStats.currentHp).toBeLessThan(hpBefore);
    internals.playerStats.setCurrentHp(0);
    engine.advance(STEP);
    expect(engine.result?.damageTakenBySource.boss_barrage).toBeGreaterThan(0);
    expect(engine.result?.bossPhaseReached).toBe(2);
  });

  it("telegraphs a locked charge lane, then dashes and hits at most once", () => {
    const { engine, internals, boss } = setup(4105, 300);
    damageToThreshold(internals, boss);
    internals.updateBossPhaseTwo(boss, PHASE.transitionSec);
    boss.barrageCooldown = Number.POSITIVE_INFINITY;
    boss.chargeCooldown = 0;
    internals.updateBossPhaseTwo(boss, STEP);
    const windup = engine.getSnapshot().enemies.find(({ kind }) => kind === "boss")!.boss!.charge!;
    expect(windup.state).toBe("windup");
    expect(windup.secondsRemaining).toBeCloseTo(PHASE.charge.windupSec);
    expect(windup.to.x).toBeLessThan(windup.from.x);
    const start = { x: boss.x, y: boss.y };
    for (let time = 0; time < PHASE.charge.windupSec - STEP / 2; time += STEP) internals.updateBossPhaseTwo(boss, STEP);
    expect({ x: boss.x, y: boss.y }).toEqual(start);
    internals.playerX = (start.x + windup.to.x) / 2;
    const hpBefore = internals.playerStats.currentHp;
    for (let time = 0; time < 2 && boss.chargeState !== "idle"; time += STEP) internals.updateBossPhaseTwo(boss, STEP);
    expect(boss.chargeState).toBe("idle");
    expect(hpBefore - internals.playerStats.currentHp).toBeCloseTo(
      Math.min(hpBefore, PHASE.charge.damage),
    );
    expect(boss.chargeCooldown).toBe(PHASE.charge.intervalSec);
  });

  it("keeps the charge endpoint inside the arena", () => {
    const { internals, boss } = setup(4106, 0);
    internals.playerX = 60;
    boss.x = 200;
    damageToThreshold(internals, boss);
    internals.updateBossPhaseTwo(boss, PHASE.transitionSec);
    boss.barrageCooldown = Number.POSITIVE_INFINITY;
    boss.chargeCooldown = 0;
    internals.updateBossPhaseTwo(boss, STEP);
    for (let time = 0; time < 3 && boss.chargeState !== "idle"; time += STEP) internals.updateBossPhaseTwo(boss, STEP);
    expect(boss.x).toBeGreaterThanOrEqual(0);
    expect(boss.x).toBeLessThanOrEqual(waves.simulation.arenaWidthPx);
  });
});
