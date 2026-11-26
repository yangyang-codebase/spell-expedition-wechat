import { talents as talentConfig } from "../../config";
import type { BattleResult } from "../battle";

export type TalentLevels = Readonly<Record<string, number>>;

export interface SaveData {
  readonly schemaVersion: number;
  readonly gold: number;
  readonly talents: {
    readonly t_hp: number;
    readonly t_atk: number;
    readonly t_spd: number;
    readonly t_pickup: number;
    readonly t_luck: number;
  };
  readonly bestSurvivalSec: number;
  readonly totalClears: number;
  readonly settings: {
    readonly sfx: boolean;
    readonly vibrate: boolean;
  };
}

export interface SaveStoragePort {
  read(key: string): unknown;
  write(key: string, value: SaveData): void;
}

export type TalentId = keyof SaveData["talents"];
export type SaveSetting = keyof SaveData["settings"];

const TALENT_IDS: readonly TalentId[] = ["t_hp", "t_atk", "t_spd", "t_pickup", "t_luck"];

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

  purchaseTalent(talentId: TalentId): { readonly purchased: boolean; readonly cost: number } {
    const level = this.saveValue.talents[talentId];
    if (level >= talentConfig.levelCap) return { purchased: false, cost: 0 };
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

  updateSetting(setting: SaveSetting, value: boolean): void {
    this.saveValue = {
      ...this.saveValue,
      settings: { ...this.saveValue.settings, [setting]: value },
    };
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

export function sanitizeSave(value: unknown): SaveData {
  const defaults = talentConfig.save.defaultValue;
  if (!isRecord(value) || value.schemaVersion !== talentConfig.save.schemaVersion) {
    return cloneDefaultSave();
  }

  const storedTalents = isRecord(value.talents) ? value.talents : {};
  const storedSettings = isRecord(value.settings) ? value.settings : {};
  const levels = Object.fromEntries(TALENT_IDS.map((id) => [
    id,
    sanitizeTalentLevel(storedTalents[id], defaults.talents[id]),
  ])) as SaveData["talents"];

  return {
    schemaVersion: talentConfig.save.schemaVersion,
    gold: sanitizeCounter(value.gold, defaults.gold),
    talents: levels,
    bestSurvivalSec: sanitizeCounter(value.bestSurvivalSec, defaults.bestSurvivalSec),
    totalClears: sanitizeCounter(value.totalClears, defaults.totalClears),
    settings: {
      sfx: typeof storedSettings.sfx === "boolean" ? storedSettings.sfx : defaults.settings.sfx,
      vibrate: typeof storedSettings.vibrate === "boolean"
        ? storedSettings.vibrate
        : defaults.settings.vibrate,
    },
  };
}

function storageRead(storage: SaveStoragePort): unknown {
  try {
    const value = storage.read(talentConfig.save.storageKey);
    return typeof value === "string" ? JSON.parse(value) as unknown : value;
  } catch {
    return null;
  }
}

function sanitizeTalentLevel(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(talentConfig.levelCap, Math.max(0, Math.floor(value)));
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
  return cloneSave(talentConfig.save.defaultValue);
}

function cloneSave(save: SaveData): SaveData {
  return {
    ...save,
    talents: { ...save.talents },
    settings: { ...save.settings },
  };
}
