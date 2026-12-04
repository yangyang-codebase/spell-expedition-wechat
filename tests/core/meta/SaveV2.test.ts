import { describe, expect, it } from "vitest";
import { talents } from "../../../src/config";
import {
  createDefaultSave,
  decodeSaveCode,
  encodeSaveCode,
  fnv1a32,
  MetaProgression,
  nextCycleValue,
  sanitizeSave,
  type SaveData,
  type SaveStoragePort,
} from "../../../src/core/meta";

class MemoryStorage implements SaveStoragePort {
  readonly values = new Map<string, unknown>();
  read(key: string): unknown {
    return this.values.get(key) ?? null;
  }
  write(key: string, value: SaveData): void {
    this.values.set(key, value);
  }
}

const V1_SAVE = {
  schemaVersion: 1,
  gold: 860,
  talents: { t_hp: 3, t_atk: 2, t_spd: 1, t_pickup: 0, t_luck: 5 },
  bestSurvivalSec: 402,
  totalClears: 2,
  settings: { sfx: false, vibrate: true },
};

describe("save schema v2", () => {
  it("migrates a v1 save without losing progress and writes it back as v2", () => {
    const storage = new MemoryStorage();
    storage.values.set(talents.save.storageKey, V1_SAVE);
    const meta = new MetaProgression(storage);
    expect(meta.save).toEqual({
      ...V1_SAVE,
      schemaVersion: 2,
      talents: { ...V1_SAVE.talents, t_lifesteal: 0 },
      settings: { ...talents.save.defaultValue.settings, sfx: false, vibrate: true },
    });
    expect((storage.values.get(talents.save.storageKey) as SaveData).schemaVersion).toBe(2);
  });

  it("falls back to defaults for unknown versions and invalid new settings", () => {
    expect(sanitizeSave({ ...V1_SAVE, schemaVersion: 3 })).toEqual(createDefaultSave());
    const sanitized = sanitizeSave({
      ...V1_SAVE,
      schemaVersion: 2,
      settings: { sfx: true, vibrate: false, quality: "ultra", screenShake: "no", damageNumbers: false, joystickMode: "sideways" },
    });
    expect(sanitized.settings).toEqual({
      sfx: true,
      vibrate: false,
      quality: "high",
      screenShake: true,
      damageNumbers: false,
      joystickMode: "floating",
    });
  });

  it("fills the missing talent in a legacy v2 save without losing other saved values", () => {
    const legacyV2 = {
      schemaVersion: 2,
      gold: 321,
      talents: { t_hp: 2, t_atk: 1, t_spd: 3, t_pickup: 4, t_luck: 5 },
      bestSurvivalSec: 456,
      totalClears: 7,
      settings: { ...talents.save.defaultValue.settings, sfx: false, vibrate: false },
    };
    const storage = new MemoryStorage();
    storage.values.set(talents.save.storageKey, JSON.stringify(legacyV2));

    expect(new MetaProgression(storage).save).toEqual({
      ...legacyV2,
      talents: { ...legacyV2.talents, t_lifesteal: 0 },
    });
  });

  it("cycles two-state settings and persists every change", () => {
    const storage = new MemoryStorage();
    const meta = new MetaProgression(storage);
    meta.updateSetting("quality", nextCycleValue("quality", meta.save.settings.quality));
    meta.updateSetting("joystickMode", nextCycleValue("joystickMode", meta.save.settings.joystickMode));
    meta.updateSetting("screenShake", false);
    meta.updateSetting("damageNumbers", false);
    expect(new MetaProgression(storage).save.settings).toEqual({
      sfx: true,
      vibrate: true,
      quality: "low",
      screenShake: false,
      damageNumbers: false,
      joystickMode: "fixed",
    });
    expect(nextCycleValue("quality", "low")).toBe("high");
  });
});

describe("save codes", () => {
  const progress = {
    gold: 1234,
    talents: { t_hp: 5, t_atk: 4, t_spd: 0, t_pickup: 2, t_luck: 1, t_lifesteal: 5 },
    bestSurvivalSec: 455,
    totalClears: 7,
  };

  it("round-trips progress through an ASCII code with the configured prefix", () => {
    const code = encodeSaveCode(progress);
    expect(code.startsWith(`${talents.saveCode.prefix}-`)).toBe(true);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeSaveCode(code)).toEqual({ ok: true, progress });
    expect(decodeSaveCode(`  ${code}\n`)).toEqual({ ok: true, progress });
  });

  it("imports a legacy BR2 code carrying five talents and defaults lifesteal to zero", () => {
    const legacyCode = "BR2-eyJnIjoxMjM0LCJ0IjpbNSw0LDAsMiwxXSwiYiI6NDU1LCJjIjo3fQ-991bcc73";

    expect(decodeSaveCode(legacyCode)).toEqual({
      ok: true,
      progress: {
        gold: 1234,
        talents: { t_hp: 5, t_atk: 4, t_spd: 0, t_pickup: 2, t_luck: 1, t_lifesteal: 0 },
        bestSurvivalSec: 455,
        totalClears: 7,
      },
    });
  });

  it("rejects empty, oversized, malformed, tampered, and out-of-range codes", () => {
    const code = encodeSaveCode(progress);
    expect(decodeSaveCode("")).toEqual({ ok: false, error: "empty" });
    expect(decodeSaveCode("B".repeat(talents.saveCode.maxLength + 1))).toEqual({ ok: false, error: "too_long" });
    expect(decodeSaveCode("hello")).toEqual({ ok: false, error: "format" });
    expect(decodeSaveCode(code.replace(/^BR2/, "BR1"))).toEqual({ ok: false, error: "format" });
    const tampered = code.replace(/-([A-Za-z0-9_])/, (_match, first: string) => `-${first === "A" ? "B" : "A"}`);
    expect(decodeSaveCode(tampered)).toEqual({ ok: false, error: "checksum" });
    expect(decodeSaveCode(code.slice(0, -3))).toEqual({ ok: false, error: "format" });
    expect(() => encodeSaveCode({
      ...progress,
      talents: { ...progress.talents, t_lifesteal: 6 },
    })).toThrow(RangeError);
    const tamperedOverLevel = "BR2-eyJnIjoxMjM0LCJ0IjpbNSw0LDAsMiwxLDZdLCJiIjo0NTUsImMiOjd9-76856d7c";
    expect(decodeSaveCode(tamperedOverLevel)).toEqual({ ok: false, error: "payload" });
    const payload = "e30";
    expect(decodeSaveCode(`BR2-${payload}-${fnv1a32(payload)}`)).toEqual({ ok: false, error: "payload" });
  });

  it("replaces progress on import while keeping device settings", () => {
    const storage = new MemoryStorage();
    const meta = new MetaProgression(storage);
    meta.updateSetting("quality", "low");
    meta.replaceProgress(progress);
    expect(meta.save).toMatchObject({ ...progress, settings: { quality: "low" } });
  });
});
