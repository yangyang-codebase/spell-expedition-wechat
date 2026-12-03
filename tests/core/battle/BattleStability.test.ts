import { describe, expect, it, vi } from "vitest";
import { waves } from "../../../src/config";
import { BattleEngine } from "../../../src/core/battle";

const FRAME_SECONDS = 1 / 60;

describe("battle render interpolation", () => {
  it("moves the interpolated player every 60 fps frame while logic still steps at 10 Hz", () => {
    const engine = new BattleEngine({ seed: 11 });
    engine.setMovementDirection(1, 0);
    engine.advance(waves.simulation.stepSeconds);
    let rawChanges = 0;
    let interpolatedChanges = 0;
    let previousRaw = engine.getSnapshot().player.position.x;
    let previousInterpolated = engine.getSnapshot({ interpolate: true }).player.position.x;
    const frames = 120;
    for (let frame = 0; frame < frames; frame += 1) {
      engine.advance(FRAME_SECONDS);
      const raw = engine.getSnapshot().player.position.x;
      const interpolated = engine.getSnapshot({ interpolate: true }).player.position.x;
      if (raw !== previousRaw) rawChanges += 1;
      if (interpolated !== previousInterpolated) interpolatedChanges += 1;
      expect(interpolated).toBeLessThanOrEqual(raw + 1e-9);
      previousRaw = raw;
      previousInterpolated = interpolated;
    }
    expect(rawChanges).toBeLessThanOrEqual(Math.ceil(frames * FRAME_SECONDS / waves.simulation.stepSeconds) + 1);
    expect(interpolatedChanges).toBe(frames);
  });

  it("keeps interpolated enemies between their previous and current step positions", () => {
    const engine = new BattleEngine({ seed: 12 });
    engine.simulateFor(10);
    const internals = engine as unknown as {
      activeEnemies: { id: string; x: number; y: number; prevX: number; prevY: number }[];
    };
    expect(internals.activeEnemies.length).toBeGreaterThan(0);
    engine.advance(waves.simulation.stepSeconds * 0.5);
    const interpolated = engine.getSnapshot({ interpolate: true });
    for (const enemy of interpolated.enemies) {
      const entity = internals.activeEnemies.find(({ id }) => id === enemy.id)!;
      const minX = Math.min(entity.prevX, entity.x) - 1e-9;
      const maxX = Math.max(entity.prevX, entity.x) + 1e-9;
      expect(enemy.position.x).toBeGreaterThanOrEqual(minX);
      expect(enemy.position.x).toBeLessThanOrEqual(maxX);
    }
  });

  it("returns logic positions when interpolation is not requested", () => {
    const engine = new BattleEngine({ seed: 13 });
    engine.setMovementDirection(0, 1);
    engine.advance(waves.simulation.stepSeconds * 1.5);
    const internals = engine as unknown as { playerX: number; playerY: number };
    expect(engine.getSnapshot().player.position).toEqual({ x: internals.playerX, y: internals.playerY });
  });
});

describe("battle numeric guard", () => {
  it("throws on a non-finite enemy in the default test mode", () => {
    const engine = new BattleEngine({ seed: 21 });
    engine.simulateFor(10);
    const internals = engine as unknown as { activeEnemies: { x: number }[] };
    internals.activeEnemies[0]!.x = Number.NaN;
    expect(() => engine.advance(waves.simulation.stepSeconds)).toThrow(/finite/);
  });

  it("removes the corrupted enemy and keeps running in report mode", () => {
    const onNumericFault = vi.fn();
    const engine = new BattleEngine({ seed: 22, numericGuard: "report", onNumericFault });
    const internals = engine as unknown as {
      activeEnemies: { id: string; x: number }[];
      damagePlayer(...args: unknown[]): void;
    };
    internals.damagePlayer = () => undefined;
    engine.simulateFor(10);
    const corrupted = internals.activeEnemies[0]!;
    const corruptedId = corrupted.id;
    corrupted.x = Number.NaN;
    expect(() => engine.advance(waves.simulation.stepSeconds)).not.toThrow();
    expect(engine.numericFaultCount).toBe(1);
    expect(onNumericFault).toHaveBeenCalledWith(expect.any(String));
    expect(engine.getSnapshot().enemies.some(({ id }) => id === corruptedId)).toBe(false);
    expect(() => engine.advance(waves.simulation.stepSeconds)).not.toThrow();
    expect(engine.numericFaultCount).toBe(1);
  });

  it("restores the last finite player position in report mode", () => {
    const engine = new BattleEngine({ seed: 23, numericGuard: "report" });
    engine.simulateFor(1);
    const before = engine.getSnapshot().player.position;
    const internals = engine as unknown as { playerX: number; validateNumericalState(): void };
    internals.playerX = Number.NaN;
    internals.validateNumericalState();
    expect(engine.getSnapshot().player.position).toEqual(before);
    expect(engine.numericFaultCount).toBe(1);
  });
});
