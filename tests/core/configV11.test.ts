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
        damage: 41,
      },
      charge: {
        firstDelaySec: 4,
        intervalSec: 9,
        windupSec: 1.1,
        distancePx: 520,
        speedPxPerSec: 640,
        damage: 83,
      },
    });
  });

  it("matches the reinforced Boss configuration and preserves its arrival aura", () => {
    expect(waves.boss.health).toBe(900000);
    expect(waves.boss.damageReductionPct).toBe(15);
    expect(waves.boss.arrivalAura).toEqual({ enemyHealthBonusPct: 10, enemyDamageReductionPct: 15 });
    expect(waves.phases.find(({ id }) => id === "boss_fight")?.bossWaves?.packSize).toEqual({ minimum: 6, maximum: 9 });
    expect(waves.boss.moveSpeedPxPerSec).toBe(34);
    expect(waves.boss.redAreaAttack).toEqual({ damage: 120, radiusPx: 142, warningDurationSec: 1.4, intervalSec: 5.2 });
  });

  it("matches the batch-two Boss skills and configured mutual-exclusion timing", () => {
    expect(waves.boss.skills.globalCooldownSec).toEqual({ phaseOne: 1.8, phaseTwo: 1.3 });
    expect(waves.boss.skills.fissure).toMatchObject({
      intervalSec: 9.5, warningSec: 1.3, crossRotationDeg: 0, lengthPx: 520, widthPx: 44, damage: 110,
      followupDelaySec: 0.9, followupWarningSec: 0.9, followupRotationDeg: 45,
    });
    expect(waves.boss.skills.meteor).toMatchObject({
      intervalSec: 11.5, count: 3, launchIntervalSec: 0.45, warningSec: 1,
      radiusPx: 74, damage: 95, poolDurationSec: 4.5, poolTickSec: 0.5, poolDamage: 18,
    });
    expect(waves.boss.skills.collapse).toMatchObject({
      intervalSec: 13.5, warningSec: 1.6, pullSpeedPxPerSec: 95,
      radiusPx: 165, safeRadiusPx: 340, damage: 150,
    });
  });
});
