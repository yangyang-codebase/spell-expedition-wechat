export type DeepReadonly<Value> = Value extends readonly (infer Item)[]
  ? readonly DeepReadonly<Item>[]
  : Value extends object
    ? { readonly [Key in keyof Value]: DeepReadonly<Value[Key]> }
    : Value;

export interface GameConfig {
  runDurationSec: number;
  finalBossSpawnSec: number;
  winCondition: string;
  playerBaseStats: {
    maxHp: number;
    maxHpPerLevel: number;
    moveSpeedPxPerSec: number;
    moveSpeedBonusCapPct: number;
    maxMoveSpeedPxPerSec: number;
    critRatePct: number;
    critOvercapConversion: string;
    critDamagePct: number;
    pickupRadiusPx: number;
    luck: number;
  };
  nextLevelExperience: {
    rounding: string;
    constant: number;
    levelLinear: number;
    levelQuadratic: number;
  };
}

export interface WavePhase {
  id: string;
  startSec: number;
  endSec: number;
  features?: readonly string[];
  enemyDensityMultiplier?: number;
  eliteSpawnIntervalSec?: number;
  eliteGuaranteedDropChoice?: readonly string[];
  eliteGuaranteedDropCount?: number;
  finalBossSpawnSec?: number;
  bossAttackWarning?: string;
}

export interface WavesConfig {
  phases: readonly WavePhase[];
}

export interface WeaponDefinition {
  id: string;
  name: string;
  startsAtLevel?: number;
  mechanic: string;
  baseDamage: number;
  attackIntervalSec?: number;
  attackMode?: string;
  knockbackOnCollision?: boolean;
  initialOrbCount?: number;
  beamDurationSec?: number;
  damageTickIntervalSec?: number;
  size: {
    kind: string;
    basePx: number;
    orbitDistancePx?: number;
    length?: string;
  };
  visual: string;
}

export interface WeaponsConfig {
  initialWeaponId: string;
  upgradePoolWeaponIds: readonly string[];
  levelCap: number;
  growth: {
    damageMultiplierPerLevel: number;
    areaMultiplierPerLevel: number;
    radiusMultiplierBase: number;
    radiusExponentPerLevel: number;
  };
  maxLevelBehavior: string;
  weapons: readonly WeaponDefinition[];
}

export interface RarityWeights {
  common: number;
  rare: number;
  epic: number;
  legendary: number;
}

export interface BuffDefinition {
  id: string;
  name: string;
  valueUnit: string;
  rarityValues: RarityWeights;
  rule: string;
}

export interface BuffsConfig {
  cardSelection: {
    weaponWeightPct: number;
    buffWeightPct: number;
    offerChoiceCount: number;
    maxWeaponCardsPerOffer: number;
    weaponGuaranteedByPlayerLevel: number;
    pityAfterConsecutiveMisses: number;
    pityForcesWeaponOnNextOffer: boolean;
    whenAllWeaponsAreMaxed: string;
  };
  rarityBaseWeightsPct: RarityWeights;
  luckRarityFormula: {
    luckDivisor: number;
    common: { base: number; luckCoefficient: number; minimum: number };
    rare: { base: number; luckCoefficient: number };
    epic: { base: number; luckCoefficient: number };
    legendary: { base: number; luckCoefficient: number };
    normalization: string;
  };
  limits: {
    attackSpeedBonusCapPct: number;
    attackSpeedOverflowDestination: string;
    attackSpeedOverflowDamageFormula: string;
    critRateCapPct: number;
    critRateOverflowConversion: string;
    moveSpeedBonusCapPct: number;
    cooldownReductionCapPct: number;
    minimumActiveSkillCooldownSec: number;
  };
  buffs: readonly BuffDefinition[];
}

export interface SkillDefinition {
  id: string;
  name: string;
  durationSec: number;
  effectsPerPlayerLevelPct?: {
    attackSpeed: number;
    damage: number;
    critRate: number;
    critDamage: number;
    moveSpeed: number;
  };
  bounds?: {
    attackSpeedBonusCapPct: number;
    attackSpeedOverflowDestination: string;
        attackSpeedOverflowDamageFormula: string;
    moveSpeedBonusCapPct: number;
    critRateCapPct: number;
    critRateOverflowConversion: string;
  };
  damageReductionPct?: number;
  lifestealPctPerPlayerLevel?: number;
  maxHpBonusPctPerPlayerLevel?: number;
  reflection?: {
    layersPerWeaponHit: number;
    damagePctOfCurrentMaxHpPerLayer: number;
    maxLayers: number;
    layerTriggerCooldownSec: number;
    clearsOnEnd: boolean;
    lifestealOnlyFromDirectWeaponDamage: boolean;
    reflectionTriggersLifesteal: boolean;
    bossDamagePct: number;
    normalAndEliteDamagePct: number;
  };
  maxHpBonusPct?: number;
  experienceMagnetOnActivation?: boolean;
  experienceGainMultiplierPct?: number;
  carnivorousPlant?: {
    spawnCountFormula: string;
    damagePctOfCurrentMaxHpPerPlayerLevel: number;
    lifestealPct: number;
    lifestealRecipient: string;
    lifetimeSec: number;
    invincible: boolean;
    attackRangePx: number;
    attackIntervalSec: number;
    maxRenderedEntities: number;
    entityCountAboveLevelLimit: number;
    aboveEntityLimitDamageMultiplier: string;
    aboveEntityLimitRadiusMultiplier: {
      formula: string;
      maximum: number;
      base: number;
      perPlayerLevelAboveEntityLimit: number;
    };
    maxHealingPctOfCurrentMaxHpPerSecond: number;
    normalAndEliteDamagePct: number;
    bossDamagePct: number;
  };
}

export interface SkillsConfig {
  selection: {
    unlockLevels: readonly number[];
    firstSelectionChoices: number;
    secondSelectionChoices: number;
    maxSkillsPerRun: number;
    activationMode: string;
  };
  cooldown: {
    baseSec: number;
    startsAfterSkillDurationEnds: boolean;
    cooldownReductionCapPct: number;
    minimumSec: number;
  };
  healthScaling: {
    maxHpFormula: string;
    preserveCurrentHpRatioOnStateChange: boolean;
    rounding: string;
    minimumCurrentHp: number;
    combineBonusesByAddition: boolean;
  };
  skills: readonly SkillDefinition[];
}

export interface TaskDefinition {
  id: string;
  name: string;
  kind: string;
  radiusPx?: number;
  requiredStandingSec?: number;
  progressPausesWhenLeaving?: boolean;
  timeoutSec: number;
  crystalHealth?: {
    baseHpPerRoundSquared: number;
    formula: string;
  };
  requiredKills?: {
    baseKills: number;
    killsPerRound: number;
    formula: string;
  };
}

export interface TasksConfig {
  rounds: number;
  refreshTimesSec: readonly number[];
  spawnDistanceFromPlayerPx: { minimum: number; maximum: number };
  tasks: readonly TaskDefinition[];
  rewards: {
    guaranteedDarkGoldChest: boolean;
    chestChoiceCount: number;
    chestChoiceGuarantee: string;
    healPct: number;
    temporaryLuckBonus: number;
    extraMetaGold: boolean;
    timeoutPenalty: string;
    edgeDirectionArrow: boolean;
  };
}

export interface TalentDefinition {
  id: string;
  name: string;
  bonusPerLevel: number;
  valueUnit: string;
}

export interface TalentsConfig {
  levelCap: number;
  upgradeCostGoldPerLevel: readonly number[];
  upgradeCostsAreReferenceValues: boolean;
  talents: readonly TalentDefinition[];
  save: {
    storageKey: string;
    schemaVersion: number;
    defaultValue: {
      schemaVersion: number;
      gold: number;
      talents: {
        t_hp: number;
        t_atk: number;
        t_spd: number;
        t_pickup: number;
        t_luck: number;
      };
      bestSurvivalSec: number;
      totalClears: number;
      settings: { sfx: boolean; vibrate: boolean };
    };
  };
}

export interface ConfigBundle {
  game: GameConfig;
  waves: WavesConfig;
  weapons: WeaponsConfig;
  buffs: BuffsConfig;
  skills: SkillsConfig;
  tasks: TasksConfig;
  talents: TalentsConfig;
}

export type ReadonlyConfigBundle = DeepReadonly<ConfigBundle>;
