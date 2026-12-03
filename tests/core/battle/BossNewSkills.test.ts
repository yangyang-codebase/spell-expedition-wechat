import { describe, expect, it } from "vitest";
import { game, waves } from "../../../src/config";
import { BattleEngine } from "../../../src/core/battle";

const SKILLS = waves.boss.skills;
const STEP = waves.simulation.stepSeconds;

interface Hazard {
  id: string;
  sourceId: string;
  kind: "fissure" | "meteor" | "lava_pool" | "collapse";
  phase: "warning" | "impact";
  x: number;
  y: number;
  radius: number;
  rotationDeg: number;
  remaining: number;
  duration: number;
}

interface Boss {
  id: string;
  kind: string;
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  moveSpeed: number;
  incomingDamageMultiplier: number;
  bossPhase: 1 | 2;
  phaseTransitionRemaining: number;
  warningRemaining: number;
  redAreaCooldown: number;
  bossGlobalCooldown: number;
  fissureCooldown: number;
  fissureFollowupRemaining: number;
  meteorCooldown: number;
  meteorShotsRemaining: number;
  meteorLaunchCooldown: number;
  collapseCooldown: number;
  barrageCooldown: number;
  chargeCooldown: number;
  chargeState: string;
}

interface Internals {
  playerX: number;
  playerY: number;
  elapsedSeconds: number;
  readonly clock: { completedSteps: number };
  readonly activeEnemies: Boss[];
  readonly activeBossHazards: Hazard[];
  readonly activeAttacks: { sourceId: string; enemyAttackKind: string }[];
  readonly playerStats: {
    readonly currentHp: number;
    readonly stats: { readonly incomingDamageMultiplier: number };
    setCurrentHp(value: number): void;
    applyDamage(value: number): number;
  };
  readonly damageTakenBySource: Record<string, number>;
  bossRedAreaAttackCount: number;
  readonly bossHazardPool: { acquire(): Hazard; release(hazard: Hazard): boolean };
  spawnBoss(position: { x: number; y: number }): void;
  updateBossWarning(boss: Boss, deltaSeconds: number): void;
  updateBossHazards(deltaSeconds: number): void;
  updateBossPhaseTwo(boss: Boss, deltaSeconds: number): boolean;
  enterBossPhaseTwo(boss: Boss): void;
  createBossHazard(boss: Boss, kind: Hazard["kind"], phase: Hazard["phase"], x: number, y: number, radius: number, rotationDeg: number, duration: number): void;
  damagePlayer(...args: unknown[]): void;
  chooseCard(cardId: string): boolean;
  selectSkill(skillId: string): boolean;
  numericFaultCount: number;
}

function setup(seed = 7101): { engine: BattleEngine; state: Internals; boss: Boss } {
  const engine = new BattleEngine({ seed, numericGuard: "throw" });
  const state = engine as unknown as Internals;
  state.elapsedSeconds = game.finalBossSpawnSec;
  state.spawnBoss({ x: state.playerX + 300, y: state.playerY });
  const boss = state.activeEnemies.find(({ kind }) => kind === "boss")!;
  boss.x = state.playerX + 300;
  boss.y = state.playerY;
  boss.redAreaCooldown = Number.POSITIVE_INFINITY;
  boss.moveSpeed = 0;
  return { engine, state, boss };
}

function expectNoInsertedBossAttack(state: Internals, boss: Boss): void {
  expect(state.activeAttacks.some(({ sourceId, enemyAttackKind }) =>
    sourceId === boss.id && enemyAttackKind === "boss_barrage",
  )).toBe(false);
  expect(boss.chargeState).toBe("idle");
}

describe("final Boss new skills", () => {
  it("uses the phase-specific shared lock to prevent a second skill start", () => {
    for (const phase of [1, 2] as const) {
      const { state, boss } = setup(7101 + phase);
      boss.bossPhase = phase;
      boss.fissureCooldown = 0;
      boss.meteorCooldown = 0;
      state.updateBossWarning(boss, 0);
      expect(boss.bossGlobalCooldown).toBe(SKILLS.globalCooldownSec[phase === 1 ? "phaseOne" : "phaseTwo"]);
      expect(state.activeBossHazards.filter(({ phase: stage }) => stage === "warning")).toHaveLength(1);
      state.updateBossWarning(boss, STEP);
      expect(state.activeBossHazards.filter(({ phase: stage }) => stage === "warning")).toHaveLength(1);
    }
  });

  it("locks a four-way fissure at cast time and creates the rotated phase-two X follow-up", () => {
    const first = setup(7110);
    first.state.playerX = first.boss.x + 100;
    first.boss.fissureCooldown = 0;
    first.state.updateBossWarning(first.boss, 0);
    const cross = first.state.activeBossHazards[0]!;
    expect(cross.kind).toBe("fissure");
    expect(cross.rotationDeg).toBe(0);
    first.state.updateBossHazards(SKILLS.fissure.warningSec);
    expect(first.state.damageTakenBySource.boss_fissure).toBeGreaterThan(0);

    const second = setup(7111);
    second.boss.bossPhase = 2;
    second.state.playerX = second.boss.x + 100;
    second.state.playerY = second.boss.y + 100;
    second.boss.fissureCooldown = 0;
    second.state.updateBossWarning(second.boss, 0);
    second.state.updateBossHazards(SKILLS.fissure.warningSec);
    second.boss.bossGlobalCooldown = 0;
    second.state.updateBossWarning(second.boss, SKILLS.fissure.followupDelaySec);
    const xStrike = second.state.activeBossHazards.find(({ phase }) => phase === "warning")!;
    expect(xStrike.rotationDeg).toBe(SKILLS.fissure.followupRotationDeg);
    second.state.updateBossHazards(SKILLS.fissure.followupWarningSec);
    expect(second.state.damageTakenBySource.boss_fissure).toBeGreaterThan(0);
  });

  it("keeps the phase-two fissure follow-up gap free of barrage and charge", () => {
    const { state, boss } = setup(7112);
    boss.bossPhase = 2;
    boss.phaseTransitionRemaining = 0;
    boss.fissureCooldown = 0;
    boss.meteorCooldown = Number.POSITIVE_INFINITY;
    boss.collapseCooldown = Number.POSITIVE_INFINITY;
    boss.barrageCooldown = 0;
    boss.chargeCooldown = 0;
    state.updateBossWarning(boss, 0);

    const firstWarningStepLimit = Math.ceil(SKILLS.fissure.warningSec / STEP) + 2;
    let firstWarningSteps = 0;
    while (boss.fissureFollowupRemaining < 0 && firstWarningSteps < firstWarningStepLimit) {
      state.updateBossHazards(STEP);
      state.updateBossPhaseTwo(boss, STEP);
      expectNoInsertedBossAttack(state, boss);
      firstWarningSteps += 1;
    }
    expect(boss.fissureFollowupRemaining).toBeGreaterThanOrEqual(0);

    const followupStepLimit = Math.ceil(SKILLS.fissure.followupDelaySec / STEP) + 2;
    let followupSteps = 0;
    while (!state.activeBossHazards.some(({ kind, phase, rotationDeg }) =>
      kind === "fissure" && phase === "warning" && rotationDeg === SKILLS.fissure.followupRotationDeg,
    ) && followupSteps < followupStepLimit) {
      state.updateBossHazards(STEP);
      state.updateBossPhaseTwo(boss, STEP);
      expectNoInsertedBossAttack(state, boss);
      followupSteps += 1;
    }
    expect(state.activeBossHazards.some(({ kind, phase, rotationDeg }) =>
      kind === "fissure" && phase === "warning" && rotationDeg === SKILLS.fissure.followupRotationDeg,
    )).toBe(true);

    const xWarningSteps = Math.ceil(SKILLS.fissure.followupWarningSec / STEP);
    for (let step = 0; step < xWarningSteps; step += 1) {
      state.updateBossHazards(STEP);
      state.updateBossPhaseTwo(boss, STEP);
      expectNoInsertedBossAttack(state, boss);
    }
    expect(state.damageTakenBySource.boss_fissure).toBeGreaterThan(0);
  });

  it("does not start the X follow-up until the Boss charge is idle", () => {
    const { state, boss } = setup(7113);
    boss.bossPhase = 2;
    boss.fissureFollowupRemaining = 0;
    boss.bossGlobalCooldown = 0;
    boss.chargeState = "dashing";

    state.updateBossWarning(boss, 0);
    expect(state.activeBossHazards.some(({ kind, rotationDeg }) =>
      kind === "fissure" && rotationDeg === SKILLS.fissure.followupRotationDeg,
    )).toBe(false);

    boss.chargeState = "idle";
    state.updateBossWarning(boss, 0);
    expect(state.activeBossHazards.some(({ kind, rotationDeg }) =>
      kind === "fissure" && rotationDeg === SKILLS.fissure.followupRotationDeg,
    )).toBe(true);
  });

  it("launches three meteors at separate locked player positions and ticks overlapping pools once per player cooldown", () => {
    const { state, boss } = setup(7120);
    boss.fissureCooldown = Number.POSITIVE_INFINITY;
    boss.meteorCooldown = 0;
    state.updateBossWarning(boss, 0);
    const firstPosition = { x: state.activeBossHazards[0]!.x, y: state.activeBossHazards[0]!.y };
    state.playerX += 50;
    state.updateBossWarning(boss, SKILLS.meteor.launchIntervalSec);
    state.playerY += 50;
    state.updateBossWarning(boss, SKILLS.meteor.launchIntervalSec);
    expect(state.activeBossHazards.filter(({ kind }) => kind === "meteor")).toHaveLength(SKILLS.meteor.count);
    expect(state.activeBossHazards[0]).toMatchObject({ x: firstPosition.x, y: firstPosition.y });
    expect(new Set(state.activeBossHazards.map(({ x, y }) => `${x},${y}`)).size).toBe(SKILLS.meteor.count);

    state.activeBossHazards.splice(0, state.activeBossHazards.length);
    state.createBossHazard(boss, "lava_pool", "impact", state.playerX, state.playerY, SKILLS.meteor.radiusPx, 0, SKILLS.meteor.poolDurationSec);
    state.createBossHazard(boss, "lava_pool", "impact", state.playerX, state.playerY, SKILLS.meteor.radiusPx, 0, SKILLS.meteor.poolDurationSec);
    const before = state.playerStats.currentHp;
    state.updateBossHazards(0);
    const firstTick = before - state.playerStats.currentHp;
    state.updateBossHazards(SKILLS.meteor.poolTickSec - STEP);
    expect(before - state.playerStats.currentHp).toBeCloseTo(firstTick);
    state.updateBossHazards(STEP);
    expect(before - state.playerStats.currentHp).toBeCloseTo(firstTick * 2);
    expect(state.damageTakenBySource.boss_lava_pool).toBeCloseTo(firstTick * 2);
  });

  it("keeps barrage and charge out of the phase-two meteor salvo", () => {
    const { engine, state, boss } = setup(7121);
    boss.bossPhase = 2;
    boss.phaseTransitionRemaining = 0;
    boss.fissureCooldown = Number.POSITIVE_INFINITY;
    boss.meteorCooldown = 0;
    boss.collapseCooldown = Number.POSITIVE_INFINITY;
    boss.barrageCooldown = 0;
    boss.chargeCooldown = 0;

    state.updateBossPhaseTwo(boss, 0);
    expect(boss.meteorShotsRemaining).toBe(SKILLS.meteor.count - 1);
    expectNoInsertedBossAttack(state, boss);

    const salvoSeconds = SKILLS.meteor.launchIntervalSec * (SKILLS.meteor.count - 1) +
      SKILLS.meteor.warningSec;
    const salvoSteps = Math.ceil(salvoSeconds / STEP);
    for (let step = 0; step < salvoSteps; step += 1) {
      state.updateBossHazards(STEP);
      state.updateBossPhaseTwo(boss, STEP);
      expectNoInsertedBossAttack(state, boss);
    }
    expect(boss.meteorShotsRemaining).toBe(0);
    expect(state.activeBossHazards).toHaveLength(SKILLS.meteor.count);
  });

  it("pulls during collapse and damages only players inside the configured inner ring", () => {
    const { state, boss } = setup(7130);
    boss.bossPhase = 2;
    const center = { x: state.playerX + 80, y: state.playerY };
    const startX = state.playerX;
    state.createBossHazard(boss, "collapse", "warning", center.x, center.y, SKILLS.collapse.radiusPx, 0, SKILLS.collapse.warningSec);
    state.updateBossHazards(STEP);
    expect(state.playerX).toBeGreaterThan(startX);

    state.playerX = center.x + SKILLS.collapse.safeRadiusPx + 20;
    state.playerY = center.y;
    state.updateBossHazards(SKILLS.collapse.warningSec);
    expect(state.damageTakenBySource.boss_collapse).toBe(0);

    state.createBossHazard(boss, "collapse", "warning", center.x, center.y, SKILLS.collapse.radiusPx, 0, SKILLS.collapse.warningSec);
    state.playerX = center.x;
    state.playerY = center.y;
    state.updateBossHazards(SKILLS.collapse.warningSec);
    expect(state.damageTakenBySource.boss_collapse).toBeGreaterThan(0);
  });

  it("clears unresolved warnings on phase transition and leaves landed pools to expire", () => {
    const { engine, state, boss } = setup(7140);
    state.createBossHazard(boss, "meteor", "warning", state.playerX, state.playerY, SKILLS.meteor.radiusPx, 0, SKILLS.meteor.warningSec);
    state.createBossHazard(boss, "lava_pool", "impact", state.playerX, state.playerY, SKILLS.meteor.radiusPx, 0, SKILLS.meteor.poolDurationSec);
    state.enterBossPhaseTwo(boss);
    expect(state.activeBossHazards.some(({ phase }) => phase === "warning")).toBe(false);
    expect(state.activeBossHazards.some(({ kind }) => kind === "lava_pool")).toBe(true);
    expect(engine.getPoolStatistics().bossHazards.active).toBe(1);

    state.updateBossPhaseTwo(boss, waves.boss.phaseTwo.transitionSec);
    state.updateBossHazards(waves.boss.phaseTwo.transitionSec);
    const pool = state.activeBossHazards.find(({ kind }) => kind === "lava_pool")!;
    expect(pool.remaining).toBeCloseTo(SKILLS.meteor.poolDurationSec - waves.boss.phaseTwo.transitionSec);

    state.updateBossHazards(pool.remaining - STEP);
    expect(state.activeBossHazards.some(({ kind }) => kind === "lava_pool")).toBe(true);
    const poolStatsBeforeExpiry = engine.getPoolStatistics().bossHazards;
    const damageBeforeExpiry = state.damageTakenBySource.boss_lava_pool;
    const finalPoolStep = state.activeBossHazards.find(({ kind }) => kind === "lava_pool")!.remaining;
    state.updateBossHazards(finalPoolStep);
    expect(state.activeBossHazards.some(({ kind }) => kind === "lava_pool")).toBe(false);
    const poolStatsAfterExpiry = engine.getPoolStatistics().bossHazards;
    expect(poolStatsAfterExpiry.active).toBe(poolStatsBeforeExpiry.active - 1);
    expect(poolStatsAfterExpiry.available).toBe(poolStatsBeforeExpiry.available + 1);

    const damageAfterExpiry = state.damageTakenBySource.boss_lava_pool;
    state.updateBossHazards(SKILLS.meteor.poolTickSec);
    expect(state.damageTakenBySource.boss_lava_pool).toBe(damageAfterExpiry);
    expect(damageAfterExpiry).toBeGreaterThanOrEqual(damageBeforeExpiry);
    expect(engine.getPoolStatistics().bossHazards.active).toBe(0);
    expect(boss.fissureCooldown).toBe(SKILLS.fissure.intervalSec);
  });

  it("keeps a 60-second phase-two fight numerically finite across all six Boss attacks", () => {
    const { engine, state, boss } = setup(7150);
    boss.bossPhase = 2;
    boss.phaseTransitionRemaining = 0;
    boss.barrageCooldown = 0;
    boss.chargeCooldown = 0;
    boss.fissureCooldown = 0;
    boss.meteorCooldown = 0;
    boss.collapseCooldown = 0;
    boss.redAreaCooldown = 0;
    state.clock.completedSteps = game.finalBossSpawnSec / STEP;
    state.playerStats.applyDamage = (damage) => Math.max(0, damage);
    const startingElapsed = engine.elapsed;
    const seenHazards = new Set<string>();
    let sawBarrage = false;
    let sawCharge = false;
    while (engine.elapsed - startingElapsed < 60) {
      engine.advance(STEP);
      const snapshot = engine.getSnapshot();
      for (const hazard of snapshot.bossHazards ?? []) seenHazards.add(hazard.kind);
      sawBarrage ||= snapshot.attacks.some(({ enemyAttackKind }) => enemyAttackKind === "boss_barrage");
      sawCharge ||= snapshot.enemies.some(({ boss: stateValue }) => stateValue?.charge !== undefined);
      const modal = snapshot.pendingModal;
      if (modal?.type === "upgrade_choice" || modal?.type === "treasure_choice") {
        engine.chooseCard(modal.cards[0]!.cardId);
      } else if (modal?.type === "skill_choice") {
        engine.selectSkill(modal.availableSkillIds[0]!);
      }
    }
    const snapshot = engine.getSnapshot();
    expect(snapshot.elapsedSeconds).toBeGreaterThanOrEqual(game.finalBossSpawnSec + 60);
    expect(state.bossRedAreaAttackCount).toBeGreaterThan(0);
    expect(sawBarrage).toBe(true);
    expect(sawCharge).toBe(true);
    expect(seenHazards.has("fissure")).toBe(true);
    expect(seenHazards.has("meteor")).toBe(true);
    expect(seenHazards.has("collapse")).toBe(true);
    expect(state.activeBossHazards.every((hazard) => [hazard.x, hazard.y, hazard.remaining].every(Number.isFinite))).toBe(true);
    expect(Object.values(state.damageTakenBySource).every(Number.isFinite)).toBe(true);
    for (const source of ["boss_fissure", "boss_meteor", "boss_lava_pool", "boss_collapse"]) {
      expect(state.damageTakenBySource[source]).toBeGreaterThan(0);
    }
    expect(engine.numericFaultCount).toBe(0);
  });
});
