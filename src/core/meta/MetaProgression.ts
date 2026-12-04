import { talents as talentConfig } from "../../config";
import type { BattleResult } from "../battle";

export type TalentLevels = Readonly<Record<string, number>>;
export type QualitySetting = "high" | "low";
export type JoystickModeSetting = "floating" | "fixed";

export interface SaveSettings {
  readonly sfx: boolean;
  readonly vibrate: boolean;
  readonly quality: QualitySetting;
  readonly screenShake: boolean;
  readonly damageNumbers: boolean;
  readonly joystickMode: JoystickModeSetting;
}

export interface SaveData {
  readonly schemaVersion: number;
  readonly gold: number;
  readonly talents: {
    readonly t_hp: number;
    readonly t_atk: number;
    readonly t_spd: number;
    readonly t_pickup: number;
    readonly t_luck: number;
    readonly t_lifesteal: number;
  };
  readonly bestSurvivalSec: number;
  readonly totalClears: number;
  readonly settings: SaveSettings;
}

/** Device-independent progress carried by a save code. */
export interface SaveProgress {
  readonly gold: number;
  readonly talents: SaveData["talents"];
  readonly bestSurvivalSec: number;
  readonly totalClears: number;
}

export interface SaveStoragePort {
  read(key: string): unknown;
  write(key: string, value: SaveData): void;
}

export type TalentId = keyof SaveData["talents"];
export type SaveSetting = keyof SaveSettings;
export type ToggleSetting = "sfx" | "vibrate" | "screenShake" | "damageNumbers";
export type CycleSetting = "quality" | "joystickMode";

export const TALENT_IDS: readonly TalentId[] = [
  "t_hp", "t_atk", "t_spd", "t_pickup", "t_luck", "t_lifesteal",
];
export const QUALITY_SETTINGS: readonly QualitySetting[] = ["high", "low"];
export const JOYSTICK_MODE_SETTINGS: readonly JoystickModeSetting[] = ["floating", "fixed"];

export class MetaProgression {
  private saveValue: SaveData;
  private readonly settledRunIds = new Set<number>();

  constructor(private readonly storage: SaveStoragePort) {
    this.saveValue = sanitizeSave(storageRead(storage));
    this.persist();
  }

  get save(): SaveData {
    return cloneSave(this.saveValue);
  }

  get progress(): SaveProgress {
    return {
      gold: this.saveValue.gold,
      talents: { ...this.saveValue.talents },
      bestSurvivalSec: this.saveValue.bestSurvivalSec,
      totalClears: this.saveValue.totalClears,
    };
  }

  purchaseTalent(talentId: TalentId): { readonly purchased: boolean; readonly cost: number } {
    const level = this.saveValue.talents[talentId];
    if (level >= getTalentMaxLevel(talentId)) return { purchased: false, cost: 0 };
    const cost = talentConfig.upgradeCostGoldPerLevel[level];
    if (this.saveValue.gold < cost) return { purchased: false, cost };

    this.saveValue = {
      ...this.saveValue,
      gold: this.saveValue.gold - cost,
      talents: { ...this.saveValue.talents, [talentId]: level + 1 },
    };
    this.persist();
    return { purchased: true, cost };
  }

  updateSetting<Key extends SaveSetting>(setting: Key, value: SaveSettings[Key]): void {
    this.saveValue = {
      ...this.saveValue,
      settings: sanitizeSettings({ ...this.saveValue.settings, [setting]: value }),
    };
    this.persist();
  }

  /** Replaces gold, talents, and records with imported progress. Settings stay on this device. */
  replaceProgress(progress: SaveProgress): void {
    this.saveValue = sanitizeSave({
      ...this.saveValue,
      gold: progress.gold,
      talents: { ...progress.talents },
      bestSurvivalSec: progress.bestSurvivalSec,
      totalClears: progress.totalClears,
    });
    this.persist();
  }

  settleBattle(runId: number, result: BattleResult): boolean {
    if (this.settledRunIds.has(runId)) return false;
    this.settledRunIds.add(runId);
    this.saveValue = {
      ...this.saveValue,
      gold: safeAdd(this.saveValue.gold, result.metaGoldEarned),
      bestSurvivalSec: Math.max(this.saveValue.bestSurvivalSec, Math.floor(result.survivalSeconds)),
      totalClears: result.outcome === "victory"
        ? safeAdd(this.saveValue.totalClears, 1)
        : this.saveValue.totalClears,
    };
    this.persist();
    return true;
  }

  private persist(): void {
    try {
      this.storage.write(talentConfig.save.storageKey, cloneSave(this.saveValue));
    } catch {
      // Storage can be unavailable in restricted browser or game runtimes.
    }
  }
}

/**
 * Validates a stored save. Current-version saves are sanitized field by field; versions listed in
 * `migratableSchemaVersions` keep their progress and gain default values for new settings; anything
 * else falls back to the default save.
 */
export function sanitizeSave(value: unknown): SaveData {
  const defaults = talentConfig.save.defaultValue;
  if (!isRecord(value) || typeof value.schemaVersion !== "number" || (
    value.schemaVersion !== talentConfig.save.schemaVersion &&
    !talentConfig.save.migratableSchemaVersions.includes(value.schemaVersion)
  )) {
    return cloneDefaultSave();
  }

  const storedTalents = isRecord(value.talents) ? value.talents : {};
  const levels = Object.fromEntries(TALENT_IDS.map((id) => [
    id,
    sanitizeTalentLevel(storedTalents[id], defaults.talents[id], getTalentMaxLevel(id)),
  ])) as SaveData["talents"];

  return {
    schemaVersion: talentConfig.save.schemaVersion,
    gold: sanitizeCounter(value.gold, defaults.gold),
    talents: levels,
    bestSurvivalSec: sanitizeCounter(value.bestSurvivalSec, defaults.bestSurvivalSec),
    totalClears: sanitizeCounter(value.totalClears, defaults.totalClears),
    settings: sanitizeSettings(isRecord(value.settings) ? value.settings : {}),
  };
}

export function sanitizeSettings(stored: Readonly<Record<string, unknown>>): SaveSettings {
  const defaults = talentConfig.save.defaultValue.settings;
  const bool = (key: ToggleSetting): boolean =>
    typeof stored[key] === "boolean" ? stored[key] as boolean : defaults[key];
  return {
    sfx: bool("sfx"),
    vibrate: bool("vibrate"),
    quality: QUALITY_SETTINGS.includes(stored.quality as QualitySetting)
      ? stored.quality as QualitySetting
      : defaults.quality as QualitySetting,
    screenShake: bool("screenShake"),
    damageNumbers: bool("damageNumbers"),
    joystickMode: JOYSTICK_MODE_SETTINGS.includes(stored.joystickMode as JoystickModeSetting)
      ? stored.joystickMode as JoystickModeSetting
      : defaults.joystickMode as JoystickModeSetting,
  };
}

/** Returns the next value of a two-state setting, e.g. high → low → high. */
export function nextCycleValue<Key extends CycleSetting>(setting: Key, current: SaveSettings[Key]): SaveSettings[Key] {
  const values = (setting === "quality" ? QUALITY_SETTINGS : JOYSTICK_MODE_SETTINGS) as readonly SaveSettings[Key][];
  const index = values.indexOf(current);
  return values[(index + 1) % values.length]!;
}

function storageRead(storage: SaveStoragePort): unknown {
  try {
    const value = storage.read(talentConfig.save.storageKey);
    return typeof value === "string" ? JSON.parse(value) as unknown : value;
  } catch {
    return null;
  }
}

function sanitizeTalentLevel(value: unknown, fallback: number, maxLevel: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(maxLevel, Math.max(0, Math.floor(value)));
}

function getTalentMaxLevel(talentId: TalentId): number {
  return talentConfig.talents.find(({ id }) => id === talentId)?.maxLevel ?? talentConfig.levelCap;
}

function sanitizeCounter(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return fallback;
  return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value));
}

function safeAdd(first: number, second: number): number {
  return Math.min(Number.MAX_SAFE_INTEGER, first + second);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneDefaultSave(): SaveData {
  return sanitizeSave({ ...talentConfig.save.defaultValue });
}

/** A typed copy of the configured default save. */
export function createDefaultSave(): SaveData {
  return cloneDefaultSave();
}

function cloneSave(save: SaveData): SaveData {
  return {
    ...save,
    talents: { ...save.talents },
    settings: { ...save.settings },
  };
}
