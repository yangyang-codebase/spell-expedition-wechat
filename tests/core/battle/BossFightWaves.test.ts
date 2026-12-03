import { describe, expect, it } from "vitest";
import { game, tasks, waves } from "../../../src/config";
import { BattleEngine } from "../../../src/core/battle";

const BOSS_PHASE = waves.phases.find(({ id }) => id === "boss_fight")!;
const CONFIG = BOSS_PHASE.bossWaves!;
const STEP = waves.simulation.stepSeconds;

interface Internals {
  readonly clock: { completedSteps: number };
  playerX: number;
  playerY: number;
  readonly activeSpawnRifts: { type: string; spawnCount: number; spawnPointId: string; enemyTypeIds: readonly string[] }[];
  readonly activeEnemies: { kind: string; bossPhase: number; health: number; maxHealth: number; incomingDamageMultiplier: number }[];
  readonly playerStats: { readonly maxHp: number; setCurrentHp(value: number): void };
  spawnBoss(position: { x: number; y: number }): void;
  applyDamageToEnemy(enemy: object, damage: number, source: string, critical: boolean, weaponId?: string): void;
}

/** Starts a clean engine just before the Boss phase, then steps with the player kept alive. */
function bossFight(seed: number): { engine: BattleEngine; internals: Internals; run(until: number, each?: () => void): void; waves: number[]; elites: number[] } {
  const engine = new BattleEngine({ seed });
  const internals = engine as unknown as Internals;
  // The player cannot die here: these tests are about spawn timing, not survival.
  (engine as unknown as { damagePlayer: () => void }).damagePlayer = () => undefined;
  internals.clock.completedSteps = Math.round((BOSS_PHASE.startSec - STEP * 2) / STEP);
  const wavesAt: number[] = [];
  const elitesAt: number[] = [];
  let known = new Set<object>();
  return {
    engine,
    internals,
    waves: wavesAt,
    elites: elitesAt,
    run(until, each) {
      while (engine.elapsed < until - STEP / 2 && engine.currentOutcome === "running") {
        const modal = engine.getSnapshot().pendingModal;
        if (modal?.type === "skill_choice") engine.selectSkill(modal.availableSkillIds[0] as never);
        else if (modal?.type === "upgrade_choice" || modal?.type === "treasure_choice") engine.chooseCard(modal.cards[0]!.cardId);
        internals.playerStats.setCurrentHp(internals.playerStats.maxHp);
        engine.advance(STEP);
        each?.();
        const added = internals.activeSpawnRifts.filter((rift) => !known.has(rift));
        const time = Math.round(engine.elapsed * 10) / 10;
        if (time >= BOSS_PHASE.startSec && added.some(({ type }) => type === "normal")) {
          wavesAt.push(time);
        }
        if (time >= BOSS_PHASE.startSec && added.some(({ type }) => type === "elite")) {
          elitesAt.push(time);
        }
        known = new Set<object>(internals.activeSpawnRifts);
      }
    },
  };
}

describe("Boss-fight reinforcement waves", () => {
  it("opens nests on the phase-one timer and adds an elite every minute", () => {
    const fight = bossFight(5101);
    const keepBossInPhaseOne = (): void => {
      for (const enemy of fight.internals.activeEnemies) if (enemy.kind === "boss") enemy.health = enemy.maxHealth;
    };
    const start = BOSS_PHASE.startSec;
    expect(start).toBe(game.finalBossSpawnSec);
    fight.run(start + CONFIG.firstDelaySec - STEP, keepBossInPhaseOne);
    expect(fight.waves).toEqual([]);
    fight.run(start + CONFIG.eliteFirstDelaySec + CONFIG.intervalSec + 1, keepBossInPhaseOne);
    expect(fight.waves).toEqual([
      start + CONFIG.firstDelaySec,
      start + CONFIG.firstDelaySec + CONFIG.intervalSec,
      start + CONFIG.firstDelaySec + CONFIG.intervalSec * 2,
      start + CONFIG.firstDelaySec + CONFIG.intervalSec * 3,
    ]);
    expect(fight.elites).toEqual([start + CONFIG.eliteFirstDelaySec, start + CONFIG.eliteFirstDelaySec + CONFIG.eliteIntervalSec]
      .filter((time) => time <= start + CONFIG.eliteFirstDelaySec + CONFIG.intervalSec + 1));
  });

  it("starts the Boss phase at the configured time and delays its first pack until after the delay", () => {
    const fight = bossFight(5105);
    expect(BOSS_PHASE.startSec).toBe(675);
    fight.run(BOSS_PHASE.startSec - STEP);
    expect(fight.engine.elapsed).toBeCloseTo(BOSS_PHASE.startSec - STEP);
    expect(fight.internals.activeEnemies.some(({ kind }) => kind === "boss")).toBe(false);
    expect(fight.waves).toEqual([]);

    fight.run(BOSS_PHASE.startSec);
    expect(fight.internals.activeSpawnRifts.filter(({ type }) => type === "boss")).toHaveLength(1);
    expect(fight.waves).toEqual([]);

    fight.run(BOSS_PHASE.startSec + CONFIG.firstDelaySec);
    expect(fight.waves).toEqual([BOSS_PHASE.startSec + CONFIG.firstDelaySec]);
  });

  it("spawns one pack of six to nine late-game enemies per nest from different nests", () => {
    const fight = bossFight(5102);
    let firstWave: Internals["activeSpawnRifts"] | undefined;
    fight.run(BOSS_PHASE.startSec + CONFIG.firstDelaySec + 0.5, () => {
      if (!firstWave && fight.engine.elapsed >= BOSS_PHASE.startSec + CONFIG.firstDelaySec) {
        firstWave = fight.internals.activeSpawnRifts.filter(({ type }) => type === "normal").map((rift) => ({ ...rift }));
      }
    });
    expect(firstWave).toHaveLength(CONFIG.riftCount);
    expect(new Set(firstWave!.map(({ spawnPointId }) => spawnPointId)).size).toBe(CONFIG.riftCount);
    for (const rift of firstWave!) {
      expect(rift.spawnCount).toBeGreaterThanOrEqual(CONFIG.packSize.minimum);
      expect(rift.spawnCount).toBeLessThanOrEqual(CONFIG.packSize.maximum);
      expect([...rift.enemyTypeIds].sort()).toEqual([...CONFIG.enemyTypeIds].sort());
    }
  });

  it("shortens the wave interval once the Boss reaches phase two", () => {
    const fight = bossFight(5103);
    const start = BOSS_PHASE.startSec;
    let pushed = false;
    fight.run(start + CONFIG.firstDelaySec + CONFIG.intervalSec + CONFIG.phaseTwoIntervalSec * 2 + 1, () => {
      const boss = fight.internals.activeEnemies.find(({ kind }) => kind === "boss");
      if (!pushed && boss && fight.engine.elapsed >= start + CONFIG.firstDelaySec) {
        pushed = true;
        fight.internals.applyDamageToEnemy(boss, (boss.health - boss.maxHealth * 0.4) / boss.incomingDamageMultiplier, "weapon", false, "w_missile");
      }
    });
    expect(pushed).toBe(true);
    const gaps = fight.waves.slice(1).map((time, index) => Math.round((time - fight.waves[index]!) * 10) / 10);
    // The wave already scheduled before the transition keeps its phase-one gap; later ones use phase two.
    expect(gaps).toEqual([CONFIG.intervalSec, CONFIG.phaseTwoIntervalSec, CONFIG.phaseTwoIntervalSec]);
  });

  it("never exceeds the live-enemy cap while waves keep arriving", () => {
    const fight = bossFight(5104);
    let peak = 0;
    fight.run(BOSS_PHASE.startSec + 180, () => {
      peak = Math.max(peak, fight.internals.activeEnemies.length);
    });
    expect(peak).toBeGreaterThan(CONFIG.riftCount * CONFIG.packSize.minimum);
    expect(peak).toBeLessThanOrEqual(waves.simulation.maxAliveEnemies);
  });

  it("uses five scheduled task rounds and keeps the V1.1 task time limits", () => {
    expect(tasks.rounds).toBe(5);
    expect(tasks.refreshTimesSec).toEqual([120, 240, 360, 480, 600]);
    expect(tasks.tasks.map(({ id, timeoutSec }) => [id, timeoutSec])).toEqual([
      ["t_zone", 75],
      ["t_crystal", 60],
      ["t_sacrifice", 65],
    ]);
    expect(tasks.tasks.find(({ id }) => id === "t_zone")?.requiredStandingSec).toBe(12);
    expect(Math.min(...tasks.tasks.map(({ timeoutSec }) => timeoutSec))).toBeGreaterThanOrEqual(60);
    const gaps = tasks.refreshTimesSec.slice(1).map((time, index) => time - tasks.refreshTimesSec[index]!);
    expect(Math.max(...tasks.tasks.map(({ timeoutSec }) => timeoutSec))).toBeLessThanOrEqual(Math.min(...gaps));
  });
});
