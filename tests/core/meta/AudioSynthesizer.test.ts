import { describe, expect, it, vi } from "vitest";
import { AudioSynthesizer, type AudioContextPort } from "../../../src/platform/audio";

describe("AudioSynthesizer", () => {
  it("silently skips playback when audio is unavailable or disabled", () => {
    const unavailable = new AudioSynthesizer(() => null);
    expect(() => {
      unavailable.unlock(true);
      unavailable.play("victory", true);
      unavailable.play("click", false);
    }).not.toThrow();

    const factory = vi.fn(() => null);
    new AudioSynthesizer(factory).play("click", false);
    expect(factory).not.toHaveBeenCalled();
  });

  it("creates oscillator tones after the first enabled user gesture", () => {
    const oscillator = {
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const gain = {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    };
    const context = {
      currentTime: 0,
      destination: {},
      createOscillator: vi.fn(() => oscillator),
      createGain: vi.fn(() => gain),
      resume: vi.fn(async () => undefined),
    } as unknown as AudioContextPort;
    const createContext = vi.fn(() => context);
    const audio = new AudioSynthesizer(createContext);

    audio.unlock(true);
    audio.play("click", true);

    expect(createContext).toHaveBeenCalledOnce();
    expect(oscillator.start).toHaveBeenCalledOnce();
    expect(oscillator.stop).toHaveBeenCalledOnce();
  });

  it("suspends an existing context and resumes it on the next user action", () => {
    const oscillator = {
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const gain = {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    };
    const context = {
      currentTime: 0,
      destination: {},
      createOscillator: vi.fn(() => oscillator),
      createGain: vi.fn(() => gain),
      resume: vi.fn(async () => undefined),
      suspend: vi.fn(async () => undefined),
    } as unknown as AudioContextPort;
    const audio = new AudioSynthesizer(() => context);
    audio.unlock(true);
    audio.suspend();
    audio.play("click", true);

    expect(context.suspend).toHaveBeenCalledOnce();
    expect(context.resume).toHaveBeenCalledTimes(2);
  });

  it("ignores suspension when the runtime context does not implement it", () => {
    const context = {
      currentTime: 0,
      destination: {},
      createOscillator: () => ({}),
      createGain: () => ({}),
      resume: () => undefined,
    } as unknown as AudioContextPort;
    const audio = new AudioSynthesizer(() => context);
    audio.unlock(true);
    expect(() => audio.suspend()).not.toThrow();
  });
});
