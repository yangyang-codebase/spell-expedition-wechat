import { describe, expect, it } from "vitest";
import { game, waves } from "../../src/config";

describe("V1.1 configuration additions", () => {
  it("matches the presentation and runtime-guard values in docs/v1.1/5", () => {
    expect(game.presentation).toEqual({
      feedback: { playerHitCueMinIntervalSec: 0.2, vibrationMinIntervalSec: 0.35 },
      runtimeGuard: { maxConsecutiveFrameErrors: 30, maxLoggedErrors: 5 },
      quality: {
        high: { maxDevicePixelRatio: 2, particleBudget: 220, ambientParticles: true },
        low: { maxDevicePixelRatio: 1, particleBudget: 60, ambientParticles: false },
      },
    });
  });

  it("matches the Boss phase-two values in docs/v1.1/5", () => {
    expect(waves.boss.phaseTwo).toEqual({
      triggerHealthPct: 50,
      transitionSec: 2,
      moveSpeedMultiplier: 1.3,
      redAreaIntervalMultiplier: 0.75,
      ringBarrage: {
        firstDelaySec: 1.5,
        intervalSec: 6,
        projectileCount: 16,
        volleyRotationRatio: 0.5,
        projectileSpeedPxPerSec: 170,
        rangePx: 560,
        damage: 22,
      },
      charge: {
        firstDelaySec: 4,
        intervalSec: 9,
        windupSec: 1.1,
        distancePx: 520,
        speedPxPerSec: 640,
        damage: 45,
      },
    });
  });

  it("keeps the V1.0 Boss attack values and applies the second feedback-round Boss changes", () => {
    expect(waves.boss.health).toBe(200000);
    expect(waves.boss.damageReductionPct).toBe(15);
    expect(waves.boss.arrivalAura).toEqual({ enemyHealthBonusPct: 10, enemyDamageReductionPct: 15 });
    expect(waves.phases.find(({ id }) => id === "boss_fight")?.bossWaves?.packSize).toEqual({ minimum: 6, maximum: 9 });
    expect(waves.boss.moveSpeedPxPerSec).toBe(28);
    expect(waves.boss.redAreaAttack).toEqual({ damage: 65, radiusPx: 142, warningDurationSec: 1.4, intervalSec: 5.2 });
  });
});
