import { describe, expect, it, vi } from "vitest";
import { FixedTimestepClock } from "../../../src/core/engine/FixedTimestepClock";

describe("FixedTimestepClock", () => {
  it("accumulates frame deltas into fixed-size steps without losing fractional time", () => {
    const clock = new FixedTimestepClock({ stepSeconds: 0.1, maxFrameDeltaSeconds: 0.5 });
    const steps: number[] = [];

    expect(clock.advance(0.06, (step) => steps.push(step))).toBe(0);
    expect(clock.advance(0.06, (step) => steps.push(step))).toBe(1);
    expect(clock.elapsedSeconds).toBeCloseTo(0.1);
    expect(clock.interpolationAlpha).toBeCloseTo(0.2);

    expect(clock.advance(0.19, (step) => steps.push(step))).toBe(2);
    expect(clock.elapsedSeconds).toBeCloseTo(0.3);
    expect(clock.interpolationAlpha).toBeCloseTo(0.1);
    expect(steps.every((step) => step === 0.1)).toBe(true);
  });

  it("clamps long frame deltas to the configured maximum", () => {
    const clock = new FixedTimestepClock({ stepSeconds: 0.1, maxFrameDeltaSeconds: 0.25 });
    const onFixedStep = vi.fn();

    expect(clock.advance(5, onFixedStep)).toBe(2);
    expect(onFixedStep).toHaveBeenCalledTimes(2);
    expect(clock.elapsedSeconds).toBeCloseTo(0.2);
    expect(clock.interpolationAlpha).toBeCloseTo(0.5);

    expect(clock.advance(0.05, onFixedStep)).toBe(1);
    expect(clock.elapsedSeconds).toBeCloseTo(0.3);
  });

  it("freezes accumulated and elapsed battle time while paused", () => {
    const clock = new FixedTimestepClock({ stepSeconds: 0.1, maxFrameDeltaSeconds: 0.5 });
    const onFixedStep = vi.fn();

    clock.advance(0.05, onFixedStep);
    clock.pause();
    expect(clock.isPaused).toBe(true);
    expect(clock.advance(0.5, onFixedStep)).toBe(0);
    expect(clock.elapsedSeconds).toBe(0);
    expect(clock.interpolationAlpha).toBeCloseTo(0.5);

    clock.resume();
    expect(clock.isPaused).toBe(false);
    expect(clock.advance(0.05, onFixedStep)).toBe(1);
    expect(clock.elapsedSeconds).toBeCloseTo(0.1);
  });

  it("resets elapsed steps, remainder, and pause state", () => {
    const clock = new FixedTimestepClock({ stepSeconds: 0.1, maxFrameDeltaSeconds: 0.5 });
    clock.advance(0.25, () => undefined);
    clock.pause();
    clock.reset();

    expect(clock.elapsedSeconds).toBe(0);
    expect(clock.interpolationAlpha).toBe(0);
    expect(clock.isPaused).toBe(false);
  });
});
