import { describe, expect, it } from "vitest";
import { talents } from "../../../src/config";
import { MetaProgression, sanitizeSave, type SaveData, type SaveStoragePort } from "../../../src/core/meta";
import type { BattleResult } from "../../../src/core/battle";

class MemoryStorage implements SaveStoragePort {
  readonly values = new Map<string, unknown>();
  writes = 0;

  read(key: string): unknown {
    return this.values.get(key) ?? null;
  }

  write(key: string, value: SaveData): void {
    this.values.set(key, value);
    this.writes += 1;
  }
}

describe("MetaProgression", () => {
  it("initializes the configured single-key save with legal defaults", () => {
    const storage = new MemoryStorage();
    const meta = new MetaProgression(storage);

    expect(meta.save).toEqual(talents.save.defaultValue);
    expect(storage.values.get("black_rogue_save_v1")).toEqual(talents.save.defaultValue);
  });

  it("recovers malformed JSON and sanitizes invalid stored fields", () => {
    const corrupted = new MemoryStorage();
    corrupted.values.set(talents.save.storageKey, "{broken");
    expect(new MetaProgression(corrupted).save).toEqual(talents.save.defaultValue);

    const invalidFields = sanitizeSave({
      schemaVersion: talents.save.schemaVersion,
      gold: -20,
      talents: { t_hp: 99, t_atk: -2, t_spd: "many", t_pickup: 3.8, t_luck: 5 },
      bestSurvivalSec: -1,
      totalClears: 12,
      settings: { sfx: "yes", vibrate: false },
    });
    expect(invalidFields.gold).toBe(0);
    expect(invalidFields.talents).toEqual({
      t_hp: talents.levelCap,
      t_atk: 0,
      t_spd: 0,
      t_pickup: 3,
      t_luck: 5,
      t_lifesteal: 0,
    });
    expect(invalidFields.bestSurvivalSec).toBe(0);
    expect(invalidFields.settings).toEqual({ ...talents.save.defaultValue.settings, sfx: true, vibrate: false });
    expect(sanitizeSave({ ...invalidFields, schemaVersion: talents.save.schemaVersion + 1 }))
      .toEqual(talents.save.defaultValue);
  });

  it("charges each configured talent cost and caps upgrades at level five", () => {
    const storage = new MemoryStorage();
    storage.values.set(talents.save.storageKey, { ...talents.save.defaultValue, gold: 1670 });
    const meta = new MetaProgression(storage);

    for (const cost of talents.upgradeCostGoldPerLevel) {
      expect(meta.purchaseTalent("t_hp")).toEqual({ purchased: true, cost });
    }
    expect(meta.save.talents.t_hp).toBe(talents.levelCap);
    expect(meta.purchaseTalent("t_hp")).toEqual({ purchased: false, cost: 0 });
    expect(meta.save.gold).toBe(0);
  });

  it("charges the configured cost gradient for the new talent and stops at its configured cap", () => {
    const storage = new MemoryStorage();
    storage.values.set(talents.save.storageKey, { ...talents.save.defaultValue, gold: 1670 });
    const meta = new MetaProgression(storage);

    for (const cost of talents.upgradeCostGoldPerLevel) {
      expect(meta.purchaseTalent("t_lifesteal")).toEqual({ purchased: true, cost });
    }

    expect(meta.save.talents.t_lifesteal).toBe(talents.talents.find(({ id }) => id === "t_lifesteal")?.maxLevel);
    expect(meta.purchaseTalent("t_lifesteal")).toEqual({ purchased: false, cost: 0 });
    expect(meta.save.gold).toBe(0);
  });

  it("credits one settlement per run and updates the best record and clear count", () => {
    const storage = new MemoryStorage();
    const meta = new MetaProgression(storage);
    const result = createResult({ outcome: "victory", metaGoldEarned: 84, survivalSeconds: 517.8 });

    expect(meta.settleBattle(1, result)).toBe(true);
    expect(meta.settleBattle(1, result)).toBe(false);
    expect(meta.save).toMatchObject({ gold: 84, bestSurvivalSec: 517, totalClears: 1 });
    expect(storage.writes).toBe(2);

    meta.settleBattle(2, createResult({ outcome: "defeat", metaGoldEarned: 22, survivalSeconds: 160 }));
    expect(meta.save).toMatchObject({ gold: 106, bestSurvivalSec: 517, totalClears: 1 });
  });

  it("persists sound and vibration settings immediately", () => {
    const storage = new MemoryStorage();
    const meta = new MetaProgression(storage);
    meta.updateSetting("sfx", false);
    meta.updateSetting("vibrate", false);
    expect(meta.save.settings).toEqual({ ...talents.save.defaultValue.settings, sfx: false, vibrate: false });
    expect(storage.writes).toBe(3);
  });
});

function createResult(overrides: Partial<BattleResult>): BattleResult {
  return {
    outcome: "defeat",
    survivalSeconds: 0,
    finalLevel: 1,
    killCount: 0,
    metaGoldEarned: 0,
    completedTaskCount: 0,
    timedOutTaskCount: 0,
    completedTaskIds: [],
    timedOutTaskIds: [],
    damageBySource: { weapon: 0, reflection: 0, plant: 0 },
    damageSharePct: { weapon: 0, reflection: 0, plant: 0 },
    damageTakenBySource: { collision: 0, projectile: 0, boss_red_area: 0, self_destruct: 0 },
    damageByWeapon: {},
    weaponDamageSharePct: {},
    peakVisibleEntityCount: 0,
    bossRedAreaAttackCount: 0,
    bossRedAreaHitCount: 0,
    bossRedAreaMitigatedHitCount: 0,
    ...overrides,
  };
}
