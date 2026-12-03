import type { SkillStatus } from "../skills";
import type { PlayerStatsSnapshot } from "../stats";
import type { UpgradeCard } from "../progression";
import type { Vector2, WeaponAttackKind, WeaponId } from "../weapons";

export type BattleOutcome = "running" | "victory" | "defeat";
export type BattleDamageSource = "weapon" | "reflection" | "plant";
export type BattleDamageTextSource = BattleDamageSource | "self_destruct";
export type BattlePlayerDamageSource =
  | "collision"
  | "projectile"
  | "boss_red_area"
  | "self_destruct"
  | "boss_barrage"
  | "boss_charge"
  | "boss_fissure"
  | "boss_meteor"
  | "boss_lava_pool"
  | "boss_collapse";

export interface BattleResult {
  readonly outcome: Exclude<BattleOutcome, "running">;
  readonly survivalSeconds: number;
  readonly finalLevel: number;
  readonly killCount: number;
  readonly metaGoldEarned: number;
  readonly completedTaskCount: number;
  readonly timedOutTaskCount: number;
  readonly completedTaskIds: readonly string[];
  readonly timedOutTaskIds: readonly string[];
  readonly damageBySource: Readonly<Record<BattleDamageSource, number>>;
  readonly damageSharePct: Readonly<Record<BattleDamageSource, number>>;
  /** Sources added after V1.0 (`boss_barrage`, `boss_charge`) may be absent in older fixtures. */
  readonly damageTakenBySource: Readonly<Partial<Record<BattlePlayerDamageSource, number>>>;
  readonly damageByWeapon: Readonly<Partial<Record<WeaponId, number>>>;
  readonly weaponDamageSharePct: Readonly<Partial<Record<WeaponId, number>>>;
  readonly bossKillSeconds?: number;
  readonly peakVisibleEntityCount: number;
  readonly bossRedAreaAttackCount: number;
  readonly bossRedAreaHitCount: number;
  readonly bossRedAreaMitigatedHitCount: number;
  /** 0 when the Boss never appeared, 1 for the first phase, 2 after the phase-two transition. */
  readonly bossPhaseReached?: number;
}

export interface BattlePlayerSnapshot {
  readonly position: Vector2;
  readonly heading: Vector2;
  readonly currentHp: number;
  readonly maxHp: number;
  readonly level: number;
  readonly experience: number;
  readonly experienceToNextLevel: number;
  readonly stats: PlayerStatsSnapshot;
  readonly skills: readonly SkillStatus[];
}

export interface BattleEnemySnapshot {
  readonly id: string;
  readonly kind: "normal" | "elite" | "boss";
  readonly typeId: string;
  readonly position: Vector2;
  readonly radiusPx: number;
  readonly currentHp: number;
  readonly maxHp: number;
  readonly healthMultiplier: number;
  /** Damage reduction in percent, present only when above zero (Boss arrival aura, V1.1). */
  readonly damageReductionPct?: number;
  readonly selfDestruct?: {
    readonly state: "primed";
    readonly secondsRemaining: number;
    readonly durationSeconds: number;
    readonly blastRadiusPx: number;
  };
  readonly bossWarning?: {
    readonly position: Vector2;
    readonly radiusPx: number;
    readonly secondsRemaining: number;
  };
  readonly boss?: BattleBossStateSnapshot;
}

export interface BattleBossChargeSnapshot {
  readonly state: "windup" | "dashing";
  readonly from: Vector2;
  readonly to: Vector2;
  /** Remaining windup seconds; 0 while dashing. */
  readonly secondsRemaining: number;
  readonly windupSeconds: number;
  readonly widthPx: number;
}

export interface BattleBossStateSnapshot {
  readonly phase: 1 | 2;
  readonly transitionSecondsRemaining: number;
  readonly transitionDurationSeconds: number;
  readonly charge?: BattleBossChargeSnapshot;
  readonly globalCooldownRemainingSec?: number;
}

export interface BattleBossHazardSnapshot {
  readonly id: string;
  readonly sourceId: string;
  readonly kind: "fissure" | "meteor" | "lava_pool" | "collapse";
  readonly phase: "warning" | "impact";
  readonly position: Vector2;
  readonly radiusPx: number;
  readonly rotationDeg: number;
  readonly secondsRemaining: number;
  readonly durationSeconds: number;
}

export interface BattleArenaObstacleSnapshot {
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

export interface BattleArenaSnapshot {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly obstacles: readonly BattleArenaObstacleSnapshot[];
}

export interface BattleSpawnRiftSnapshot {
  readonly id: string;
  readonly position: Vector2;
  readonly radiusPx: number;
  readonly type: "normal" | "elite" | "boss";
  readonly secondsRemaining: number;
  readonly durationSeconds: number;
}

export interface BattleSpawnPointSnapshot {
  readonly id: string;
  readonly position: Vector2;
  readonly active: boolean;
}

export interface BattleWeaponSnapshot {
  readonly weaponId: WeaponId;
  readonly level: number;
  readonly position: Vector2;
  readonly sizePx: number;
  readonly damageMultiplier: number;
}

export interface BattlePlantSnapshot {
  readonly id: string;
  readonly position: Vector2;
  readonly radiusMultiplier: number;
  readonly secondsRemaining: number;
}

export interface BattleAttackSnapshot {
  readonly id: string;
  readonly kind: "weapon" | "enemy_projectile" | "self_destruct";
  readonly position: Vector2;
  readonly origin: Vector2;
  readonly targetPosition: Vector2;
  readonly targetId: string;
  readonly sizePx: number;
  readonly projectileRadiusPx?: number;
  readonly secondsRemaining: number;
  readonly lifetimeSeconds?: number;
  readonly phase: "pending" | "impact";
  readonly weaponId?: WeaponId;
  readonly attackKind?: WeaponAttackKind;
  /** Set for Boss ring-barrage projectiles so they can be drawn differently. */
  readonly enemyAttackKind?: "boss_barrage";
}

export interface BattleExperienceOrbSnapshot {
  readonly id: string;
  readonly position: Vector2;
  readonly value: number;
  readonly visualRadiusPx: number;
  readonly visualAlphaPct: number;
}

export interface BattleEliteDropSnapshot {
  readonly id: string;
  readonly kind: "experience_magnet" | "healing_orb";
  readonly position: Vector2;
}

export interface BattleDamageTextSnapshot {
  readonly id: string;
  readonly position: Vector2;
  readonly damage: number;
  readonly source: BattleDamageTextSource;
  readonly critical: boolean;
  readonly secondsRemaining: number;
}

export interface BattleTaskSnapshot {
  readonly id: string;
  readonly targetId?: string;
  readonly name: string;
  readonly position: Vector2;
  readonly radiusPx: number;
  readonly round: number;
  readonly directionFromPlayer: Vector2;
  readonly secondsRemaining: number;
  readonly progress: number;
  readonly requiredProgress: number;
  readonly currentHealth?: number;
  readonly maxHealth?: number;
  readonly currentKills?: number;
  readonly requiredKills?: number;
}

export type BattleModal =
  | {
      readonly type: "upgrade_choice" | "treasure_choice";
      readonly cards: readonly UpgradeCard[];
    }
  | {
      readonly type: "skill_choice";
      readonly availableSkillIds: readonly string[];
      readonly choiceCount: number;
      readonly playerLevel: number;
    }
  | { readonly type: "pause" }
  | { readonly type: "settlement"; readonly result: BattleResult };

export interface BattleSnapshot {
  readonly outcome: BattleOutcome;
  readonly elapsedSeconds: number;
  /** Present in engine snapshots. Optional for older hand-authored test snapshots. */
  readonly killCount?: number;
  readonly waveId: string;
  readonly arena: BattleArenaSnapshot;
  readonly spawnRifts: readonly BattleSpawnRiftSnapshot[];
  readonly spawnPoints: readonly BattleSpawnPointSnapshot[];
  readonly player: BattlePlayerSnapshot;
  readonly enemies: readonly BattleEnemySnapshot[];
  readonly weapons: readonly BattleWeaponSnapshot[];
  readonly plants: readonly BattlePlantSnapshot[];
  readonly attacks: readonly BattleAttackSnapshot[];
  /** Bounded ground hazards. Positions lock at cast/launch time, so interpolation never drifts them. */
  readonly bossHazards?: readonly BattleBossHazardSnapshot[];
  readonly experienceOrbs: readonly BattleExperienceOrbSnapshot[];
  readonly eliteDrops: readonly BattleEliteDropSnapshot[];
  readonly damageTexts: readonly BattleDamageTextSnapshot[];
  readonly task?: BattleTaskSnapshot;
  readonly pendingModal?: BattleModal;
  readonly result?: BattleResult;
}

/** `throw` stops on the first non-finite value (tests). `report` repairs the state and keeps running (game builds). */
export type BattleNumericGuardMode = "throw" | "report";

export interface BattleSnapshotOptions {
  /** Interpolate moving entities between the previous and current fixed step for smooth rendering. */
  readonly interpolate?: boolean;
}

export interface BattleEngineOptions {
  readonly seed: number;
  readonly numericGuard?: BattleNumericGuardMode;
  readonly onNumericFault?: (description: string) => void;
  readonly autoPlay?: boolean;
  readonly autoMovement?: boolean;
  readonly skillLoadout?: readonly [string, string];
  readonly initialCurrentHp?: number;
  readonly talentLevels?: Readonly<Record<string, number>>;
}

export interface BattlePoolStatistics {
  readonly enemies: { readonly active: number; readonly available: number; readonly created: number };
  readonly attacks: { readonly active: number; readonly available: number; readonly created: number };
  readonly plants: { readonly active: number; readonly available: number; readonly created: number };
  readonly experienceOrbs: { readonly active: number; readonly available: number; readonly created: number };
  readonly damageTexts: { readonly active: number; readonly available: number; readonly created: number };
  readonly bossHazards: { readonly active: number; readonly available: number; readonly created: number };
}

export interface BattleTaskStatistics {
  readonly completedTaskIds: readonly string[];
  readonly timedOutTaskIds: readonly string[];
}
