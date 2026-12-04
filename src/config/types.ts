export type DeepReadonly<Value> = Value extends readonly (infer Item)[]
  ? readonly DeepReadonly<Item>[]
  : Value extends object
    ? { readonly [Key in keyof Value]: DeepReadonly<Value[Key]> }
    : Value;

export interface GameConfig {
  automatedRunSafetyLimitSec: number;
  finalBossSpawnSec: number;
  winCondition: string;
  playerBaseStats: {
    maxHp: number;
    maxHpPerLevel: number;
    moveSpeedPxPerSec: number;
    moveSpeedBasePct: number;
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
    segments: readonly {
      minLevel: number;
      maxLevel?: number;
      levelOffset: number;
      constant: number;
      levelLinear: number;
      levelQuadratic: number;
    }[];
  };
  presentation: PresentationConfig;
}

export interface QualityPresetConfig {
  maxDevicePixelRatio: number;
  particleBudget: number;
  ambientParticles: boolean;
}

export interface PresentationConfig {
  feedback: {
    playerHitCueMinIntervalSec: number;
    vibrationMinIntervalSec: number;
  };
  runtimeGuard: {
    maxConsecutiveFrameErrors: number;
    maxLoggedErrors: number;
  };
  quality: {
    high: QualityPresetConfig;
    low: QualityPresetConfig;
  };
}

export interface WavePhase {
  id: string;
  startSec: number;
  endSec?: number;
  enemySpawnIntervalSec?: number;
  enemyTypeIds?: readonly string[];
  enemySpawnWeights?: Readonly<Partial<Record<string, number>>>;
  features?: readonly string[];
  enemyDensityMultiplier?: number;
  eliteSpawnIntervalSec?: number;
  eliteFirstSpawnSec?: number;
  eliteSpawnCount?: number;
  eliteGuaranteedDropChoice?: readonly string[];
  eliteGuaranteedDropCount?: number;
  finalBossSpawnSec?: number;
  bossAttackWarning?: string;
  /** Periodic reinforcement waves while the final Boss fight is running (V1.1). */
  bossWaves?: BossWavesConfig;
}

export interface BossWavesConfig {
  /** Delay after the phase start before the first wave. */
  firstDelaySec: number;
  intervalSec: number;
  /** Wave interval once the Boss has entered phase two. */
  phaseTwoIntervalSec: number;
  /** Number of nests that open at once; each picks a different nest near the player. */
  riftCount: number;
  packSize: { minimum: number; maximum: number };
  enemyTypeIds: readonly string[];
  enemySpawnWeights: Readonly<Partial<Record<string, number>>>;
  eliteFirstDelaySec: number;
  eliteIntervalSec: number;
  eliteSpawnCount: number;
}

export interface SelfDestructEnemyConfig {
  triggerRadiusPx: number;
  fuseSeconds: number;
  blastRadiusPx: number;
  enemyBaseDamage: number;
  bossDamagePct: number;
  playerMaxHpDamagePct: number;
  playerMinTrueDamagePctOfMaxHp: number;
  explosionVisualDurationSec: number;
  primedMoveSpeedMultiplier: number;
  countdownFontPx: number;
  warningFillAlphaPct: number;
  warningRingWidthPx: number;
  explosionRingWidthPx: number;
  flashCyclesPerSecond: number;
  flashMinimumAlphaPct: number;
  flashAlphaVariationPct: number;
  warningRingCollapseRatio: number;
  warningColor: string;
  explosionColor: string;
}

export interface BattleEnemyTypeConfig {
  id: string;
  kind: string;
  health: number;
  moveSpeedPxPerSec: number;
  collisionDamage: number;
  attackIntervalSec: number;
  attackRangePx: number;
  radiusPx: number;
  experienceDrop: number;
  goldDrop: number;
  projectileSpeedPxPerSec?: number;
  selfDestruct?: boolean;
}

export interface ArenaObstacleConfig {
  x: number;
  y: number;
  radiusPx: number;
}

export interface ArenaSpawnPointConfig {
  id: string;
  x: number;
  y: number;
}

export interface ArenaTerrainGroupConfig {
  id: string;
  kind: string;
  x: number;
  y: number;
  rotationRad: number;
  obstacleIndices: readonly number[];
}

export interface ArenaLandmarkConfig {
  id: string;
  kind: string;
  x: number;
  y: number;
  rotationRad: number;
  sizePx: number;
}

export interface MonsterHealthGrowthConfig {
  linearPerMinute: number;
  quadraticPerMinuteSquared: number;
  maximumMultiplier: number;
}

export interface MonsterLinearGrowthConfig {
  linearPerMinute: number;
  maximumMultiplier: number;
}

export interface ExperienceOrbMergeConfig {
  mergeSearchRadiusPx: number;
  visualRadiusBasePx: number;
  visualRadiusGainPerSqrtValue: number;
  visualRadiusMaximumPx: number;
  visualAlphaBasePct: number;
  visualAlphaGainPerSqrtValue: number;
  visualAlphaMaximumPct: number;
}

export interface AncientRoadConfig {
  widthPx: number;
  slabLengthPx: number;
  seamWidthPx: number;
  baseAlphaPct: number;
  seamAlphaPct: number;
  crackCountPerRoad: number;
  crackLengthPx: number;
  crackWidthPx: number;
  crackBendRatio: number;
  crackEndRatio: number;
  baseColor: string;
  seamColor: string;
  crackColor: string;
}

export interface ArenaTerrainConfig {
  tileSizePx: number;
  slabsPerAxis: number;
  seamWidthPx: number;
  gravelCount: number;
  crackCount: number;
  mossPatchCount: number;
  slabInsetPx: number;
  slabEdgeVariationPx: number;
  gravelRadiusPx: { minimum: number; maximum: number };
  gravelAlphaPct: number;
  crackLengthPx: { minimum: number; maximum: number };
  crackWidthPx: number;
  mossRadiusPx: { minimum: number; maximum: number };
  slabShadeAlphaPct: number;
  patternSeed: number;
  baseColor: string;
  seamColor: string;
  stoneColor: string;
  gravelColor: string;
  crackColor: string;
  mossColor: string;
  pillarTopColor: string;
  pillarSideColor: string;
  pillarDarkSideColor: string;
  pillarEdgeColor: string;
  spawnNestColor: string;
  spawnNestRadiusPx: number;
  spawnNestCoreRadiusPx: number;
  spawnNestIdleAlphaPct: number;
  spawnNestActiveAlphaPct: number;
  spawnNestMinimumActiveAlphaRatio: number;
  spawnNestHeightRatio: number;
  spawnNestPulseCyclesPerSecond: number;
  spawnNestRuneRotationRadPerSec: number;
  wallTopColor: string;
  wallFaceColor: string;
  wallSeamColor: string;
  wallEdgeColor: string;
  rockColor: string;
  rockHighlightColor: string;
  rootShadowColor: string;
  deadwoodColor: string;
  landmarkColor: string;
  landmarkDetailColor: string;
  deadwoodBranchCount: number;
  deadwoodBranchLengthPx: number;
  deadwoodBranchWidthPx: number;
  wallBrickHeightPx: number;
  wallBrickWidthPx: number;
  wallOutlineWidthPx: number;
}

export interface SpawnRiftsConfig {
  normalWarningSec: number;
  eliteBossWarningSec: number;
  normalRadiusPx: number;
  eliteRadiusPx: number;
  bossRadiusPx: number;
}

export interface ArenaVisualsConfig {
  boundaryWidthPx: number;
  voidStripeSpacingPx: number;
  voidStripeWidthPx: number;
  voidStripeAlphaPct: number;
  centerSigilRadiusPx: number;
  cornerRuneSizePx: number;
  cornerInsetPx: number;
  pillarShadowOffsetPx: number;
  pillarFacetCount: number;
  wallSpriteSizePx: number;
  deadwoodSpriteSizePx: number;
  matteTerrainAlphaPct: number;
  looseRockSizeRatio: number;
  spawnRiftMinScaleRatio: number;
  spawnRiftInnerRadiusRatio: number;
  spawnRiftRuneCount: number;
  spawnRiftRuneRotationRadPerSec: number;
  spawnRiftRuneInnerRadiusRatio: number;
  spawnRiftRuneMiddleRadiusRatio: number;
  spawnRiftRuneOuterRadiusRatio: number;
  spawnRiftRuneWidthRatio: number;
  spawnRiftRingLineWidthPx: number;
  spawnRiftRuneLineWidthPx: number;
  terrain: ArenaTerrainConfig;
  ancientRoad: AncientRoadConfig;
}

export interface WavesSimulationConfig {
  stepSeconds: number;
  maxFrameDeltaSeconds: number;
  arenaWidthPx: number;
  arenaHeightPx: number;
  gridCellSizePx: number;
  weaponTargetQueryRadiusPx: number;
  playerRadiusPx: number;
  projectileRadiusPx: number;
  attackVisualLifetimeSec: number;
  pulseVisualAfterglowSec: number;
  swordVisualLifetimeSec: number;
  meteorWarningSec: number;
  meteorImpactVisualSec: number;
  crystalRadiusPx: number;
  damageTextLifetimeSec: number;
  secondsPerMinute: number;
  viewportWidthPx: number;
  viewportHeightPx: number;
  maxAliveEnemies: number;
  playerContactInvulnerabilitySec: number;
  enemyPackSize: { minimum: number; maximum: number };
  enemyPackRadiusPx: number;
  spawnRifts: SpawnRiftsConfig;
  arenaSpawnPoints: readonly ArenaSpawnPointConfig[];
  spawnPointKeepoutRadiusPx: number;
  monsterHealthGrowth: MonsterHealthGrowthConfig;
  monsterDamageGrowth: MonsterLinearGrowthConfig;
  monsterMoveSpeedGrowth: MonsterLinearGrowthConfig;
  selfDestruct: SelfDestructEnemyConfig;
  maxActiveExperienceOrbs: number;
  maxActiveDamageTexts: number;
  experienceOrbMerge: ExperienceOrbMergeConfig;
  spawnPositionAttempts: number;
  spawnFallbackDirectionCount: number;
  spawnFallbackGridSpacingPx: number;
  obstacleResolutionPasses: number;
  obstacleCollisionSkinPx: number;
  arenaObstacles: readonly ArenaObstacleConfig[];
  arenaTerrainGroups: readonly ArenaTerrainGroupConfig[];
  arenaLandmarks: readonly ArenaLandmarkConfig[];
  arenaVisuals: ArenaVisualsConfig;
  spawnDistanceFromPlayerPx: { minimum: number; maximum: number };
  movementDirectionChangeSec: number;
  autoEvadeDistancePx: number;
  autoBomberEvadeDistancePx: number;
  autoProjectileEvadeDistancePx: number;
  autoPickupChaseDistancePx: number;
  autoPickupThreatDistancePx: number;
  autoOrbitRadiusPx: number;
  autoOrbitCorrectionGain: number;
  autoTaskZoneStopRatio: number;
  lowHealthRatioForHealingPriority: number;
  plantRingRadiusFractionOfAttackRange: number;
  bossEngagementDistancePx: number;
  poolCapacity: {
    enemies: number;
    attacks: number;
    plants: number;
    experienceOrbs: number;
    damageTexts: number;
  };
}

export interface WavesBossConfig {
  id: string;
  health: number;
  moveSpeedPxPerSec: number;
  collisionDamage: number;
  attackIntervalSec: number;
  attackRangePx: number;
  radiusPx: number;
  experienceDrop: number;
  goldDrop: number;
  spawnDistanceFromPlayerPx: number;
  redAreaAttack: {
    damage: number;
    radiusPx: number;
    warningDurationSec: number;
    intervalSec: number;
  };
  phaseTwo: BossPhaseTwoConfig;
  skills: BossSkillsConfig;
  /** Extra damage reduction the Boss itself has, added to the arrival aura (V1.1). */
  damageReductionPct: number;
  /** Applied to every enemy alive when the Boss appears and to every enemy spawned afterwards (V1.1). */
  arrivalAura: {
    enemyHealthBonusPct: number;
    enemyDamageReductionPct: number;
  };
}

export interface BossSkillsConfig {
  globalCooldownSec: { phaseOne: number; phaseTwo: number };
  maxActiveHazards: number;
  cueMinIntervalSec: number;
  fissure: {
    intervalSec: number; warningSec: number; crossRotationDeg: number; lengthPx: number; widthPx: number;
    directionAnglesDeg: readonly number[]; damage: number; followupDelaySec: number;
    followupWarningSec: number; followupRotationDeg: number;
  };
  meteor: {
    intervalSec: number; count: number; launchIntervalSec: number; warningSec: number;
    radiusPx: number; damage: number; poolDurationSec: number; poolTickSec: number; poolDamage: number;
  };
  collapse: {
    intervalSec: number; warningSec: number; pullSpeedPxPerSec: number;
    radiusPx: number; safeRadiusPx: number; damage: number;
  };
  audio: {
    fissureFrequencyHz: number; fissureDurationSec: number;
    meteorFrequencyHz: number; meteorDurationSec: number;
    collapseLowFrequencyHz: number; collapseHighFrequencyHz: number;
    collapseLowDurationSec: number; collapseHighDurationSec: number;
  };
  visuals: {
    impactDurationSec: number; warningAlpha: number; impactAlpha: number; poolAlpha: number;
    fissureCoreAlpha: number; meteorOutlineAlpha: number; lavaPoolOutlineAlpha: number;
    collapseBoundaryAlpha: number; impactFadeRatio: number;
    meteorDropHeightPx: number; meteorSpriteRadiusPx: number; meteorTailLengthPx: number;
    lineWidthPx: number; runeCount: number; impactParticleCount: number;
    fissureWarningAlphaBase: number; fissureWarningAlphaGain: number; fissureCoreRadiusRatio: number;
    meteorWarningAlphaGain: number; meteorWarningRingMinRatio: number;
    meteorWarningRingProgressRatio: number; meteorImpactRingMinRatio: number;
    lavaPoolInnerRingRatio: number; collapseWarningAlphaBase: number; collapseWarningAlphaGain: number;
    particleSpeedMinimumPxPerSec: number; particleSpeedMaximumPxPerSec: number;
    particleLifeMinimumSec: number; particleLifeMaximumSec: number;
    particleSizeMinimumPx: number; particleSizeMaximumPx: number;
    particleGravityPxPerSecSquared: number; particleDragPct: number; particleSpawnRadiusPct: number;
  };
}

export interface BossPhaseTwoConfig {
  triggerHealthPct: number;
  transitionSec: number;
  moveSpeedMultiplier: number;
  redAreaIntervalMultiplier: number;
  ringBarrage: {
    firstDelaySec: number;
    intervalSec: number;
    projectileCount: number;
    volleyRotationRatio: number;
    projectileSpeedPxPerSec: number;
    rangePx: number;
    damage: number;
  };
  charge: {
    firstDelaySec: number;
    intervalSec: number;
    windupSec: number;
    distancePx: number;
    speedPxPerSec: number;
    damage: number;
  };
}

export interface WavesRewardsConfig {
  goldPerSurvivalMinute: number;
  goldPerTaskCompletion: number;
  clearBonusGold: number;
  eliteHealingPctOfMaxHp: number;
}

export interface WavesConfig {
  simulation: WavesSimulationConfig;
  enemyTypes: readonly BattleEnemyTypeConfig[];
  boss: WavesBossConfig;
  rewards: WavesRewardsConfig;
  phases: readonly WavePhase[];
}

export interface WeaponDefinition {
  id: string;
  name: string;
  startsAtLevel?: number;
  mechanic: string;
  baseDamage: number;
  attackIntervalSec?: number;
  projectileSpeedPxPerSec?: number;
  projectileRadiusPx?: number;
  maxRangePx?: number;
  explosionVisualDurationSec?: number;
  fireballVisual?: {
    trailLengthProjectileRadiusRatio: number;
    trailOuterWidthProjectileRadiusRatio: number;
    trailInnerWidthProjectileRadiusRatio: number;
    trailOuterAlpha: number;
    trailInnerAlpha: number;
    projectileSpriteScale: number;
    explosionFillAlpha: number;
    explosionMinimumRadiusRatio: number;
    explosionOuterRingWidthPx: number;
    explosionInnerRingWidthPx: number;
    explosionInnerRadiusRatio: number;
    spriteColor: string;
    spriteCoreColor: string;
    spriteDetailColor: string;
    trailOuterColor: string;
    trailInnerColor: string;
    explosionFillColor: string;
    explosionOuterColor: string;
    explosionInnerColor: string;
  };
  attackMode?: string;
  knockbackOnCollision?: boolean;
  initialOrbCount?: number;
  beamDurationSec?: number;
  damageTickIntervalSec?: number;
  slashArcDeg?: number;
  swordVisual?: {
    fillColor: string;
    innerFillColor: string;
    outerBladeColor: string;
    innerBladeColor: string;
    fillAlphaPct: number;
    innerFillAlphaPct: number;
    innerRadiusRatio: number;
    outerBladeAlphaPct: number;
    outerBladeWidthRatio: number;
    innerBladeAlphaPct: number;
    innerBladeRadiusRatio: number;
    innerBladeWidthRatio: number;
    sweepDurationRatio: number;
    bladeStartRatio: number;
    bladeWidthRatio: number;
    bladeTipWidthRatio: number;
    bladeSpineWidthRatio: number;
    guardWidthRatio: number;
    guardThicknessRatio: number;
    handleLengthRatio: number;
    handleWidthRatio: number;
    pommelRadiusRatio: number;
    bladeColor: string;
    bladeEdgeColor: string;
    bladeSpineColor: string;
    guardColor: string;
    handleColor: string;
    pommelColor: string;
    trailColor: string;
    trailAlphaPct: number;
    trailMaximumWidthRatio: number;
  };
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
    weaponWeightBonusAtMaxLuckPct: number;
    ownedWeaponWeightMultiplier: number;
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
    maxLuck: number;
    cardStopThresholds: {
      b_crit: number;
      b_spd: number;
      b_luck: number;
    };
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
  lifestealPct?: number;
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
  maxLevel?: number;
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
    /** Older schema versions that are migrated instead of reset. */
    migratableSchemaVersions: readonly number[];
    defaultValue: {
      schemaVersion: number;
      gold: number;
      talents: {
        t_hp: number;
        t_atk: number;
        t_spd: number;
        t_pickup: number;
        t_luck: number;
        t_lifesteal: number;
      };
      bestSurvivalSec: number;
      totalClears: number;
      settings: {
        sfx: boolean;
        vibrate: boolean;
        quality: string;
        screenShake: boolean;
        damageNumbers: boolean;
        joystickMode: string;
      };
    };
  };
  saveCode: {
    prefix: string;
    maxLength: number;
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
