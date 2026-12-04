import { tasks as tasksConfig, waves } from "../../config";
import { FixedTimestepClock, ObjectPool, SeededRng, SpatialHashGrid } from "../engine";
import { ExperienceProgression, UpgradeDraft, type UpgradeCard } from "../progression";
import {
  PlayerStatsState,
  type BuffStack,
  type PlayerStatsInput,
} from "../stats";
import { SkillController, type SkillEvent, type SkillId, type TargetKind } from "../skills";
import {
  WeaponCombatSystem,
  WeaponInventory,
  type ArenaBounds,
  type CombatTarget,
  type WeaponAttackKind,
  type WeaponDamageEvent,
} from "../weapons";
import type { Vector2, WeaponCast } from "../weapons/WeaponCombatSystem";
import type {
  BattleAttackSnapshot,
  BattleBossStateSnapshot,
  BattleBossHazardSnapshot,
  BattleDamageTextSource,
  BattleDamageSource,
  BattleDamageTextSnapshot,
  BattleEliteDropSnapshot,
  BattleEnemySnapshot,
  BattleEngineOptions,
  BattleModal,
  BattleOutcome,
  BattlePoolStatistics,
  BattlePlayerDamageSource,
  BattlePlantSnapshot,
  BattleSpawnPointSnapshot,
  BattleResult,
  BattleNumericGuardMode,
  BattleSnapshot,
  BattleSnapshotOptions,
  BattleTaskStatistics,
  BattleTaskSnapshot,
} from "./BattleTypes";

interface EnemyEntity {
  id: string;
  typeId: string;
  kind: "normal" | "elite" | "boss";
  x: number;
  y: number;
  radius: number;
  health: number;
  maxHealth: number;
  healthMultiplier: number;
  moveSpeed: number;
  collisionDamage: number;
  attackInterval: number;
  attackRange: number;
  projectileSpeed: number;
  attackCooldown: number;
  contactCooldown: number;
  experienceDrop: number;
  goldDrop: number;
  redAreaDamage: number;
  redAreaRadius: number;
  redAreaWarningDuration: number;
  redAreaInterval: number;
  redAreaCooldown: number;
  warningRemaining: number;
  warningX: number;
  warningY: number;
  bossGlobalCooldown: number;
  fissureCooldown: number;
  fissureFollowupRemaining: number;
  meteorCooldown: number;
  meteorShotsRemaining: number;
  meteorLaunchCooldown: number;
  collapseCooldown: number;
  bossSpawnTime: number;
  canSelfDestruct: boolean;
  selfDestructAt: number | undefined;
  prevX: number;
  prevY: number;
  interpStep: number;
  /** 0 for non-Boss enemies. */
  bossPhase: 0 | 1 | 2;
  phaseTransitionRemaining: number;
  barrageCooldown: number;
  barrageVolley: number;
  chargeState: "idle" | "windup" | "dashing";
  chargeCooldown: number;
  chargeWindupRemaining: number;
  chargeFromX: number;
  chargeFromY: number;
  chargeToX: number;
  chargeToY: number;
  chargeHitApplied: boolean;
  /** Multiplier on damage this enemy receives; below 1 after the Boss arrival aura (V1.1). */
  incomingDamageMultiplier: number;
}

interface AttackEntity {
  id: string;
  kind: BattleAttackSnapshot["kind"];
  x: number;
  y: number;
  originX: number;
  originY: number;
  targetX: number;
  targetY: number;
  vx: number;
  vy: number;
  radius: number;
  remaining: number;
  duration: number;
  visualStartedAt: number | undefined;
  resolved: boolean;
  targetId: string;
  sourceId: string;
  damage: number;
  weaponId: string;
  attackKind: WeaponAttackKind | undefined;
  critical: boolean;
  projectileRadius: number;
  prevX: number;
  prevY: number;
  interpStep: number;
  enemyAttackKind: "projectile" | "boss_barrage";
}

interface PlantEntity {
  id: string;
  x: number;
  y: number;
  radius: number;
  radiusMultiplier: number;
  damagePerHit: number;
  attackRange: number;
  attackInterval: number;
  attackCooldown: number;
  remaining: number;
}

interface ExperienceOrbEntity {
  id: string;
  x: number;
  y: number;
  radius: number;
  value: number;
  kind: "experience" | BattleEliteDropSnapshot["kind"];
}

interface DamageTextEntity {
  id: string;
  x: number;
  y: number;
  radius: number;
  damage: number;
  source: BattleDamageTextSource;
  critical: boolean;
  remaining: number;
}

interface BossHazardEntity {
  id: string;
  sourceId: string;
  kind: BattleBossHazardSnapshot["kind"];
  phase: BattleBossHazardSnapshot["phase"];
  x: number;
  y: number;
  radius: number;
  rotationDeg: number;
  remaining: number;
  duration: number;
}

interface SpawnRiftEntity {
  id: string;
  spawnPointId: string;
  x: number;
  y: number;
  radius: number;
  type: "normal" | "elite" | "boss";
  remaining: number;
  duration: number;
  spawnCount: number;
  enemyTypeIds: readonly string[];
  enemySpawnWeights?: Readonly<Partial<Record<string, number>>>;
}

interface ActiveTask {
  targetId: string;
  round: number;
  definitionId: string;
  name: string;
  kind: string;
  x: number;
  y: number;
  radius: number;
  remaining: number;
  progress: number;
  requiredProgress: number;
  health: number;
  maxHealth: number;
  kills: number;
  requiredKills: number;
}

type ModalRequest =
  | { readonly kind: "upgrade"; readonly playerLevel: number }
  | { readonly kind: "treasure" }
  | {
      readonly kind: "skill";
      readonly choiceCount: number;
      readonly playerLevel: number;
    };

const PERCENT_DENOMINATOR = 100;
const BOSS_IDLE_STATE = Object.freeze({
  bossPhase: 0 as const,
  phaseTransitionRemaining: 0,
  barrageCooldown: 0,
  barrageVolley: 0,
  chargeState: "idle" as const,
  chargeCooldown: 0,
  chargeWindupRemaining: 0,
  chargeFromX: 0,
  chargeFromY: 0,
  chargeToX: 0,
  chargeToY: 0,
  chargeHitApplied: false,
  bossGlobalCooldown: 0,
  fissureCooldown: 0,
  fissureFollowupRemaining: -1,
  meteorCooldown: 0,
  meteorShotsRemaining: 0,
  meteorLaunchCooldown: 0,
  collapseCooldown: 0,
});

export class BattleEngine {
  private readonly rng: SeededRng;
  private readonly clock = new FixedTimestepClock({
    stepSeconds: waves.simulation.stepSeconds,
    maxFrameDeltaSeconds: waves.simulation.maxFrameDeltaSeconds,
  });
  private readonly playerStats: PlayerStatsState;
  private readonly skillController: SkillController;
  private readonly experience: ExperienceProgression;
  private readonly inventory = new WeaponInventory();
  private readonly upgradeDraft: UpgradeDraft;
  private readonly weaponCombat: WeaponCombatSystem;
  private readonly enemyPool: ObjectPool<EnemyEntity>;
  private readonly attackPool: ObjectPool<AttackEntity>;
  private readonly plantPool: ObjectPool<PlantEntity>;
  private readonly orbPool: ObjectPool<ExperienceOrbEntity>;
  private readonly damageTextPool: ObjectPool<DamageTextEntity>;
  private readonly bossHazardPool: ObjectPool<BossHazardEntity>;
  private readonly spatialGrid = new SpatialHashGrid<EnemyEntity>(waves.simulation.gridCellSizePx);
  private readonly attackGrid = new SpatialHashGrid<AttackEntity>(waves.simulation.gridCellSizePx);
  private readonly plantGrid = new SpatialHashGrid<PlantEntity>(waves.simulation.gridCellSizePx);
  private readonly orbGrid = new SpatialHashGrid<ExperienceOrbEntity>(waves.simulation.gridCellSizePx);
  private readonly damageTextGrid = new SpatialHashGrid<DamageTextEntity>(waves.simulation.gridCellSizePx);
  private readonly activeEnemies: EnemyEntity[] = [];
  private readonly activeAttacks: AttackEntity[] = [];
  private readonly activePlants: PlantEntity[] = [];
  private readonly activeOrbs: ExperienceOrbEntity[] = [];
  private readonly activeDamageTexts: DamageTextEntity[] = [];
  private readonly activeBossHazards: BossHazardEntity[] = [];
  private readonly activeSpawnRifts: SpawnRiftEntity[] = [];
  private readonly modalQueue: ModalRequest[] = [];
  private readonly damageBySource: Record<BattleDamageSource, number> = {
    weapon: 0,
    reflection: 0,
    plant: 0,
  };
  private readonly damageByWeapon: Record<string, number> = {};
  private readonly damageTakenBySource: Record<BattlePlayerDamageSource, number> = {
    collision: 0,
    projectile: 0,
    boss_red_area: 0,
    self_destruct: 0,
    boss_barrage: 0,
    boss_charge: 0,
    boss_fissure: 0,
    boss_meteor: 0,
    boss_lava_pool: 0,
    boss_collapse: 0,
  };
  private readonly arenaBounds: ArenaBounds = {
    left: 0,
    top: 0,
    right: waves.simulation.arenaWidthPx,
    bottom: waves.simulation.arenaHeightPx,
  };
  private readonly autoPlay: boolean;
  private readonly autoMovement: boolean;
  private readonly skillLoadout: readonly [string, string];
  private readonly talentLevels: Readonly<Record<string, number>>;
  private playerX = waves.simulation.arenaWidthPx / 2;
  private playerY = waves.simulation.arenaHeightPx / 2;
  private headingX = 1;
  private headingY = 0;
  private movementX = 0;
  private movementY = 0;
  private movementTimer = 0;
  private orbitDirection = 1;
  private elapsedSeconds = 0;
  private nextEnemySpawnAt = 0;
  private nextTaskIndex = 0;
  private nextEliteSpawnAt = 0;
  private nextBossWaveAt = Number.POSITIVE_INFINITY;
  private nextBossEliteAt = Number.POSITIVE_INFINITY;
  private wavePhaseId = "";
  private viewportWidth: number = waves.simulation.viewportWidthPx;
  private viewportHeight: number = waves.simulation.viewportHeightPx;
  private entitySequence = 0;
  private activeExperienceOrbCount = 0;
  private playerContactInvulnerabilityRemaining = 0;
  private killCount = 0;
  private metaGoldEarned = 0;
  private completedTaskCount = 0;
  private timedOutTaskCount = 0;
  private readonly completedTaskIds: string[] = [];
  private readonly timedOutTaskIds: string[] = [];
  private temporaryLuckBonus = 0;
  private peakVisibleEntityCount = 0;
  private bossRedAreaAttackCount = 0;
  private bossRedAreaHitCount = 0;
  private bossRedAreaMitigatedHitCount = 0;
  private bossKillSeconds: number | undefined;
  private bossPhaseReached = 0;
  private bossAuraActive = false;
  private lavaPoolDamageCooldown = 0;
  private outcome: BattleOutcome = "running";
  private resultValue: BattleResult | undefined;
  private activeTask: ActiveTask | undefined;
  private activeModal: BattleModal | undefined;
  private pausedModal: BattleModal | undefined;
  private activeModalRequest: ModalRequest | undefined;
  private stepIndex = 0;
  private prevPlayerX = this.playerX;
  private prevPlayerY = this.playerY;
  private lastFinitePlayerX = this.playerX;
  private lastFinitePlayerY = this.playerY;
  private lastFinitePlayerHp = 0;
  private numericFaultCountValue = 0;
  private readonly numericGuard: BattleNumericGuardMode;
  private readonly onNumericFault: ((description: string) => void) | undefined;

  constructor(options: BattleEngineOptions) {
    this.rng = new SeededRng(options.seed);
    this.numericGuard = options.numericGuard ?? "throw";
    this.onNumericFault = options.onNumericFault;
    this.autoPlay = options.autoPlay ?? false;
    this.autoMovement = options.autoMovement ?? this.autoPlay;
    this.skillLoadout = options.skillLoadout ?? ["s_demon", "s_life"];
    this.talentLevels = options.talentLevels ?? {};
    this.experience = new ExperienceProgression(1);
    this.playerStats = new PlayerStatsState(
      { playerLevel: 1, talentLevels: this.talentLevels },
      options.initialCurrentHp,
    );
    this.skillController = new SkillController(this.playerStats);
    this.upgradeDraft = new UpgradeDraft(this.inventory, this.rng);
    this.weaponCombat = new WeaponCombatSystem(this.inventory, this.rng);
    this.enemyPool = new ObjectPool(createEnemy, {
      initialCapacity: waves.simulation.poolCapacity.enemies,
    });
    this.attackPool = new ObjectPool(createAttack, {
      initialCapacity: waves.simulation.poolCapacity.attacks,
    });
    this.plantPool = new ObjectPool(createPlant, {
      initialCapacity: waves.simulation.poolCapacity.plants,
    });
    this.orbPool = new ObjectPool(createOrb, {
      initialCapacity: waves.simulation.poolCapacity.experienceOrbs,
    });
    this.damageTextPool = new ObjectPool(createDamageText, {
      initialCapacity: waves.simulation.poolCapacity.damageTexts,
    });
    this.bossHazardPool = new ObjectPool(createBossHazard, {
      initialCapacity: waves.boss.skills.maxActiveHazards,
    });
    this.lastFinitePlayerHp = this.playerStats.currentHp;
    if (this.playerStats.currentHp === 0) {
      this.finish("defeat");
    }
  }

  /** Number of non-finite states repaired in `numericGuard: "report"` mode. */
  get numericFaultCount(): number {
    return this.numericFaultCountValue;
  }

  /** Fraction of the next fixed step already accumulated; used for render interpolation. */
  get interpolationAlpha(): number {
    return clamp(this.clock.interpolationAlpha, 0, 1);
  }

  setViewportHeight(logicalHeight: number): void {
    if (Number.isFinite(logicalHeight) && logicalHeight > 0) this.viewportHeight = logicalHeight;
  }

  setViewportSize(logicalWidth: number, logicalHeight: number): void {
    if (Number.isFinite(logicalWidth) && logicalWidth > 0) this.viewportWidth = logicalWidth;
    this.setViewportHeight(logicalHeight);
  }

  get elapsed(): number {
    return this.elapsedSeconds;
  }

  get currentOutcome(): BattleOutcome {
    return this.outcome;
  }

  get result(): BattleResult | undefined {
    return this.resultValue;
  }

  getPoolStatistics(): BattlePoolStatistics {
    return Object.freeze({
      enemies: Object.freeze({
        active: this.enemyPool.activeCount,
        available: this.enemyPool.availableCount,
        created: this.enemyPool.totalCreatedCount,
      }),
      attacks: Object.freeze({
        active: this.attackPool.activeCount,
        available: this.attackPool.availableCount,
        created: this.attackPool.totalCreatedCount,
      }),
      plants: Object.freeze({
        active: this.plantPool.activeCount,
        available: this.plantPool.availableCount,
        created: this.plantPool.totalCreatedCount,
      }),
      experienceOrbs: Object.freeze({
        active: this.orbPool.activeCount,
        available: this.orbPool.availableCount,
        created: this.orbPool.totalCreatedCount,
      }),
      damageTexts: Object.freeze({
        active: this.damageTextPool.activeCount,
        available: this.damageTextPool.availableCount,
        created: this.damageTextPool.totalCreatedCount,
      }),
      bossHazards: Object.freeze({
        active: this.bossHazardPool.activeCount,
        available: this.bossHazardPool.availableCount,
        created: this.bossHazardPool.totalCreatedCount,
      }),
    });
  }

  getTaskStatistics(): BattleTaskStatistics {
    return Object.freeze({
      completedTaskIds: Object.freeze([...this.completedTaskIds]),
      timedOutTaskIds: Object.freeze([...this.timedOutTaskIds]),
    });
  }

  advance(frameDeltaSeconds: number): number {
    if (this.outcome !== "running" || this.clock.isPaused) {
      return 0;
    }
    return this.clock.advance(frameDeltaSeconds, (stepSeconds) => this.step(stepSeconds));
  }

  simulateFor(durationSeconds: number): void {
    if (!Number.isFinite(durationSeconds) || durationSeconds < 0) {
      throw new RangeError("durationSeconds must be a non-negative finite number");
    }
    let remaining = durationSeconds;
    while (remaining > 0 && this.outcome === "running") {
      const frameDelta = Math.min(remaining, this.clock.maxFrameDeltaSeconds);
      this.advance(frameDelta);
      remaining -= frameDelta;
    }
  }

  setMovementDirection(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError("movement direction must contain finite coordinates");
    }
    const length = Math.hypot(x, y);
    this.movementX = length > 0 ? x / length : 0;
    this.movementY = length > 0 ? y / length : 0;
    if (length > 0) {
      this.headingX = this.movementX;
      this.headingY = this.movementY;
    }
  }

  private setAutoMovementDirection(x: number, y: number): void {
    const directionLength = Math.hypot(x, y);
    if (directionLength > 0) {
      x /= directionLength;
      y /= directionLength;
    }
    const centerX = waves.simulation.arenaWidthPx / 2;
    const centerY = waves.simulation.arenaHeightPx / 2;
    const offsetX = this.playerX - centerX;
    const offsetY = this.playerY - centerY;
    const distance = Math.hypot(offsetX, offsetY);
    if (distance > waves.simulation.autoOrbitRadiusPx) {
      const correction = (distance - waves.simulation.autoOrbitRadiusPx) /
        waves.simulation.autoOrbitRadiusPx * waves.simulation.autoOrbitCorrectionGain;
      x -= offsetX / distance * correction;
      y -= offsetY / distance * correction;
    }
    this.setMovementDirection(x, y);
  }

  private getAutoEvadeDirection(nearest: EnemyEntity): Vector2 {
    let directionX = 0;
    let directionY = 0;
    const nearbyEnemies = this.spatialGrid.queryCircle(
      this.playerX,
      this.playerY,
      waves.simulation.autoEvadeDistancePx,
    );
    for (const enemy of nearbyEnemies) {
      const dx = this.playerX - enemy.x;
      const dy = this.playerY - enemy.y;
      const distanceSquaredValue = dx * dx + dy * dy;
      if (distanceSquaredValue === 0) continue;
      directionX += dx / distanceSquaredValue;
      directionY += dy / distanceSquaredValue;
    }
    const nearestAwayX = this.playerX - nearest.x;
    const nearestAwayY = this.playerY - nearest.y;
    if (Math.hypot(directionX, directionY) <= Number.EPSILON ||
      directionX * nearestAwayX + directionY * nearestAwayY < 0) {
      directionX = nearestAwayX;
      directionY = nearestAwayY;
    }

    const edgeAvoidanceDistance = waves.simulation.autoEvadeDistancePx;
    if (this.playerX <= edgeAvoidanceDistance && directionX < 0) directionX = 0;
    if (waves.simulation.arenaWidthPx - this.playerX <= edgeAvoidanceDistance && directionX > 0) {
      directionX = 0;
    }
    if (this.playerY <= edgeAvoidanceDistance && directionY < 0) directionY = 0;
    if (waves.simulation.arenaHeightPx - this.playerY <= edgeAvoidanceDistance && directionY > 0) {
      directionY = 0;
    }

    if (Math.hypot(directionX, directionY) <= Number.EPSILON) {
      return {
        x: waves.simulation.arenaWidthPx / 2 - this.playerX,
        y: waves.simulation.arenaHeightPx / 2 - this.playerY,
      };
    }
    return { x: directionX, y: directionY };
  }

  activateSkill(skillId: SkillId): boolean {
    if (this.outcome !== "running" || this.clock.isPaused) {
      return false;
    }
    const activated = this.skillController.activate(skillId);
    if (activated) {
      this.consumeSkillEvents();
    }
    return activated;
  }

  selectSkill(skillId: SkillId): boolean {
    if (this.activeModal?.type !== "skill_choice") {
      return false;
    }
    const selected = this.skillController.selectSkill(skillId);
    if (!selected) {
      return false;
    }
    this.completeModalRequest();
    return true;
  }

  chooseCard(cardId: string): boolean {
    if (
      this.activeModal?.type !== "upgrade_choice" &&
      this.activeModal?.type !== "treasure_choice"
    ) {
      return false;
    }
    const selection = this.upgradeDraft.selectCard(cardId);
    if (selection.kind === "unavailable") {
      return false;
    }
    this.refreshPlayerStats();
    this.completeModalRequest();
    return true;
  }

  pause(): void {
    if (this.outcome !== "running" || this.activeModal?.type === "pause") {
      return;
    }
    this.pausedModal = this.activeModal;
    this.activeModal = { type: "pause" };
    this.clock.pause();
  }

  resume(): void {
    if (this.activeModal?.type !== "pause" || this.outcome !== "running") {
      return;
    }
    this.activeModal = this.pausedModal;
    this.pausedModal = undefined;
    if (!this.activeModal) {
      this.clock.resume();
      this.showNextModal();
    }
  }

  grantExperience(baseAmount: number): void {
    if (this.outcome !== "running") {
      return;
    }
    const gain = this.experience.gainExperience(
      baseAmount,
      this.playerStats.stats.experienceGainMultiplier,
    );
    if (gain.levelsGained.length === 0) {
      return;
    }

    this.refreshPlayerStats();
    for (const playerLevel of gain.levelsGained) {
      const skillEvent = gain.skillSelectionEvents.find(
        (event) => event.playerLevel === playerLevel,
      );
      if (skillEvent) {
        this.modalQueue.push({
          kind: "skill",
          choiceCount: skillEvent.choiceCount,
          playerLevel,
        });
      }
      this.modalQueue.push({ kind: "upgrade", playerLevel });
    }
    this.showNextModal();
  }

  getSnapshot(options: BattleSnapshotOptions = {}): BattleSnapshot {
    const phase = this.getCurrentPhase();
    const alpha = options.interpolate && this.stepIndex > 0 ? this.interpolationAlpha : 1;
    const step = this.stepIndex;
    const lerpX = (entity: { x: number; prevX: number; interpStep: number }): number =>
      alpha >= 1 || entity.interpStep !== step ? entity.x : entity.prevX + (entity.x - entity.prevX) * alpha;
    const lerpY = (entity: { y: number; prevY: number; interpStep: number }): number =>
      alpha >= 1 || entity.interpStep !== step ? entity.y : entity.prevY + (entity.y - entity.prevY) * alpha;
    const playerPositionX = alpha >= 1 ? this.playerX : this.prevPlayerX + (this.playerX - this.prevPlayerX) * alpha;
    const playerPositionY = alpha >= 1 ? this.playerY : this.prevPlayerY + (this.playerY - this.prevPlayerY) * alpha;
    const player = Object.freeze({
      position: Object.freeze({ x: playerPositionX, y: playerPositionY }),
      heading: Object.freeze({ x: this.headingX, y: this.headingY }),
      currentHp: this.playerStats.currentHp,
      maxHp: this.playerStats.maxHp,
      level: this.experience.currentLevel,
      experience: this.experience.currentExperience,
      experienceToNextLevel: this.experience.experienceToNextLevel,
      stats: Object.freeze({
        ...this.playerStats.stats,
        layers: Object.freeze({
          base: Object.freeze({ ...this.playerStats.stats.layers.base }),
          talents: Object.freeze({ ...this.playerStats.stats.layers.talents }),
          buffs: Object.freeze({ ...this.playerStats.stats.layers.buffs }),
          skills: Object.freeze({ ...this.playerStats.stats.layers.skills }),
        }),
      }),
      skills: Object.freeze(this.skillController.getStatuses().map((status) => Object.freeze(status))),
    });
    const enemies = Object.freeze(this.activeEnemies.map((enemy) => {
      const warning = enemy.kind === "boss" && enemy.warningRemaining > 0
        ? Object.freeze({
            position: Object.freeze({ x: enemy.warningX, y: enemy.warningY }),
            radiusPx: enemy.redAreaRadius,
            secondsRemaining: enemy.warningRemaining,
          })
        : undefined;
      return Object.freeze({
        id: enemy.id,
        kind: enemy.kind,
        typeId: enemy.typeId,
        position: Object.freeze({ x: lerpX(enemy), y: lerpY(enemy) }),
        radiusPx: enemy.radius,
        currentHp: enemy.health,
        maxHp: enemy.maxHealth,
        healthMultiplier: enemy.healthMultiplier,
        ...(enemy.incomingDamageMultiplier < 1
          ? { damageReductionPct: Math.round((1 - enemy.incomingDamageMultiplier) * PERCENT_DENOMINATOR) }
          : {}),
        ...(warning ? { bossWarning: warning } : {}),
        ...(enemy.bossPhase === 0 ? {} : { boss: this.snapshotBossState(enemy) }),
        ...(enemy.selfDestructAt === undefined ? {} : {
          selfDestruct: Object.freeze({
            state: "primed" as const,
            secondsRemaining: Math.max(0, enemy.selfDestructAt - this.elapsedSeconds),
            durationSeconds: waves.simulation.selfDestruct.fuseSeconds,
            blastRadiusPx: waves.simulation.selfDestruct.blastRadiusPx,
          }),
        }),
      }) as BattleEnemySnapshot;
    }));
    const weapons = Object.freeze(this.inventory.weapons.map((weapon) => {
      const stats = this.inventory.getWeaponStats(weapon.weaponId);
      return Object.freeze({
        weaponId: weapon.weaponId,
        level: weapon.level,
        position: player.position,
        sizePx: stats.sizePx,
        damageMultiplier: stats.damageMultiplier,
      });
    }));
    const plants = Object.freeze(this.activePlants.map((plant): BattlePlantSnapshot =>
      Object.freeze({
        id: plant.id,
        position: Object.freeze({ x: plant.x, y: plant.y }),
        radiusMultiplier: plant.radiusMultiplier,
        secondsRemaining: plant.remaining,
      }),
    ));
    const attacks = Object.freeze(this.activeAttacks.filter(isVisibleAttack).map((attack): BattleAttackSnapshot =>
      Object.freeze({
        id: attack.id,
        kind: attack.kind,
        position: Object.freeze({ x: lerpX(attack), y: lerpY(attack) }),
        origin: Object.freeze({ x: attack.originX, y: attack.originY }),
        targetPosition: Object.freeze({ x: attack.targetX, y: attack.targetY }),
        targetId: attack.targetId,
        sizePx: attack.radius,
        ...(attack.attackKind === "fireball"
          ? { projectileRadiusPx: attack.projectileRadius }
          : {}),
        secondsRemaining: Math.max(0, attack.remaining),
        phase: attack.resolved ? "impact" : "pending",
        lifetimeSeconds: attack.duration,
        ...(attack.weaponId ? { weaponId: attack.weaponId } : {}),
        ...(attack.attackKind ? { attackKind: attack.attackKind } : {}),
        ...(attack.kind === "enemy_projectile" && attack.enemyAttackKind === "boss_barrage"
          ? { enemyAttackKind: "boss_barrage" as const }
          : {}),
      }),
    ));
    const bossHazards = Object.freeze(this.activeBossHazards.map((hazard): BattleBossHazardSnapshot =>
      Object.freeze({
        id: hazard.id,
        sourceId: hazard.sourceId,
        kind: hazard.kind,
        phase: hazard.phase,
        position: Object.freeze({ x: hazard.x, y: hazard.y }),
        radiusPx: hazard.radius,
        rotationDeg: hazard.rotationDeg,
        secondsRemaining: hazard.remaining,
        durationSeconds: hazard.duration,
      }),
    ));
    const orbVisual = waves.simulation.experienceOrbMerge;
    const experienceOrbs = Object.freeze(this.activeOrbs.filter(({ kind }) => kind === "experience").map((orb) => {
      const valueScale = Math.sqrt(orb.value);
      return Object.freeze({
        id: orb.id,
        position: Object.freeze({ x: orb.x, y: orb.y }),
        value: orb.value,
        visualRadiusPx: Math.min(orbVisual.visualRadiusMaximumPx,
          orbVisual.visualRadiusBasePx + valueScale * orbVisual.visualRadiusGainPerSqrtValue),
        visualAlphaPct: Math.min(orbVisual.visualAlphaMaximumPct,
          orbVisual.visualAlphaBasePct + valueScale * orbVisual.visualAlphaGainPerSqrtValue),
      });
    }));
    const eliteDrops = Object.freeze(this.activeOrbs.flatMap((orb): BattleEliteDropSnapshot[] =>
      orb.kind === "experience" ? [] : [Object.freeze({
        id: orb.id, kind: orb.kind, position: Object.freeze({ x: orb.x, y: orb.y }),
      })],
    ));
    const damageTexts = Object.freeze(this.activeDamageTexts.map((text): BattleDamageTextSnapshot =>
      Object.freeze({
        id: text.id,
        position: Object.freeze({ x: text.x, y: text.y }),
        damage: text.damage,
        source: text.source,
        critical: text.critical,
        secondsRemaining: text.remaining,
      }),
    ));

    return Object.freeze({
      outcome: this.outcome,
      elapsedSeconds: this.elapsedSeconds,
      killCount: this.killCount,
      waveId: phase?.id ?? "complete",
      arena: Object.freeze({
        widthPx: waves.simulation.arenaWidthPx,
        heightPx: waves.simulation.arenaHeightPx,
        obstacles: Object.freeze(waves.simulation.arenaObstacles.map((obstacle) =>
          Object.freeze({ ...obstacle }),
        )),
      }),
      spawnRifts: Object.freeze(this.activeSpawnRifts.map((rift) => Object.freeze({
        id: rift.id,
        position: Object.freeze({ x: rift.x, y: rift.y }),
        radiusPx: rift.radius,
        type: rift.type,
        secondsRemaining: rift.remaining,
        durationSeconds: rift.duration,
      }))),
      spawnPoints: Object.freeze(waves.simulation.arenaSpawnPoints.map(
        (spawnPoint): BattleSpawnPointSnapshot => Object.freeze({
          id: spawnPoint.id,
          position: Object.freeze({ x: spawnPoint.x, y: spawnPoint.y }),
          active: this.activeSpawnRifts.some((rift) => rift.spawnPointId === spawnPoint.id),
        }),
      )),
      player,
      enemies,
      weapons,
      plants,
      attacks,
      bossHazards,
      experienceOrbs,
      eliteDrops,
      damageTexts,
      ...(this.activeTask ? { task: this.snapshotTask(this.activeTask) } : {}),
      ...(this.activeModal ? { pendingModal: snapshotModal(this.activeModal) } : {}),
      ...(this.resultValue ? { result: this.resultValue } : {}),
    });
  }

  private snapshotBossState(boss: EnemyEntity): BattleBossStateSnapshot {
    const config = waves.boss.phaseTwo;
    const phase = boss.bossPhase === 2 ? 2 : 1;
    const charge = boss.chargeState === "idle"
      ? undefined
      : Object.freeze({
          state: boss.chargeState,
          from: Object.freeze({ x: boss.chargeFromX, y: boss.chargeFromY }),
          to: Object.freeze({ x: boss.chargeToX, y: boss.chargeToY }),
          secondsRemaining: boss.chargeWindupRemaining,
          windupSeconds: config.charge.windupSec,
          widthPx: boss.radius * 2,
        });
    return Object.freeze({
      phase,
      transitionSecondsRemaining: boss.phaseTransitionRemaining,
      transitionDurationSeconds: config.transitionSec,
      ...(charge ? { charge } : {}),
      globalCooldownRemainingSec: boss.bossGlobalCooldown,
    });
  }

  private step(deltaSeconds: number): void {
    if (this.outcome !== "running") {
      return;
    }
    if (this.numericGuard === "throw") {
      this.runStep(deltaSeconds);
      return;
    }
    try {
      this.runStep(deltaSeconds);
    } catch (error) {
      // Released builds must keep running: repair corrupted entities and resume on the next step.
      this.numericFaultCountValue += 1;
      this.repairNumericState();
      this.rebuildSpatialGrid();
      this.onNumericFault?.(error instanceof Error ? error.message : String(error));
    }
  }

  private runStep(deltaSeconds: number): void {
    this.capturePreviousPositions();
    this.elapsedSeconds = this.clock.elapsedSeconds;
    this.playerContactInvulnerabilityRemaining = Math.max(
      0,
      this.playerContactInvulnerabilityRemaining - deltaSeconds,
    );
    this.spawnWaveEnemies();
    this.updateSpawnRifts(deltaSeconds);
    this.updateMovement(deltaSeconds);
    this.spawnScheduledTask();
    this.updateEnemies(deltaSeconds);
    this.rebuildSpatialGrid();
    this.updateSelfDestructs();
    this.updatePlants(deltaSeconds);
    this.advanceWeapons(deltaSeconds);
    this.updateAttacks(deltaSeconds);
    this.updateExperienceOrbs(deltaSeconds);
    this.updateDamageTexts(deltaSeconds);
    this.updateTask(deltaSeconds);
    this.playerStats.heal(
      this.playerStats.stats.layers.buffs.regenerationHpPerSec * deltaSeconds,
    );
    this.skillController.update(deltaSeconds);
    this.consumeSkillEvents();
    if (this.autoPlay) {
      this.activateReadySkills();
    }
    this.updatePeakVisibleEntityCount();
    this.validateNumericalState();

    if (this.playerStats.currentHp <= 0) {
      this.finish("defeat");
    }
  }

  private capturePreviousPositions(): void {
    this.stepIndex += 1;
    const step = this.stepIndex;
    this.prevPlayerX = this.playerX;
    this.prevPlayerY = this.playerY;
    for (const enemy of this.activeEnemies) {
      enemy.prevX = enemy.x;
      enemy.prevY = enemy.y;
      enemy.interpStep = step;
    }
    for (const attack of this.activeAttacks) {
      attack.prevX = attack.x;
      attack.prevY = attack.y;
      attack.interpStep = step;
    }
  }

  private getCurrentPhase() {
    return waves.phases.find(
      (phase) => this.elapsedSeconds >= phase.startSec &&
        (phase.endSec === undefined || this.elapsedSeconds < phase.endSec),
    );
  }

  private spawnWaveEnemies(): void {
    const phase = this.getCurrentPhase();
    if (!phase) return;

    if (phase.id !== this.wavePhaseId) {
      this.wavePhaseId = phase.id;
      this.nextEnemySpawnAt = phase.startSec;
      this.nextEliteSpawnAt = phase.eliteFirstSpawnSec ??
        phase.startSec + (phase.eliteSpawnIntervalSec ?? Number.POSITIVE_INFINITY);
      this.nextBossWaveAt = phase.bossWaves
        ? phase.startSec + phase.bossWaves.firstDelaySec
        : Number.POSITIVE_INFINITY;
      this.nextBossEliteAt = phase.bossWaves
        ? phase.startSec + phase.bossWaves.eliteFirstDelaySec
        : Number.POSITIVE_INFINITY;
    }
    if (phase.bossWaves) this.spawnBossFightWaves(phase.bossWaves);
    if (phase.enemySpawnIntervalSec && phase.enemyTypeIds?.length &&
      this.elapsedSeconds >= this.nextEnemySpawnAt) {
      const density = phase.enemyDensityMultiplier ?? 1;
      this.nextEnemySpawnAt += phase.enemySpawnIntervalSec / density;
      const pendingCount = this.activeSpawnRifts
        .filter((rift) => rift.type !== "boss")
        .reduce((sum, rift) => sum + rift.spawnCount, 0);
      const available = waves.simulation.maxAliveEnemies - this.activeEnemies.length - pendingCount;
      if (available > 0) {
        const pack = waves.simulation.enemyPackSize;
        const count = Math.min(
          available,
          this.rng.nextInt(pack.minimum, pack.maximum + 1),
        );
        this.createSpawnRift(
          "normal",
          count,
          phase.enemyTypeIds,
          phase.enemySpawnWeights,
        );
      }
    }
    if (phase.eliteSpawnIntervalSec && this.elapsedSeconds >= this.nextEliteSpawnAt) {
      this.createSpawnRift(
        "elite",
        phase.eliteSpawnCount ?? 1,
        ["elite"],
      );
      this.nextEliteSpawnAt += phase.eliteSpawnIntervalSec;
    }
    if (phase.finalBossSpawnSec !== undefined &&
      this.elapsedSeconds >= phase.finalBossSpawnSec &&
      !this.activeEnemies.some((enemy) => enemy.kind === "boss") &&
      !this.activeSpawnRifts.some((rift) => rift.type === "boss")) {
      this.createSpawnRift("boss", 1, [waves.boss.id]);
    }
  }

  /** Reinforcement waves during the final Boss fight: several nests open at once on a timer. */
  private spawnBossFightWaves(config: NonNullable<(typeof waves.phases)[number]["bossWaves"]>): void {
    if (this.elapsedSeconds >= this.nextBossWaveAt) {
      const bossInPhaseTwo = this.activeEnemies.some((enemy) => enemy.bossPhase === 2);
      this.nextBossWaveAt += bossInPhaseTwo ? config.phaseTwoIntervalSec : config.intervalSec;
      for (let rift = 0; rift < config.riftCount; rift += 1) {
        const pendingCount = this.activeSpawnRifts
          .filter((candidate) => candidate.type !== "boss")
          .reduce((sum, candidate) => sum + candidate.spawnCount, 0);
        const available = waves.simulation.maxAliveEnemies - this.activeEnemies.length - pendingCount;
        if (available <= 0) break;
        const count = Math.min(available, this.rng.nextInt(config.packSize.minimum, config.packSize.maximum + 1));
        this.createSpawnRift("normal", count, config.enemyTypeIds, config.enemySpawnWeights);
      }
    }
    if (this.elapsedSeconds >= this.nextBossEliteAt) {
      this.nextBossEliteAt += config.eliteIntervalSec;
      this.createSpawnRift("elite", config.eliteSpawnCount, ["elite"]);
    }
  }

  private createSpawnRift(
    type: SpawnRiftEntity["type"],
    spawnCount: number,
    enemyTypeIds: readonly string[],
    enemySpawnWeights?: Readonly<Partial<Record<string, number>>>,
  ): void {
    const simulation = waves.simulation;
    const riftConfig = simulation.spawnRifts;
    const radius = type === "normal"
      ? riftConfig.normalRadiusPx
      : type === "elite" ? riftConfig.eliteRadiusPx : riftConfig.bossRadiusPx;
    const duration = type === "normal"
      ? riftConfig.normalWarningSec
      : riftConfig.eliteBossWarningSec;
    const spawnPoint = this.selectSpawnPoint();
    this.activeSpawnRifts.push({
      id: this.createId("rift"),
      spawnPointId: spawnPoint.id,
      x: spawnPoint.x,
      y: spawnPoint.y,
      radius,
      type,
      remaining: duration,
      duration,
      spawnCount,
      enemyTypeIds: [...new Set(enemyTypeIds)],
      ...(enemySpawnWeights ? { enemySpawnWeights } : {}),
    });
  }

  private selectSpawnPoint(): (typeof waves.simulation.arenaSpawnPoints)[number] {
    const ordered = waves.simulation.arenaSpawnPoints
      .map((spawnPoint) => ({
        spawnPoint,
        distance: distanceSquared(spawnPoint, { x: this.playerX, y: this.playerY }),
      }))
      .sort((left, right) => left.distance - right.distance);
    const nearbyCount = Math.min(3, ordered.length);
    const nearby = ordered.slice(0, nearbyCount);
    const availableNearby = nearby.filter(({ spawnPoint }) =>
      !this.activeSpawnRifts.some((rift) => rift.spawnPointId === spawnPoint.id),
    );
    const availableAnywhere = ordered.filter(({ spawnPoint }) =>
      !this.activeSpawnRifts.some((rift) => rift.spawnPointId === spawnPoint.id),
    );
    const candidates = availableNearby.length > 0
      ? availableNearby
      : availableAnywhere.length > 0 ? availableAnywhere : nearby;
    return this.pick(candidates).spawnPoint;
  }

  private updateSpawnRifts(deltaSeconds: number): void {
    for (let index = this.activeSpawnRifts.length - 1; index >= 0; index -= 1) {
      const rift = this.activeSpawnRifts[index]!;
      rift.remaining = Math.max(0, rift.remaining - deltaSeconds);
      if (rift.remaining > 0) continue;

      const offsetRadius = rift.spawnCount > 1
        ? waves.simulation.enemyPackRadiusPx
        : 0;
      const angleOffset = this.rng.nextFloat() * Math.PI * 2;
      for (let spawnIndex = 0; spawnIndex < rift.spawnCount; spawnIndex += 1) {
        const angle = angleOffset + Math.PI * 2 * spawnIndex / rift.spawnCount;
        const position = rift.spawnCount === 1
          ? { x: rift.x, y: rift.y }
          : this.pushOutOfPillars({
              x: rift.x + Math.cos(angle) * offsetRadius,
              y: rift.y + Math.sin(angle) * offsetRadius,
            }, Math.max(...waves.enemyTypes
              .filter((enemy) => rift.enemyTypeIds.includes(enemy.id))
              .map((enemy) => enemy.radiusPx)));
        const enemyTypeId = this.pickEnemyType(rift.enemyTypeIds, rift.enemySpawnWeights);
        if (enemyTypeId === waves.boss.id) this.spawnBoss(position);
        else this.spawnEnemyFromType(enemyTypeId, position);
      }
      this.activeSpawnRifts.splice(index, 1);
    }
  }

  private spawnEnemyFromType(typeId: string, position: Vector2): void {
    if (this.activeEnemies.length >= waves.simulation.maxAliveEnemies) return;
    const definition = waves.enemyTypes.find((enemy) => enemy.id === typeId);
    if (!definition) {
      throw new Error(`Unknown enemy type configured for a wave: ${typeId}`);
    }
    const healthMultiplier = this.getMonsterHealthMultiplier();
    const damageMultiplier = this.getMonsterDamageMultiplier();
    const moveSpeedMultiplier = this.getMonsterMoveSpeedMultiplier();
    const aura = waves.boss.arrivalAura;
    const scaledHealth = definition.health * healthMultiplier *
      (this.bossAuraActive ? 1 + aura.enemyHealthBonusPct / PERCENT_DENOMINATOR : 1);
    const enemy = this.enemyPool.acquire();
    Object.assign(enemy, {
      id: this.createId("enemy"),
      typeId: definition.id,
      kind: definition.kind,
      x: position.x,
      y: position.y,
      radius: definition.radiusPx,
      health: scaledHealth,
      maxHealth: scaledHealth,
      healthMultiplier,
      moveSpeed: definition.moveSpeedPxPerSec * moveSpeedMultiplier,
      collisionDamage: definition.collisionDamage * damageMultiplier,
      attackInterval: definition.attackIntervalSec,
      attackRange: definition.attackRangePx,
      projectileSpeed: definition.projectileSpeedPxPerSec ?? 0,
      attackCooldown: this.rng.nextFloat() * definition.attackIntervalSec,
      contactCooldown: 0,
      experienceDrop: definition.experienceDrop,
      goldDrop: definition.goldDrop,
      redAreaDamage: 0,
      redAreaRadius: 0,
      redAreaWarningDuration: 0,
      redAreaInterval: 0,
      redAreaCooldown: 0,
      warningRemaining: 0,
      warningX: 0,
      warningY: 0,
      bossSpawnTime: 0,
      canSelfDestruct: definition.selfDestruct ?? false,
      selfDestructAt: undefined,
      ...BOSS_IDLE_STATE,
      incomingDamageMultiplier: this.bossAuraActive
        ? 1 - aura.enemyDamageReductionPct / PERCENT_DENOMINATOR
        : 1,
    });
    this.activeEnemies.push(enemy);
  }

  private spawnBoss(position: Vector2): void {
    if (this.activeEnemies.length >= waves.simulation.maxAliveEnemies) {
      let farthestIndex = -1;
      let farthestDistance = -1;
      for (let index = 0; index < this.activeEnemies.length; index += 1) {
        const enemy = this.activeEnemies[index]!;
        if (enemy.kind === "boss") continue;
        const distance = distanceSquared(enemy, { x: this.playerX, y: this.playerY });
        if (distance > farthestDistance) {
          farthestDistance = distance;
          farthestIndex = index;
        }
      }
      const removed = this.activeEnemies[farthestIndex];
      if (farthestIndex >= 0 && removed) {
        this.activeEnemies.splice(farthestIndex, 1);
        this.spatialGrid.remove(removed);
        this.enemyPool.release(removed);
      }
    }
    if (this.activeEnemies.length >= waves.simulation.maxAliveEnemies) return;
    const definition = waves.boss;
    this.activateBossArrivalAura();
    const aura = definition.arrivalAura;
    const bossHealth = definition.health * (1 + aura.enemyHealthBonusPct / PERCENT_DENOMINATOR);
    const boss = this.enemyPool.acquire();
    Object.assign(boss, {
      id: this.createId("boss"),
      typeId: definition.id,
      kind: "boss",
      x: position.x,
      y: position.y,
      radius: definition.radiusPx,
      health: bossHealth,
      maxHealth: bossHealth,
      healthMultiplier: 1,
      moveSpeed: definition.moveSpeedPxPerSec,
      collisionDamage: definition.collisionDamage,
      attackInterval: definition.attackIntervalSec,
      attackRange: definition.attackRangePx,
      projectileSpeed: 0,
      attackCooldown: definition.attackIntervalSec,
      contactCooldown: 0,
      experienceDrop: definition.experienceDrop,
      goldDrop: definition.goldDrop,
      redAreaDamage: definition.redAreaAttack.damage,
      redAreaRadius: definition.redAreaAttack.radiusPx,
      redAreaWarningDuration: definition.redAreaAttack.warningDurationSec,
      redAreaInterval: definition.redAreaAttack.intervalSec,
      redAreaCooldown: 0,
      warningRemaining: 0,
      warningX: 0,
      warningY: 0,
      bossSpawnTime: this.elapsedSeconds,
      canSelfDestruct: false,
      selfDestructAt: undefined,
      ...BOSS_IDLE_STATE,
      fissureCooldown: waves.boss.skills.fissure.intervalSec,
      meteorCooldown: waves.boss.skills.meteor.intervalSec,
      collapseCooldown: waves.boss.skills.collapse.intervalSec,
      bossPhase: 1,
      // Aura and the Boss's own reduction add up (15% + 15% = 30% by default).
      incomingDamageMultiplier: Math.max(0, 1 -
        (aura.enemyDamageReductionPct + definition.damageReductionPct) / PERCENT_DENOMINATOR),
    });
    this.activeEnemies.push(boss);
    this.bossPhaseReached = Math.max(this.bossPhaseReached, 1);
  }

  /**
   * When the final Boss appears every enemy already on the field gains the arrival aura once;
   * enemies spawned afterwards receive it at spawn time.
   */
  private activateBossArrivalAura(): void {
    if (this.bossAuraActive) return;
    this.bossAuraActive = true;
    const aura = waves.boss.arrivalAura;
    const healthScale = 1 + aura.enemyHealthBonusPct / PERCENT_DENOMINATOR;
    const damageScale = 1 - aura.enemyDamageReductionPct / PERCENT_DENOMINATOR;
    for (const enemy of this.activeEnemies) {
      enemy.maxHealth *= healthScale;
      enemy.health *= healthScale;
      enemy.incomingDamageMultiplier *= damageScale;
    }
  }

  private getMonsterHealthMultiplier(): number {
    const growth = waves.simulation.monsterHealthGrowth;
    const elapsedMinutes = this.elapsedSeconds / waves.simulation.secondsPerMinute;
    return Math.min(
      growth.maximumMultiplier,
      1 +
        growth.linearPerMinute * elapsedMinutes +
        growth.quadraticPerMinuteSquared * elapsedMinutes * elapsedMinutes,
    );
  }

  private getMonsterDamageMultiplier(): number {
    const growth = waves.simulation.monsterDamageGrowth;
    const elapsedMinutes = this.elapsedSeconds / waves.simulation.secondsPerMinute;
    return Math.min(
      growth.maximumMultiplier,
      1 + growth.linearPerMinute * elapsedMinutes,
    );
  }

  private getMonsterMoveSpeedMultiplier(): number {
    const growth = waves.simulation.monsterMoveSpeedGrowth;
    const elapsedMinutes = this.elapsedSeconds / waves.simulation.secondsPerMinute;
    return Math.min(
      growth.maximumMultiplier,
      1 + growth.linearPerMinute * elapsedMinutes,
    );
  }

  private randomSpawnPosition(
    distanceRange: { minimum: number; maximum: number },
    entityRadius = 0,
  ): Vector2 {
    const simulation = waves.simulation;
    const randomStartAngle = this.rng.nextFloat() * Math.PI * 2;
    const attemptCount = simulation.spawnPositionAttempts;
    const minimumDistance = Math.min(distanceRange.minimum, distanceRange.maximum);
    const maximumDistance = Math.max(distanceRange.minimum, distanceRange.maximum);
    for (let attempt = 0; attempt < attemptCount; attempt += 1) {
      const ratio = attemptCount > 1 ? attempt / (attemptCount - 1) : 0;
      const angle = randomStartAngle + Math.PI * 2 * attempt / attemptCount;
      const distance = minimumDistance + (maximumDistance - minimumDistance) * ratio;
      const candidate = {
        x: this.playerX + Math.cos(angle) * distance,
        y: this.playerY + Math.sin(angle) * distance,
      };
      if (this.isClearSpawnPosition(candidate, entityRadius)) return candidate;
    }
    for (let index = 0; index < simulation.spawnFallbackDirectionCount; index += 1) {
      const angle = randomStartAngle + Math.PI * 2 * index /
        simulation.spawnFallbackDirectionCount;
      const distance = (minimumDistance + maximumDistance) / 2;
      const candidate = this.clampToArena({
        x: this.playerX + Math.cos(angle) * distance,
        y: this.playerY + Math.sin(angle) * distance,
      }, entityRadius);
      const resolved = this.pushOutOfPillars(candidate, entityRadius);
      if (this.isClearSpawnPosition(resolved, entityRadius, true)) return resolved;
    }

    let safestPosition: Vector2 | undefined;
    let bestDistancePenalty = Number.POSITIVE_INFINITY;
    const gridSpacing = simulation.spawnFallbackGridSpacingPx;
    for (let y = entityRadius; y <= simulation.arenaHeightPx - entityRadius; y += gridSpacing) {
      for (let x = entityRadius; x <= simulation.arenaWidthPx - entityRadius; x += gridSpacing) {
        const candidate = this.pushOutOfPillars({ x, y }, entityRadius);
        if (!this.isClearSpawnPosition(candidate, entityRadius, true)) continue;
        const distance = Math.hypot(candidate.x - this.playerX, candidate.y - this.playerY);
        const clampedDistance = clamp(distance, minimumDistance, maximumDistance);
        const penalty = Math.abs(distance - clampedDistance);
        if (penalty < bestDistancePenalty) {
          safestPosition = candidate;
          bestDistancePenalty = penalty;
          if (penalty === 0) return candidate;
        }
      }
    }
    return safestPosition ?? this.clampToArena(
      this.pushOutOfPillars({ x: this.playerX, y: this.playerY }, entityRadius),
      entityRadius,
    );
  }

  private clampToArena(position: Vector2, radius: number): Vector2 {
    return {
      x: clamp(position.x, radius, waves.simulation.arenaWidthPx - radius),
      y: clamp(position.y, radius, waves.simulation.arenaHeightPx - radius),
    };
  }

  private isClearSpawnPosition(
    position: Vector2,
    entityRadius: number,
    allowDynamicOverlap = false,
  ): boolean {
    const simulation = waves.simulation;
    if (position.x < entityRadius || position.y < entityRadius ||
      position.x > simulation.arenaWidthPx - entityRadius ||
      position.y > simulation.arenaHeightPx - entityRadius) return false;
    if (waves.simulation.arenaObstacles.some((obstacle) =>
      distanceBetween(position, obstacle) < entityRadius + obstacle.radiusPx,
    )) return false;
    if (allowDynamicOverlap) return true;
    const task = this.activeTask;
    if (task && distanceBetween(position, task) < entityRadius + task.radius) return false;
    return !this.activeSpawnRifts.some((rift) =>
      distanceBetween(position, rift) < entityRadius + rift.radius,
    );
  }

  private updateSelfDestructs(): void {
    const config = waves.simulation.selfDestruct;
    for (const enemy of this.activeEnemies) {
      if (!enemy.canSelfDestruct || enemy.selfDestructAt !== undefined) continue;
      if (Math.hypot(enemy.x - this.playerX, enemy.y - this.playerY) <= config.triggerRadiusPx) {
        enemy.selfDestructAt = this.elapsedSeconds + config.fuseSeconds;
      }
    }

    const detonating = this.activeEnemies.filter((enemy) =>
      enemy.selfDestructAt !== undefined &&
      this.elapsedSeconds + Number.EPSILON * this.elapsedSeconds >= enemy.selfDestructAt,
    );
    for (const enemy of detonating) this.detonateEnemy(enemy);
  }

  private detonateEnemy(enemy: EnemyEntity): void {
    const config = waves.simulation.selfDestruct;
    const { x, y, id } = enemy;
    this.activeEnemies.splice(this.activeEnemies.indexOf(enemy), 1);
    this.spatialGrid.remove(enemy);
    this.enemyPool.release(enemy);

    const visual = this.acquireAttack();
    Object.assign(visual, {
      ...createAttack(),
      id: this.createId("explosion"),
      kind: "self_destruct",
      sourceId: id,
      x,
      y,
      originX: x,
      originY: y,
      targetX: x,
      targetY: y,
      radius: config.blastRadiusPx,
      remaining: config.explosionVisualDurationSec,
      duration: config.explosionVisualDurationSec,
      visualStartedAt: this.elapsedSeconds,
      resolved: true,
    });
    this.activeAttacks.push(visual);
    this.attackGrid.insert(visual);

    if (Math.hypot(x - this.playerX, y - this.playerY) <= config.blastRadiusPx) {
      const hpBefore = this.playerStats.currentHp;
      const mitigatedDamage = this.playerStats.maxHp *
        config.playerMaxHpDamagePct / PERCENT_DENOMINATOR *
        this.playerStats.stats.incomingDamageMultiplier;
      const minimumTrueDamage = this.playerStats.maxHp *
        config.playerMinTrueDamagePctOfMaxHp / PERCENT_DENOMINATOR;
      this.damagePlayer(
        Math.max(mitigatedDamage, minimumTrueDamage),
        undefined,
        "self_destruct",
        true,
      );
      const damageTaken = hpBefore - this.playerStats.currentHp;
      if (damageTaken > 0) {
        this.createDamageText(this.playerX, this.playerY, damageTaken, "self_destruct", false);
      }
    }

    const enemyDamage = config.enemyBaseDamage * this.getMonsterHealthMultiplier();
    const targets = this.spatialGrid.queryCircle(x, y, config.blastRadiusPx);
    for (const target of targets) {
      if (Math.hypot(x - target.x, y - target.y) > config.blastRadiusPx) continue;
      const bossScale = target.kind === "boss" ? config.bossDamagePct / PERCENT_DENOMINATOR : 1;
      this.applyDamageToEnemy(target, enemyDamage * bossScale, "self_destruct", false);
    }
  }

  private pushOutOfPillars(position: Vector2, entityRadius: number): Vector2 {
    let x = position.x;
    let y = position.y;
    for (let pass = 0; pass < waves.simulation.obstacleResolutionPasses; pass += 1) {
      let resolvedObstacle = false;
      for (const obstacle of waves.simulation.arenaObstacles) {
        const dx = x - obstacle.x;
        const dy = y - obstacle.y;
        const minimumDistance = entityRadius + obstacle.radiusPx +
          waves.simulation.obstacleCollisionSkinPx;
        const distanceSquared = dx * dx + dy * dy;
        if (distanceSquared >= minimumDistance * minimumDistance) continue;
        const distance = Math.sqrt(distanceSquared);
        const direction = distance > 0
          ? { x: dx / distance, y: dy / distance }
          : { x: 1, y: 0 };
        x = obstacle.x + direction.x * minimumDistance;
        y = obstacle.y + direction.y * minimumDistance;
        resolvedObstacle = true;
      }
      if (!resolvedObstacle) break;
    }
    return {
      x: clamp(x, entityRadius, waves.simulation.arenaWidthPx - entityRadius),
      y: clamp(y, entityRadius, waves.simulation.arenaHeightPx - entityRadius),
    };
  }

  private moveWithPillarSliding(
    position: Vector2,
    destination: Vector2,
    entityRadius: number,
    target: Vector2,
  ): Vector2 {
    const moved = this.pushOutOfPillars(destination, entityRadius);
    if (this.isPositionUnobstructed(destination, moved)) return moved;

    const stepX = destination.x - position.x;
    const stepY = destination.y - position.y;
    const stepLength = Math.hypot(stepX, stepY);
    if (stepLength === 0) return moved;
    const tangentX = -stepY / stepLength;
    const tangentY = stepX / stepLength;
    const candidates = [-1, 1].map((side) => this.pushOutOfPillars({
      x: position.x + tangentX * stepLength * side,
      y: position.y + tangentY * stepLength * side,
    }, entityRadius));
    const first = candidates[0]!;
    const second = candidates[1]!;
    return distanceSquared(first, target) <= distanceSquared(second, target)
      ? first
      : second;
  }

  private isPositionUnobstructed(expected: Vector2, resolved: Vector2): boolean {
    return Math.hypot(expected.x - resolved.x, expected.y - resolved.y) <=
      waves.simulation.obstacleCollisionSkinPx;
  }

  private resolvePillarCollision<T extends { x: number; y: number; radius: number }>(
    entity: T,
  ): void {
    const resolved = this.pushOutOfPillars(entity, entity.radius);
    entity.x = resolved.x;
    entity.y = resolved.y;
  }

  private updateMovement(deltaSeconds: number): void {
    if (this.autoMovement) {
      const boss = this.activeEnemies.find((enemy) => enemy.kind === "boss");
      const primedBomber = this.activeEnemies
        .filter((enemy) => enemy.selfDestructAt !== undefined &&
          Math.hypot(enemy.x - this.playerX, enemy.y - this.playerY) <=
            waves.simulation.autoBomberEvadeDistancePx)
        .reduce<EnemyEntity | undefined>((nearest, enemy) => {
          const distance = Math.hypot(enemy.x - this.playerX, enemy.y - this.playerY);
          const nearestDistance = nearest
            ? Math.hypot(nearest.x - this.playerX, nearest.y - this.playerY)
            : Number.POSITIVE_INFINITY;
          return distance < nearestDistance ? enemy : nearest;
        }, undefined);
      const nearestProjectile = this.activeAttacks
        .filter((attack) => attack.kind === "enemy_projectile")
        .reduce<AttackEntity | undefined>((nearest, attack) => {
          const distance = Math.hypot(attack.x - this.playerX, attack.y - this.playerY);
          const nearestDistance = nearest
            ? Math.hypot(nearest.x - this.playerX, nearest.y - this.playerY)
            : Number.POSITIVE_INFINITY;
          return distance < nearestDistance ? attack : nearest;
        }, undefined);
      const projectileDistance = nearestProjectile
        ? Math.hypot(nearestProjectile.x - this.playerX, nearestProjectile.y - this.playerY)
        : Number.POSITIVE_INFINITY;
      const nearestNormalEnemy = this.nearestEnemy(
        this.activeEnemies.filter((enemy) => enemy.kind !== "boss"),
        this.playerX,
        this.playerY,
      );
      const nearestNormalDistance = nearestNormalEnemy
        ? Math.hypot(nearestNormalEnemy.x - this.playerX, nearestNormalEnemy.y - this.playerY)
        : Number.POSITIVE_INFINITY;
      const nearestHealingOrb = this.activeOrbs
        .filter(({ kind }) => kind === "healing_orb")
        .reduce<ExperienceOrbEntity | undefined>((closest, orb) => {
          if (!closest || distanceSquared(orb, { x: this.playerX, y: this.playerY }) <
            distanceSquared(closest, { x: this.playerX, y: this.playerY })) return orb;
          return closest;
        }, undefined);
      const healingOrbDistance = nearestHealingOrb
        ? Math.hypot(nearestHealingOrb.x - this.playerX, nearestHealingOrb.y - this.playerY)
        : Number.POSITIVE_INFINITY;
      const shouldSeekHealingOrb = nearestHealingOrb &&
        this.playerStats.currentHp / this.playerStats.maxHp <
          waves.simulation.lowHealthRatioForHealingPriority &&
        healingOrbDistance <= waves.simulation.autoPickupChaseDistancePx &&
        nearestNormalDistance > waves.simulation.autoEvadeDistancePx;
      if (boss?.warningRemaining && boss.warningRemaining > 0) {
        const awayX = this.playerX - boss.warningX;
        const awayY = this.playerY - boss.warningY;
        const escapeDirection = Math.hypot(awayX, awayY) > 0
          ? { x: awayX, y: awayY }
          : { x: this.headingX, y: this.headingY };
        this.setAutoMovementDirection(
          escapeDirection.x,
          escapeDirection.y,
        );
      } else if (primedBomber && primedBomber.selfDestructAt !== undefined &&
        Math.hypot(primedBomber.x - this.playerX, primedBomber.y - this.playerY) <=
          waves.simulation.selfDestruct.blastRadiusPx +
            this.playerStats.stats.moveSpeedPxPerSec *
              Math.max(0, primedBomber.selfDestructAt - this.elapsedSeconds)) {
        this.setMovementDirection(
          this.playerX - primedBomber.x,
          this.playerY - primedBomber.y,
        );
      } else if (nearestProjectile &&
        projectileDistance <= waves.simulation.autoProjectileEvadeDistancePx) {
        this.setAutoMovementDirection(
          this.playerX - nearestProjectile.x,
          this.playerY - nearestProjectile.y,
        );
      } else if (nearestNormalEnemy &&
        nearestNormalDistance <= waves.simulation.autoEvadeDistancePx) {
        const escape = this.getAutoEvadeDirection(nearestNormalEnemy);
        this.setMovementDirection(escape.x, escape.y);
      } else if (shouldSeekHealingOrb) {
        this.setAutoMovementDirection(
          nearestHealingOrb.x - this.playerX,
          nearestHealingOrb.y - this.playerY,
        );
      } else if (boss) {
        const dx = boss.x - this.playerX;
        const dy = boss.y - this.playerY;
        const distance = Math.hypot(dx, dy);
        if (distance > waves.simulation.bossEngagementDistancePx) {
          this.setMovementDirection(dx, dy);
        } else {
          const orbitDirection = this.orbitDirection;
          const tangentX = distance > Number.EPSILON ? -dy / distance : this.headingY;
          const tangentY = distance > Number.EPSILON ? dx / distance : -this.headingX;
          this.setAutoMovementDirection(
            tangentX * orbitDirection,
            tangentY * orbitDirection,
          );
        }
      } else if (this.getTaskDestination()) {
        const destination = this.getTaskDestination()!;
        const dx = destination.x - this.playerX;
        const dy = destination.y - this.playerY;
        const distance = Math.hypot(dx, dy);
        const stopDistance = this.activeTask?.kind === "stand_in_zone"
          ? this.activeTask.radius * waves.simulation.autoTaskZoneStopRatio
          : waves.simulation.playerRadiusPx;
        if (distance > stopDistance) {
          this.setMovementDirection(dx, dy);
        } else {
          this.setMovementDirection(0, 0);
        }
      } else {
        const nearest = nearestNormalEnemy ?? this.nearestEnemy(
          this.activeEnemies,
          this.playerX,
          this.playerY,
        );
        const distance = nearest
          ? Math.hypot(nearest.x - this.playerX, nearest.y - this.playerY)
          : Number.POSITIVE_INFINITY;
        const nearestOrb = this.activeOrbs
          .filter(({ kind }) => kind === "experience")
          .reduce<ExperienceOrbEntity | undefined>((closest, orb) => {
            if (!closest || distanceSquared(orb, { x: this.playerX, y: this.playerY }) <
              distanceSquared(closest, { x: this.playerX, y: this.playerY })) return orb;
            return closest;
          }, undefined);
        const orbDistance = nearestOrb
          ? Math.hypot(nearestOrb.x - this.playerX, nearestOrb.y - this.playerY)
          : Number.POSITIVE_INFINITY;
        const canChaseOrb = nearestOrb &&
          orbDistance <= waves.simulation.autoPickupChaseDistancePx &&
          nearestNormalDistance > Math.max(
            waves.simulation.autoPickupThreatDistancePx,
            waves.simulation.autoEvadeDistancePx,
          );
        if (canChaseOrb) {
          this.setAutoMovementDirection(nearestOrb.x - this.playerX, nearestOrb.y - this.playerY);
        } else {
            this.movementTimer -= deltaSeconds;
            if (this.movementTimer <= 0) {
              this.orbitDirection *= -1;
              this.movementTimer = waves.simulation.movementDirectionChangeSec;
            }
            const centerX = waves.simulation.arenaWidthPx / 2;
            const centerY = waves.simulation.arenaHeightPx / 2;
            const centerDistance = Math.hypot(centerX - this.playerX, centerY - this.playerY);
            if (centerDistance < waves.simulation.autoOrbitRadiusPx) {
              this.setAutoMovementDirection(
                centerDistance > 0 ? this.playerX - centerX : this.headingX,
                centerDistance > 0 ? this.playerY - centerY : this.headingY,
              );
            } else {
              this.setAutoMovementDirection(
                (centerY - this.playerY) / centerDistance * this.orbitDirection,
                (this.playerX - centerX) / centerDistance * this.orbitDirection,
              );
            }
        }
      }
    }

    const moveSpeed = this.playerStats.stats.moveSpeedPxPerSec;
    const playerPosition = this.moveWithPillarSliding(
      { x: this.playerX, y: this.playerY },
      {
        x: clamp(
          this.playerX + this.movementX * moveSpeed * deltaSeconds,
          waves.simulation.playerRadiusPx,
          waves.simulation.arenaWidthPx - waves.simulation.playerRadiusPx,
        ),
        y: clamp(
          this.playerY + this.movementY * moveSpeed * deltaSeconds,
          waves.simulation.playerRadiusPx,
          waves.simulation.arenaHeightPx - waves.simulation.playerRadiusPx,
        ),
      },
      waves.simulation.playerRadiusPx,
      {
        x: this.playerX + this.movementX * moveSpeed * deltaSeconds,
        y: this.playerY + this.movementY * moveSpeed * deltaSeconds,
      },
    );
    this.playerX = playerPosition.x;
    this.playerY = playerPosition.y;
  }

  private getTaskDestination(): { x: number; y: number } | undefined {
    if (!this.activeTask) {
      return undefined;
    }
    return { x: this.activeTask.x, y: this.activeTask.y };
  }

  private updateEnemies(deltaSeconds: number): void {
    this.updateBossHazards(deltaSeconds);
    for (let index = this.activeEnemies.length - 1; index >= 0; index -= 1) {
      const enemy = this.activeEnemies[index]!;
      const phaseTwoBoss = enemy.bossPhase === 2;
      if (phaseTwoBoss && this.updateBossPhaseTwo(enemy, deltaSeconds)) continue;
      if (enemy.selfDestructAt !== undefined) {
        const primedSpeed = enemy.moveSpeed *
          waves.simulation.selfDestruct.primedMoveSpeedMultiplier;
        if (primedSpeed <= 0) continue;
        const dx = this.playerX - enemy.x;
        const dy = this.playerY - enemy.y;
        const distance = Math.hypot(dx, dy);
        if (distance > 0) {
          const position = this.moveWithPillarSliding(
            enemy,
            {
              x: enemy.x + dx / distance * primedSpeed * deltaSeconds,
              y: enemy.y + dy / distance * primedSpeed * deltaSeconds,
            },
            enemy.radius,
            { x: this.playerX, y: this.playerY },
          );
          enemy.x = position.x;
          enemy.y = position.y;
        }
        continue;
      }
      let dx = this.playerX - enemy.x;
      let dy = this.playerY - enemy.y;
      let distance = Math.hypot(dx, dy);
      if (distance > enemy.attackRange && distance > 0) {
        const position = this.moveWithPillarSliding(
          enemy,
          {
            x: enemy.x + (dx / distance) * enemy.moveSpeed * deltaSeconds,
            y: enemy.y + (dy / distance) * enemy.moveSpeed * deltaSeconds,
          },
          enemy.radius,
          { x: this.playerX, y: this.playerY },
        );
        enemy.x = position.x;
        enemy.y = position.y;
        dx = this.playerX - enemy.x;
        dy = this.playerY - enemy.y;
        distance = Math.hypot(dx, dy);
      }
      enemy.attackCooldown -= deltaSeconds;
      if (enemy.attackCooldown <= 0 && distance <= enemy.attackRange) {
        if (enemy.projectileSpeed > 0) {
          this.createEnemyAttack(enemy, distance);
          enemy.attackCooldown += enemy.attackInterval;
        }
      }
      enemy.contactCooldown = Math.max(0, enemy.contactCooldown - deltaSeconds);
      if (distance <= enemy.radius + waves.simulation.playerRadiusPx &&
        enemy.contactCooldown <= 0) {
        this.damagePlayer(enemy.collisionDamage, enemy);
        enemy.contactCooldown = enemy.attackInterval;
      }
      if (enemy.projectileSpeed > 0 && enemy.attackCooldown <= 0) {
        enemy.attackCooldown += enemy.attackInterval;
      }
      if (enemy.kind === "boss" && !phaseTwoBoss) {
        this.updateBossWarning(enemy, deltaSeconds);
      }
    }
  }

  private updateBossWarning(boss: EnemyEntity, deltaSeconds: number): void {
    const config = waves.boss.skills;
    boss.bossGlobalCooldown = Math.max(0, boss.bossGlobalCooldown - deltaSeconds);
    boss.fissureCooldown = Math.max(0, boss.fissureCooldown - deltaSeconds);
    boss.meteorCooldown = Math.max(0, boss.meteorCooldown - deltaSeconds);
    boss.collapseCooldown = Math.max(0, boss.collapseCooldown - deltaSeconds);

    if (boss.warningRemaining > 0) {
      boss.warningRemaining = Math.max(0, boss.warningRemaining - deltaSeconds);
      if (boss.warningRemaining === 0) {
        this.bossRedAreaAttackCount += 1;
        const distance = Math.hypot(this.playerX - boss.warningX, this.playerY - boss.warningY);
        if (distance <= boss.redAreaRadius + waves.simulation.playerRadiusPx) {
          this.bossRedAreaHitCount += 1;
          if (this.playerStats.stats.incomingDamageMultiplier < 1) {
            this.bossRedAreaMitigatedHitCount += 1;
          }
          this.damagePlayer(boss.redAreaDamage, boss, "boss_red_area");
        }
        boss.redAreaCooldown = boss.redAreaInterval;
      }
    } else {
      boss.redAreaCooldown -= deltaSeconds;
    }

    if (boss.meteorShotsRemaining > 0) {
      boss.meteorLaunchCooldown -= deltaSeconds;
      if (boss.meteorLaunchCooldown <= 0) this.launchBossMeteor(boss);
      return;
    }

    if (boss.fissureFollowupRemaining >= 0) {
      boss.fissureFollowupRemaining = Math.max(0, boss.fissureFollowupRemaining - deltaSeconds);
      if (boss.fissureFollowupRemaining === 0 && boss.bossGlobalCooldown <= 0 &&
        !this.hasActiveBossTelegraph(boss) && boss.chargeState === "idle") {
        this.startBossFissure(boss, config.fissure.followupWarningSec, config.fissure.followupRotationDeg);
        boss.fissureFollowupRemaining = -1;
        this.lockBossSkill(boss);
      }
      return;
    }

    if (this.hasActiveBossTelegraph(boss) || boss.bossGlobalCooldown > 0 || boss.chargeState !== "idle") return;

    if (boss.redAreaCooldown <= 0) {
      const warningPoint = this.clampToArena(
        { x: this.playerX, y: this.playerY },
        waves.simulation.playerRadiusPx,
      );
      boss.warningX = warningPoint.x;
      boss.warningY = warningPoint.y;
      boss.warningRemaining = boss.redAreaWarningDuration;
      this.lockBossSkill(boss);
      return;
    }

    if (boss.fissureCooldown <= 0) {
      this.startBossFissure(boss, config.fissure.warningSec, config.fissure.crossRotationDeg);
      boss.fissureCooldown = config.fissure.intervalSec;
      this.lockBossSkill(boss);
    } else if (boss.meteorCooldown <= 0) {
      boss.meteorShotsRemaining = config.meteor.count;
      boss.meteorLaunchCooldown = 0;
      boss.meteorCooldown = config.meteor.intervalSec;
      this.launchBossMeteor(boss);
    } else if (boss.bossPhase === 2 && boss.collapseCooldown <= 0) {
      this.createBossHazard(
        boss,
        "collapse",
        "warning",
        boss.x,
        boss.y,
        config.collapse.radiusPx,
        0,
        config.collapse.warningSec,
      );
      boss.collapseCooldown = config.collapse.intervalSec;
      this.lockBossSkill(boss);
    }
  }

  private updateBossHazards(deltaSeconds: number): void {
    const config = waves.boss.skills;
    this.lavaPoolDamageCooldown = Math.max(0, this.lavaPoolDamageCooldown - deltaSeconds);
    for (let index = this.activeBossHazards.length - 1; index >= 0; index -= 1) {
      const hazard = this.activeBossHazards[index]!;
      const boss = this.activeEnemies.find((enemy) => enemy.id === hazard.sourceId);
      if (!boss) {
        this.releaseBossHazard(hazard, index);
        continue;
      }
      if (hazard.kind === "collapse" && hazard.phase === "warning") {
        const dx = hazard.x - this.playerX;
        const dy = hazard.y - this.playerY;
        const distance = Math.hypot(dx, dy);
        if (distance > 0) {
          const step = Math.min(distance, config.collapse.pullSpeedPxPerSec * deltaSeconds);
          const pulled = this.moveWithPillarSliding(
            { x: this.playerX, y: this.playerY },
            { x: this.playerX + dx / distance * step, y: this.playerY + dy / distance * step },
            waves.simulation.playerRadiusPx,
            { x: hazard.x, y: hazard.y },
          );
          this.playerX = pulled.x;
          this.playerY = pulled.y;
        }
      }

      hazard.remaining = Math.max(0, hazard.remaining - deltaSeconds);
      if (hazard.remaining > 0) continue;
      if (hazard.phase === "warning") {
        if (hazard.kind === "fissure") this.resolveBossFissure(hazard, boss);
        else if (hazard.kind === "meteor") this.resolveBossMeteor(hazard, boss);
        else if (hazard.kind === "collapse") this.resolveBossCollapse(hazard, boss);
        hazard.phase = "impact";
        hazard.remaining = config.visuals.impactDurationSec;
        hazard.duration = config.visuals.impactDurationSec;
        continue;
      }
      if (hazard.kind === "meteor") {
        hazard.kind = "lava_pool";
        hazard.phase = "impact";
        hazard.remaining = config.meteor.poolDurationSec;
        hazard.duration = config.meteor.poolDurationSec;
      } else {
        this.releaseBossHazard(hazard, index);
      }
    }

    const standingInPool = this.activeBossHazards.some((hazard) =>
      hazard.kind === "lava_pool" && Math.hypot(this.playerX - hazard.x, this.playerY - hazard.y) <=
        hazard.radius + waves.simulation.playerRadiusPx,
    );
    if (standingInPool && this.lavaPoolDamageCooldown <= 0) {
      const boss = this.activeEnemies.find(({ kind }) => kind === "boss");
      this.damagePlayer(config.meteor.poolDamage, boss, "boss_lava_pool");
      this.lavaPoolDamageCooldown = config.meteor.poolTickSec;
    }
  }

  private resolveBossFissure(hazard: BossHazardEntity, boss: EnemyEntity): void {
    const config = waves.boss.skills.fissure;
    const radians = hazard.rotationDeg * Math.PI / 180;
    const hitsPlayer = config.directionAnglesDeg.some((baseAngle) => {
      const angle = baseAngle * Math.PI / 180 + radians;
      const directionX = Math.cos(angle);
      const directionY = Math.sin(angle);
      const dx = this.playerX - hazard.x;
      const dy = this.playerY - hazard.y;
      const along = dx * directionX + dy * directionY;
      const across = Math.abs(dx * directionY - dy * directionX);
      return along >= 0 && along <= config.lengthPx + waves.simulation.playerRadiusPx &&
        across <= config.widthPx / 2 + waves.simulation.playerRadiusPx;
    });
    if (hitsPlayer) this.damagePlayer(config.damage, boss, "boss_fissure");
    if (hazard.rotationDeg === waves.boss.skills.fissure.crossRotationDeg && boss.bossPhase === 2) {
      boss.fissureFollowupRemaining = config.followupDelaySec;
    }
  }

  private resolveBossMeteor(hazard: BossHazardEntity, boss: EnemyEntity): void {
    if (Math.hypot(this.playerX - hazard.x, this.playerY - hazard.y) <=
      hazard.radius + waves.simulation.playerRadiusPx) {
      this.damagePlayer(waves.boss.skills.meteor.damage, boss, "boss_meteor");
    }
  }

  private resolveBossCollapse(hazard: BossHazardEntity, boss: EnemyEntity): void {
    if (Math.hypot(this.playerX - hazard.x, this.playerY - hazard.y) <=
      hazard.radius + waves.simulation.playerRadiusPx) {
      this.damagePlayer(waves.boss.skills.collapse.damage, boss, "boss_collapse");
    }
  }

  private startBossFissure(boss: EnemyEntity, warningSeconds: number, rotationDeg: number): void {
    const config = waves.boss.skills.fissure;
    this.createBossHazard(
      boss,
      "fissure",
      "warning",
      boss.x,
      boss.y,
      config.lengthPx,
      rotationDeg,
      warningSeconds,
    );
  }

  private launchBossMeteor(boss: EnemyEntity): void {
    const config = waves.boss.skills.meteor;
    const target = this.clampToArena(
      { x: this.playerX, y: this.playerY },
      Math.max(config.radiusPx, waves.simulation.playerRadiusPx),
    );
    this.createBossHazard(boss, "meteor", "warning", target.x, target.y, config.radiusPx, 0, config.warningSec);
    boss.meteorShotsRemaining -= 1;
    boss.meteorLaunchCooldown = config.launchIntervalSec;
    this.lockBossSkill(boss);
  }

  private createBossHazard(
    boss: EnemyEntity,
    kind: BossHazardEntity["kind"],
    phase: BossHazardEntity["phase"],
    x: number,
    y: number,
    radius: number,
    rotationDeg: number,
    duration: number,
  ): void {
    const config = waves.boss.skills;
    if (this.activeBossHazards.length >= config.maxActiveHazards) {
      const expired = this.activeBossHazards.findIndex(({ phase: state }) => state === "impact");
      if (expired < 0) return;
      this.releaseBossHazard(this.activeBossHazards[expired]!, expired);
    }
    const hazard = this.bossHazardPool.acquire();
    Object.assign(hazard, {
      id: this.createId(`boss-${kind}`),
      sourceId: boss.id,
      kind,
      phase,
      x,
      y,
      radius,
      rotationDeg,
      remaining: duration,
      duration,
    });
    this.activeBossHazards.push(hazard);
  }

  private releaseBossHazard(hazard: BossHazardEntity, index: number): void {
    this.activeBossHazards.splice(index, 1);
    this.bossHazardPool.release(hazard);
  }

  private hasActiveBossTelegraph(boss: EnemyEntity): boolean {
    return boss.warningRemaining > 0 || this.activeBossHazards.some((hazard) =>
      hazard.sourceId === boss.id && hazard.phase === "warning",
    );
  }

  private lockBossSkill(boss: EnemyEntity): void {
    boss.bossGlobalCooldown = waves.boss.skills.globalCooldownSec[
      boss.bossPhase === 2 ? "phaseTwo" : "phaseOne"
    ];
  }

  private createEnemyAttack(enemy: EnemyEntity, distance: number): void {
    const projectile = enemy.projectileSpeed > 0 && distance > waves.simulation.playerRadiusPx;
    if (!projectile) {
      return;
    }
    const attack = this.acquireAttack();
    const length = Math.max(distance, waves.simulation.projectileRadiusPx);
    const travelSeconds = projectile ? distance / enemy.projectileSpeed : 0;
    Object.assign(attack, {
      id: this.createId("attack"),
      kind: projectile ? "enemy_projectile" : "weapon",
      x: enemy.x,
      y: enemy.y,
      originX: enemy.x,
      originY: enemy.y,
      targetX: this.playerX,
      targetY: this.playerY,
      vx: (this.playerX - enemy.x) / length * enemy.projectileSpeed,
      vy: (this.playerY - enemy.y) / length * enemy.projectileSpeed,
      radius: waves.simulation.projectileRadiusPx,
      remaining: travelSeconds,
      duration: travelSeconds,
      visualStartedAt: undefined,
      resolved: false,
      targetId: "player",
      sourceId: enemy.id,
      damage: enemy.collisionDamage,
      weaponId: undefined,
      attackKind: undefined,
      critical: false,
      enemyAttackKind: "projectile",
    });
    this.activeAttacks.push(attack);
    this.attackGrid.insert(attack);
  }

  private enterBossPhaseTwo(boss: EnemyEntity): void {
    const config = waves.boss.phaseTwo;
    boss.bossPhase = 2;
    boss.phaseTransitionRemaining = config.transitionSec;
    boss.warningRemaining = 0;
    boss.bossGlobalCooldown = 0;
    boss.fissureFollowupRemaining = -1;
    boss.meteorShotsRemaining = 0;
    for (let index = this.activeBossHazards.length - 1; index >= 0; index -= 1) {
      const hazard = this.activeBossHazards[index]!;
      if (hazard.sourceId === boss.id && hazard.phase === "warning") {
        this.releaseBossHazard(hazard, index);
      }
    }
    boss.moveSpeed *= config.moveSpeedMultiplier;
    boss.redAreaInterval *= config.redAreaIntervalMultiplier;
    boss.redAreaCooldown = boss.redAreaInterval;
    boss.barrageCooldown = config.ringBarrage.firstDelaySec;
    boss.barrageVolley = 0;
    boss.chargeState = "idle";
    boss.chargeCooldown = config.charge.firstDelaySec;
    boss.chargeHitApplied = false;
    this.bossPhaseReached = 2;
  }

  /**
   * Runs the phase-two transition, ring barrage, and charge. Returns true when the Boss is busy
   * (transitioning, winding up, or dashing) and the regular chase/contact/red-area logic must skip it.
   */
  private updateBossPhaseTwo(boss: EnemyEntity, deltaSeconds: number): boolean {
    const config = waves.boss.phaseTwo;
    if (boss.phaseTransitionRemaining > 0) {
      boss.phaseTransitionRemaining = Math.max(0, boss.phaseTransitionRemaining - deltaSeconds);
      return true;
    }

    this.updateBossWarning(boss, deltaSeconds);
    boss.barrageCooldown -= deltaSeconds;
    const scriptedSkillSequenceActive = boss.fissureFollowupRemaining >= 0 || boss.meteorShotsRemaining > 0;
    if (boss.barrageCooldown <= 0 && !scriptedSkillSequenceActive && boss.bossGlobalCooldown <= 0 &&
      !this.hasActiveBossTelegraph(boss) && boss.chargeState === "idle") {
      this.fireBossBarrage(boss);
      boss.barrageCooldown = config.ringBarrage.intervalSec;
      this.lockBossSkill(boss);
    }

    if (boss.chargeState === "idle") {
      boss.chargeCooldown -= deltaSeconds;
      if (boss.chargeCooldown > 0 || scriptedSkillSequenceActive || boss.bossGlobalCooldown > 0 ||
        this.hasActiveBossTelegraph(boss)) return false;
      const dx = this.playerX - boss.x;
      const dy = this.playerY - boss.y;
      const length = Math.hypot(dx, dy) || 1;
      const end = this.clampToArena({
        x: boss.x + dx / length * config.charge.distancePx,
        y: boss.y + dy / length * config.charge.distancePx,
      }, boss.radius);
      boss.chargeState = "windup";
      boss.chargeWindupRemaining = config.charge.windupSec;
      boss.chargeFromX = boss.x;
      boss.chargeFromY = boss.y;
      boss.chargeToX = end.x;
      boss.chargeToY = end.y;
      boss.chargeHitApplied = false;
      this.lockBossSkill(boss);
      return true;
    }

    if (boss.chargeState === "windup") {
      boss.chargeWindupRemaining = Math.max(0, boss.chargeWindupRemaining - deltaSeconds);
      if (boss.chargeWindupRemaining === 0) boss.chargeState = "dashing";
      return true;
    }

    const remainingX = boss.chargeToX - boss.x;
    const remainingY = boss.chargeToY - boss.y;
    const remaining = Math.hypot(remainingX, remainingY);
    const stepDistance = config.charge.speedPxPerSec * deltaSeconds;
    if (remaining <= stepDistance || remaining === 0) {
      boss.x = boss.chargeToX;
      boss.y = boss.chargeToY;
    } else {
      boss.x += remainingX / remaining * stepDistance;
      boss.y += remainingY / remaining * stepDistance;
    }
    if (!boss.chargeHitApplied &&
      Math.hypot(this.playerX - boss.x, this.playerY - boss.y) <=
        boss.radius + waves.simulation.playerRadiusPx) {
      boss.chargeHitApplied = true;
      this.damagePlayer(config.charge.damage, boss, "boss_charge");
    }
    if (boss.x === boss.chargeToX && boss.y === boss.chargeToY) {
      const settled = this.pushOutOfPillars({ x: boss.x, y: boss.y }, boss.radius);
      boss.x = settled.x;
      boss.y = settled.y;
      boss.chargeState = "idle";
      boss.chargeCooldown = config.charge.intervalSec;
    }
    return true;
  }

  private fireBossBarrage(boss: EnemyEntity): void {
    const barrage = waves.boss.phaseTwo.ringBarrage;
    const angularStep = Math.PI * 2 / barrage.projectileCount;
    const baseAngle = boss.barrageVolley * barrage.volleyRotationRatio * angularStep;
    boss.barrageVolley += 1;
    const lifetime = barrage.rangePx / barrage.projectileSpeedPxPerSec;
    for (let index = 0; index < barrage.projectileCount; index += 1) {
      const angle = baseAngle + index * angularStep;
      const directionX = Math.cos(angle);
      const directionY = Math.sin(angle);
      const startX = boss.x + directionX * boss.radius;
      const startY = boss.y + directionY * boss.radius;
      const attack = this.acquireAttack();
      Object.assign(attack, {
        ...createAttack(),
        id: this.createId("barrage"),
        kind: "enemy_projectile",
        x: startX,
        y: startY,
        originX: startX,
        originY: startY,
        targetX: startX + directionX * barrage.rangePx,
        targetY: startY + directionY * barrage.rangePx,
        vx: directionX * barrage.projectileSpeedPxPerSec,
        vy: directionY * barrage.projectileSpeedPxPerSec,
        radius: waves.simulation.projectileRadiusPx,
        remaining: lifetime,
        duration: lifetime,
        targetId: "player",
        sourceId: boss.id,
        damage: barrage.damage,
        enemyAttackKind: "boss_barrage",
      });
      this.activeAttacks.push(attack);
      this.attackGrid.insert(attack);
    }
  }

  private rebuildSpatialGrid(): void {
    this.spatialGrid.clear();
    for (const enemy of this.activeEnemies) {
      this.spatialGrid.insert(enemy);
    }
  }

  private updatePlants(deltaSeconds: number): void {
    for (let index = this.activePlants.length - 1; index >= 0; index -= 1) {
      const plant = this.activePlants[index]!;
      plant.remaining -= deltaSeconds;
      plant.attackCooldown -= deltaSeconds;
      if (plant.remaining <= 0) {
        this.releasePlant(plant, index);
        continue;
      }
      if (plant.attackCooldown > 0) {
        continue;
      }
      plant.attackCooldown += plant.attackInterval;
      const target = this.nearestEnemy(
        this.spatialGrid.queryCircle(plant.x, plant.y, plant.attackRange),
        plant.x,
        plant.y,
      );
      if (target) {
        const targetKind = target.kind as TargetKind;
        const result = this.skillController.resolvePlantHit(plant.damagePerHit, targetKind);
        this.applyDamageToEnemy(target, result.damage, "plant", false);
      }
    }
  }

  private advanceWeapons(deltaSeconds: number): void {
    const targets: CombatTarget[] = this.spatialGrid
      .queryCircle(
        this.playerX,
        this.playerY,
        Math.max(
          waves.simulation.weaponTargetQueryRadiusPx,
          this.inventory.getOwnedLevel("w_fireball") === undefined
            ? 0
            : this.inventory.getWeaponStats("w_fireball").maxRangePx ?? 0,
        ),
      )
      .map((enemy) => ({
        id: enemy.id,
        position: { x: enemy.x, y: enemy.y },
        radiusPx: enemy.radius,
      }));
    if (this.activeTask?.kind === "destroy_crystal" && this.activeTask.health > 0) {
      targets.push({
        id: this.activeTask.targetId,
        position: { x: this.activeTask.x, y: this.activeTask.y },
        radiusPx: waves.simulation.crystalRadiusPx,
      });
    }
    const stats = this.playerStats.stats;
    const attacks = this.weaponCombat.advance(deltaSeconds, stats, {
      playerPosition: { x: this.playerX, y: this.playerY },
      movementDirection: { x: this.headingX, y: this.headingY },
      arenaBounds: this.arenaBounds,
      visibleBounds: {
        left: Math.max(this.arenaBounds.left, this.playerX - this.viewportWidth / 2),
        right: Math.min(this.arenaBounds.right, this.playerX + this.viewportWidth / 2),
        top: Math.max(this.arenaBounds.top, this.playerY - this.viewportHeight / 2),
        bottom: Math.min(this.arenaBounds.bottom, this.playerY + this.viewportHeight / 2),
      },
      targets,
      onCast: (cast) => this.enqueueWeaponVisual(cast),
    });
    for (const attack of attacks) {
      this.enqueueWeaponAttack(attack);
    }
  }

  private enqueueWeaponVisual(cast: WeaponCast): void {
    const attack = this.acquireAttack();
    const isFireball = cast.attackKind === "fireball";
    const dx = cast.targetPosition.x - cast.origin.x;
    const dy = cast.targetPosition.y - cast.origin.y;
    const targetDistance = Math.hypot(dx, dy);
    const projectileSpeed = cast.projectileSpeedPxPerSec ?? 0;
    Object.assign(attack, {
      id: this.createId("attack"),
      kind: "weapon",
      x: cast.origin.x,
      y: cast.origin.y,
      originX: cast.origin.x,
      originY: cast.origin.y,
      targetX: cast.targetPosition.x,
      targetY: cast.targetPosition.y,
      radius: cast.sizePx,
      remaining: cast.durationSeconds,
      duration: cast.durationSeconds,
      visualStartedAt: isFireball ? undefined : this.elapsedSeconds,
      resolved: cast.attackKind !== "meteor" && !isFireball,
      targetId: "",
      sourceId: "",
      damage: cast.damage ?? 0,
      weaponId: cast.weaponId,
      attackKind: cast.attackKind,
      critical: cast.critical ?? false,
      projectileRadius: cast.projectileRadiusPx ?? 0,
      vx: isFireball && targetDistance > 0 ? dx / targetDistance * projectileSpeed : 0,
      vy: isFireball && targetDistance > 0 ? dy / targetDistance * projectileSpeed : 0,
    });
    this.activeAttacks.push(attack);
    this.attackGrid.insert(attack);
  }

  private enqueueWeaponAttack(event: WeaponDamageEvent): void {
    const target = this.activeEnemies.find((enemy) => enemy.id === event.targetId);
    const taskTarget = event.targetId === this.activeTask?.targetId ? this.activeTask : undefined;
    const targetPosition = target
      ? { x: target.x, y: target.y }
      : taskTarget ? { x: taskTarget.x, y: taskTarget.y } : { x: this.playerX, y: this.playerY };
    const weaponStats = this.inventory.getWeaponStats(event.weaponId);
    const attack = this.acquireAttack();
    Object.assign(attack, {
      id: this.createId("attack"),
      kind: "weapon",
      x: this.playerX,
      y: this.playerY,
      originX: this.playerX,
      originY: this.playerY,
      targetX: targetPosition.x,
      targetY: targetPosition.y,
      vx: 0,
      vy: 0,
      radius: weaponStats.sizePx,
      remaining: event.impactDelaySec,
      duration: event.impactDelaySec,
      visualStartedAt: undefined,
      resolved: false,
      targetId: event.targetId,
      sourceId: "",
      damage: event.damage,
      weaponId: event.weaponId,
      attackKind: event.attackKind,
      critical: event.critical,
    });
    this.activeAttacks.push(attack);
    this.attackGrid.insert(attack);
    if (event.impactDelaySec === 0) {
      if (target) {
        this.resolveWeaponAttack(attack, target);
      } else if (taskTarget?.kind === "destroy_crystal") {
        taskTarget.health = Math.max(0, taskTarget.health - event.damage);
        this.recordDamage("weapon", event.damage, event.weaponId);
        this.createDamageText(
          taskTarget.x,
          taskTarget.y,
          event.damage,
          "weapon",
          event.critical,
        );
      }
      if (!isVisibleAttack(attack)) {
        this.releaseAttack(attack, this.activeAttacks.length - 1);
      } else {
        attack.resolved = true;
        attack.duration = waves.simulation.attackVisualLifetimeSec;
        attack.remaining = waves.simulation.attackVisualLifetimeSec;
      }
    }
  }

  private updateAttacks(deltaSeconds: number): void {
    for (let index = this.activeAttacks.length - 1; index >= 0; index -= 1) {
      const attack = this.activeAttacks[index]!;
      if (attack.attackKind === "fireball" && !attack.resolved) {
        this.updateFireballAttack(attack, index, deltaSeconds);
        continue;
      }
      if (attack.visualStartedAt !== undefined) {
        const age = this.elapsedSeconds - attack.visualStartedAt;
        attack.remaining = attack.duration - age;
        if (attack.attackKind === "meteor" && age >= waves.simulation.meteorWarningSec - Number.EPSILON * this.elapsedSeconds) {
          attack.resolved = true;
        }
        if (attack.remaining <= 0) this.releaseAttack(attack, index);
        continue;
      }
      if (attack.kind === "enemy_projectile") {
        this.attackGrid.remove(attack);
        attack.x += attack.vx * deltaSeconds;
        attack.y += attack.vy * deltaSeconds;
        attack.remaining -= deltaSeconds;
        if (waves.simulation.arenaObstacles.some((obstacle) =>
          distanceBetween(attack, obstacle) <= attack.radius + obstacle.radiusPx,
        )) {
          this.releaseAttack(attack, index);
          continue;
        }
        this.attackGrid.insert(attack);
        const distance = Math.hypot(this.playerX - attack.x, this.playerY - attack.y);
        if (distance <= attack.radius + waves.simulation.playerRadiusPx) {
          const source = this.activeEnemies.find((enemy) => enemy.id === attack.sourceId);
          this.damagePlayer(
            attack.damage,
            source,
            attack.enemyAttackKind === "boss_barrage" ? "boss_barrage" : "projectile",
          );
          this.releaseAttack(attack, index);
        } else if (attack.remaining <= 0) {
          this.releaseAttack(attack, index);
        }
        continue;
      }

      if (attack.resolved) {
        attack.remaining -= deltaSeconds;
        if (attack.remaining <= 0) {
          this.releaseAttack(attack, index);
        }
        continue;
      }

      attack.remaining -= deltaSeconds;
      const progress = attack.duration > 0
        ? clamp(1 - attack.remaining / attack.duration, 0, 1)
        : 1;
      this.attackGrid.remove(attack);
      attack.x = attack.originX + (attack.targetX - attack.originX) * progress;
      attack.y = attack.originY + (attack.targetY - attack.originY) * progress;
      this.attackGrid.insert(attack);
      if (attack.remaining <= 0) {
        const target = this.activeEnemies.find((enemy) => enemy.id === attack.targetId);
        const taskTarget = this.activeTask?.targetId === attack.targetId
          ? this.activeTask
          : undefined;
        if (target) {
          this.resolveWeaponAttack(attack, target);
        } else if (taskTarget?.kind === "destroy_crystal") {
          taskTarget.health = Math.max(0, taskTarget.health - attack.damage);
          this.recordDamage("weapon", attack.damage, attack.weaponId);
          this.createDamageText(taskTarget.x, taskTarget.y, attack.damage, "weapon", attack.critical);
        }
        if (!isVisibleAttack(attack)) {
          this.releaseAttack(attack, index);
        } else {
          attack.resolved = true;
          attack.duration = waves.simulation.attackVisualLifetimeSec;
          attack.remaining = waves.simulation.attackVisualLifetimeSec;
        }
      }
    }
  }

  private updateFireballAttack(
    attack: AttackEntity,
    index: number,
    deltaSeconds: number,
  ): void {
    const start = { x: attack.x, y: attack.y };
    const travelSeconds = Math.min(deltaSeconds, attack.remaining);
    const end = {
      x: attack.x + attack.vx * travelSeconds,
      y: attack.y + attack.vy * travelSeconds,
    };
    const segmentLength = distanceBetween(start, end);
    const maximumEnemyRadius = Math.max(
      waves.boss.radiusPx,
      ...waves.enemyTypes.map((enemy) => enemy.radiusPx),
    );
    const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const candidates = this.spatialGrid.queryCircle(
      midpoint.x,
      midpoint.y,
      segmentLength / 2 + attack.projectileRadius + maximumEnemyRadius,
    );
    let impact: { fraction: number; x: number; y: number } | undefined;
    const considerTarget = (x: number, y: number, targetRadius: number): void => {
      const fraction = segmentCircleIntersectionFraction(
        start,
        end,
        { x, y },
        attack.projectileRadius + targetRadius,
      );
      if (fraction === undefined || (impact && fraction >= impact.fraction)) return;
      impact = {
        fraction,
        x: start.x + (end.x - start.x) * fraction,
        y: start.y + (end.y - start.y) * fraction,
      };
    };
    for (const enemy of candidates) considerTarget(enemy.x, enemy.y, enemy.radius);
    if (this.activeTask?.kind === "destroy_crystal") {
      considerTarget(this.activeTask.x, this.activeTask.y, waves.simulation.crystalRadiusPx);
    }

    this.attackGrid.remove(attack);
    if (impact) {
      attack.x = impact.x;
      attack.y = impact.y;
      this.detonateFireball(attack);
      this.attackGrid.insert(attack);
      return;
    }

    attack.x = end.x;
    attack.y = end.y;
    attack.remaining -= deltaSeconds;
    if (attack.remaining <= 0) {
      this.releaseAttack(attack, index);
      return;
    }
    this.attackGrid.insert(attack);
  }

  private detonateFireball(attack: AttackEntity): void {
    const impact = { x: attack.x, y: attack.y };
    const targets = [...this.activeEnemies].filter((enemy) =>
      distanceBetween(impact, enemy) <= attack.radius + enemy.radius,
    );
    for (const enemy of targets) this.resolveWeaponAttack(attack, enemy);

    const crystal = this.activeTask;
    if (crystal?.kind === "destroy_crystal" &&
      distanceBetween(impact, crystal) <= attack.radius + waves.simulation.crystalRadiusPx) {
      crystal.health = Math.max(0, crystal.health - attack.damage);
      this.recordDamage("weapon", attack.damage, attack.weaponId);
      this.createDamageText(crystal.x, crystal.y, attack.damage, "weapon", attack.critical);
    }

    const visualDuration = this.inventory.getWeaponStats("w_fireball").explosionVisualDurationSec ??
      waves.simulation.attackVisualLifetimeSec;
    attack.resolved = true;
    attack.visualStartedAt = this.elapsedSeconds;
    attack.duration = visualDuration;
    attack.remaining = visualDuration;
  }

  private resolveWeaponAttack(
    attack: AttackEntity,
    target: EnemyEntity,
  ): void {
    this.applyDamageToEnemy(target, attack.damage, "weapon", attack.critical, attack.weaponId);
    const directResult = this.skillController.resolveDirectWeaponHit(attack.damage);
    const talentLifestealPct = Math.max(
      0,
      this.playerStats.stats.lifestealPct - this.playerStats.stats.layers.skills.lifestealPct,
    );
    const talentHealingApplied = this.playerStats.heal(
      attack.damage * (talentLifestealPct / PERCENT_DENOMINATOR),
    );
    const healingApplied = directResult.healingApplied + talentHealingApplied;
    if (healingApplied > 0) {
      this.createDamageText(this.playerX, this.playerY, healingApplied, "weapon", false);
    }
  }

  private applyDamageToEnemy(
    enemy: EnemyEntity,
    damage: number,
    source: BattleDamageTextSource,
    critical: boolean,
    weaponId = "",
  ): void {
    if ((enemy.selfDestructAt !== undefined && source !== "self_destruct") ||
      enemy.phaseTransitionRemaining > 0 ||
      !this.activeEnemies.includes(enemy)) {
      return;
    }
    const applied = Math.min(enemy.health, Math.max(0, damage * enemy.incomingDamageMultiplier));
    enemy.health -= applied;
    if (source !== "self_destruct") this.recordDamage(source, applied, weaponId);
    this.createDamageText(enemy.x, enemy.y, applied, source, critical);
    if (enemy.health <= 0) {
      this.killEnemy(enemy);
    } else if (enemy.bossPhase === 1 &&
      enemy.health <= enemy.maxHealth * waves.boss.phaseTwo.triggerHealthPct / PERCENT_DENOMINATOR) {
      this.enterBossPhaseTwo(enemy);
    }
  }

  private killEnemy(enemy: EnemyEntity): void {
    const index = this.activeEnemies.indexOf(enemy);
    if (index < 0) {
      return;
    }
    const isBoss = enemy.kind === "boss";
    const isElite = enemy.kind === "elite";
    this.activeEnemies.splice(index, 1);
    this.spatialGrid.remove(enemy);
    this.enemyPool.release(enemy);
    this.killCount += 1;
    this.metaGoldEarned += enemy.goldDrop;
    if (isBoss) {
      this.bossKillSeconds = this.elapsedSeconds - enemy.bossSpawnTime;
      this.grantExperience(enemy.experienceDrop);
      this.finish(this.playerStats.currentHp > 0 ? "victory" : "defeat");
      return;
    }

    this.spawnExperienceOrb(enemy.x, enemy.y, enemy.experienceDrop);

    if (this.activeTask?.kind === "kill_enemies_in_zone") {
      const withinZone =
        Math.hypot(this.playerX - this.activeTask.x, this.playerY - this.activeTask.y) <=
        this.activeTask.radius;
      if (withinZone) {
        this.activeTask.kills += 1;
      }
    }
    if (isElite) {
      this.spawnEliteDrop(enemy.x, enemy.y);
    }
  }

  private spawnExperienceOrb(x: number, y: number, value: number): void {
    if (value <= 0) return;
    const config = waves.simulation;
    if (this.activeExperienceOrbCount >= config.maxActiveExperienceOrbs) {
      const position = { x, y };
      const closest = (candidates: readonly ExperienceOrbEntity[]) => {
        let nearest: ExperienceOrbEntity | undefined;
        let nearestDistance = Number.POSITIVE_INFINITY;
        for (const orb of candidates) {
          if (orb.kind !== "experience") continue;
          const distance = distanceSquared(orb, position);
          if (distance >= nearestDistance) continue;
          nearest = orb;
          nearestDistance = distance;
        }
        return nearest;
      };
      const nearby = this.orbGrid.queryCircle(x, y, config.experienceOrbMerge.mergeSearchRadiusPx);
      const orb = closest(nearby) ?? closest(this.activeOrbs);
      if (orb) {
        orb.value += value;
        return;
      }
    }

    const orb = this.orbPool.acquire();
    Object.assign(orb, {
      id: this.createId("orb"),
      ...this.pushOutOfPillars({ x, y }, config.projectileRadiusPx),
      radius: config.projectileRadiusPx,
      value,
      kind: "experience",
    });
    this.activeOrbs.push(orb);
    this.activeExperienceOrbCount += 1;
    this.orbGrid.insert(orb);
  }

  private spawnEliteDrop(x: number, y: number): void {
    const safePosition = this.pushOutOfPillars(
      { x, y },
      waves.simulation.projectileRadiusPx,
    );
    const phase = waves.phases.find((candidate) =>
      candidate.eliteGuaranteedDropChoice?.length,
    );
    const choices = phase?.eliteGuaranteedDropChoice ?? ["experience_magnet", "healing_orb"];
    const count = phase?.eliteGuaranteedDropCount ?? 1;
    for (let index = 0; index < count; index += 1) {
      const kind = this.pick(choices) as "experience_magnet" | "healing_orb";
      const drop = this.orbPool.acquire();
      Object.assign(drop, {
        id: this.createId("elite-drop"),
        x: safePosition.x,
        y: safePosition.y,
        radius: waves.simulation.projectileRadiusPx,
        value: 0,
        kind,
      });
      this.activeOrbs.push(drop);
      this.orbGrid.insert(drop);
    }
  }

  private updateExperienceOrbs(deltaSeconds: number): void {
    void deltaSeconds;
    const nearbyOrbs = this.orbGrid.queryCircle(
      this.playerX,
      this.playerY,
      this.playerStats.stats.pickupRadiusPx,
    );
    for (const orb of nearbyOrbs) {
      const index = this.activeOrbs.indexOf(orb);
      if (index < 0) {
        continue;
      }
      const value = orb.value;
      const kind = orb.kind;
      this.releaseOrb(orb, index);
      if (kind === "experience") {
        this.grantExperience(value);
      } else if (kind === "experience_magnet") {
        this.collectAllExperienceOrbs();
      } else {
        this.playerStats.heal(
          this.playerStats.maxHp * waves.rewards.eliteHealingPctOfMaxHp / PERCENT_DENOMINATOR,
        );
      }
    }
  }

  private collectAllExperienceOrbs(): void {
    for (let index = this.activeOrbs.length - 1; index >= 0; index -= 1) {
      const orb = this.activeOrbs[index]!;
      if (orb.kind !== "experience") {
        continue;
      }
      this.releaseOrb(orb, index);
      this.grantExperience(orb.value);
    }
  }

  private updateDamageTexts(deltaSeconds: number): void {
    for (let index = this.activeDamageTexts.length - 1; index >= 0; index -= 1) {
      const text = this.activeDamageTexts[index]!;
      text.remaining -= deltaSeconds;
      if (text.remaining <= 0) {
        this.damageTextGrid.remove(text);
        this.damageTextPool.release(text);
        this.activeDamageTexts.splice(index, 1);
      }
    }
  }

  private createDamageText(
    x: number,
    y: number,
    damage: number,
    source: BattleDamageTextSource,
    critical: boolean,
  ): void {
    if (this.activeDamageTexts.length >= waves.simulation.maxActiveDamageTexts) {
      const oldest = this.activeDamageTexts.shift()!;
      this.damageTextGrid.remove(oldest);
      this.damageTextPool.release(oldest);
    }
    const text = this.damageTextPool.acquire();
    Object.assign(text, {
      id: this.createId("damage"),
      x,
      y,
      radius: 0,
      damage,
      source,
      critical,
      remaining: waves.simulation.damageTextLifetimeSec,
    });
    this.activeDamageTexts.push(text);
    this.damageTextGrid.insert(text);
  }

  private updateTask(deltaSeconds: number): void {
    if (!this.activeTask) {
      return;
    }
    this.activeTask.remaining -= deltaSeconds;
    const task = this.activeTask;
    if (task.kind === "stand_in_zone") {
      if (Math.hypot(this.playerX - task.x, this.playerY - task.y) <= task.radius) {
        task.progress += deltaSeconds;
      }
      if (task.progress >= task.requiredProgress) {
        this.completeTask();
      }
    } else if (task.kind === "destroy_crystal" && task.health <= 0) {
      this.completeTask();
    } else if (task.kind === "kill_enemies_in_zone" && task.kills >= task.requiredKills) {
      this.completeTask();
    }
    if (this.activeTask && this.activeTask.remaining <= 0) {
      this.timedOutTaskIds.push(this.activeTask.definitionId);
      this.activeTask = undefined;
      this.timedOutTaskCount += 1;
    }
  }

  private spawnScheduledTask(): void {
    if (this.activeTask || this.nextTaskIndex >= tasksConfig.refreshTimesSec.length) {
      return;
    }
    const refreshTime = tasksConfig.refreshTimesSec[this.nextTaskIndex]!;
    if (this.elapsedSeconds < refreshTime) {
      return;
    }
    const definitions = tasksConfig.tasks;
    const definition = definitions[this.nextTaskIndex % definitions.length]!;
    const definitionRadius = definition.radiusPx ?? waves.simulation.crystalRadiusPx;
    const spawnPosition = this.randomSpawnPosition(
      tasksConfig.spawnDistanceFromPlayerPx,
      definitionRadius,
    );
    const taskRound = this.nextTaskIndex + 1;
    const crystalHealth = definition.crystalHealth
      ? definition.crystalHealth.baseHpPerRoundSquared * Math.pow(taskRound, 2)
      : 0;
    const requiredKills = definition.requiredKills
      ? definition.requiredKills.baseKills + definition.requiredKills.killsPerRound * taskRound
      : 0;
    this.activeTask = {
      targetId: definition.id === "t_crystal" ? this.createId("crystal") : "",
      round: taskRound,
      definitionId: definition.id,
      name: definition.name,
      kind: definition.kind,
      x: spawnPosition.x,
      y: spawnPosition.y,
      radius: definitionRadius,
      remaining: definition.timeoutSec,
      progress: 0,
      requiredProgress: definition.requiredStandingSec ?? definition.timeoutSec,
      health: crystalHealth,
      maxHealth: crystalHealth,
      kills: 0,
      requiredKills,
    };
    this.nextTaskIndex += 1;
  }

  private completeTask(): void {
    if (!this.activeTask) {
      return;
    }
    const completedTaskId = this.activeTask.definitionId;
    this.activeTask = undefined;
    this.completedTaskCount += 1;
    this.completedTaskIds.push(completedTaskId);
    this.metaGoldEarned += waves.rewards.goldPerTaskCompletion;
    this.playerStats.heal(
      this.playerStats.maxHp * tasksConfig.rewards.healPct / PERCENT_DENOMINATOR,
    );
    this.temporaryLuckBonus += tasksConfig.rewards.temporaryLuckBonus;
    this.refreshPlayerStats();
    this.modalQueue.push({ kind: "treasure" });
    this.showNextModal();
  }

  private snapshotTask(task: ActiveTask): BattleTaskSnapshot {
    const dx = task.x - this.playerX;
    const dy = task.y - this.playerY;
    const distance = Math.hypot(dx, dy);
    return Object.freeze({
      id: task.definitionId,
      ...(task.targetId ? { targetId: task.targetId } : {}),
      name: task.name,
      position: Object.freeze({ x: task.x, y: task.y }),
      radiusPx: task.radius,
      round: task.round,
      directionFromPlayer: Object.freeze({
        x: distance > 0 ? dx / distance : 0,
        y: distance > 0 ? dy / distance : 0,
      }),
      secondsRemaining: Math.max(0, task.remaining),
      progress: task.kind === "stand_in_zone" ? task.progress : task.kills,
      requiredProgress: task.kind === "stand_in_zone" ? task.requiredProgress : task.requiredKills,
      ...(task.kind === "destroy_crystal"
        ? { currentHealth: task.health, maxHealth: task.maxHealth }
        : {}),
      ...(task.kind === "kill_enemies_in_zone"
        ? { currentKills: task.kills, requiredKills: task.requiredKills }
        : {}),
    });
  }

  private showNextModal(): void {
    if (this.outcome !== "running" || this.activeModal || this.clock.isPaused) {
      return;
    }
    while (this.modalQueue.length > 0) {
      const request = this.modalQueue.shift()!;
      if (request.kind === "skill") {
        const prompt = this.skillController.getSelectionPrompt();
        if (!prompt) {
          continue;
        }
        if (this.autoPlay) {
          this.autoSelectSkill(request);
          continue;
        }
        this.activeModalRequest = request;
        this.activeModal = {
          type: "skill_choice",
          availableSkillIds: prompt.availableSkillIds,
          choiceCount: request.choiceCount,
          playerLevel: request.playerLevel,
        };
        this.clock.pause();
        return;
      }
      if (request.kind === "upgrade") {
        const cards = this.upgradeDraft.createStandardOffer(
          request.playerLevel,
          this.playerStats.stats.luck,
          this.playerStats.stats,
        );
        if (this.autoPlay) {
          this.autoSelectCard(cards);
          continue;
        }
        this.activeModalRequest = request;
        this.activeModal = { type: "upgrade_choice", cards };
        this.clock.pause();
        return;
      }
      const cards = this.upgradeDraft.createTreasureOffer(
        this.playerStats.stats.luck,
        this.playerStats.stats,
      );
      if (this.autoPlay) {
        this.autoSelectCard(cards);
        continue;
      }
      this.activeModalRequest = request;
      this.activeModal = { type: "treasure_choice", cards };
      this.clock.pause();
      return;
    }
  }

  private autoSelectCard(cards: readonly UpgradeCard[]): void {
    const weapon = cards.find((card) => card.type === "weapon");
    const lowHealth =
      this.playerStats.currentHp / this.playerStats.maxHp <
      waves.simulation.lowHealthRatioForHealingPriority;
    const buffPriority = lowHealth
      ? ["b_regen", "b_hp", "b_dmg", "b_atk", "b_aspd", "b_crit", "b_cdmg", "b_luck"]
      : ["b_dmg", "b_atk", "b_aspd", "b_regen", "b_hp", "b_crit", "b_cdmg", "b_luck"];
    const buff = cards
      .filter((card) => card.type === "buff")
      .sort((left, right) => {
        if (left.type !== "buff" || right.type !== "buff") {
          return 0;
        }
        return buffPriority.indexOf(left.buffId) - buffPriority.indexOf(right.buffId);
      })[0];
    const card = lowHealth && buff ? buff : weapon ?? buff ?? cards[0];
    if (card) {
      this.upgradeDraft.selectCard(card.cardId);
      this.refreshPlayerStats();
    }
  }

  private autoSelectSkill(request: Extract<ModalRequest, { kind: "skill" }>): void {
    const prompt = this.skillController.getSelectionPrompt();
    if (!prompt) {
      return;
    }
    const selectedCount = this.skillController.getStatuses().length;
    const preferred = this.skillLoadout[selectedCount];
    const skillId = prompt.availableSkillIds.includes(preferred)
      ? preferred
      : prompt.availableSkillIds[0];
    if (skillId) {
      this.skillController.selectSkill(skillId);
    }
    void request;
  }

  private completeModalRequest(): void {
    this.activeModal = undefined;
    this.activeModalRequest = undefined;
    if (this.clock.isPaused) {
      this.clock.resume();
    }
    this.showNextModal();
  }

  private refreshPlayerStats(): void {
    const buffs: BuffStack[] = [...this.upgradeDraft.collectedBuffs];
    const input: PlayerStatsInput = {
      playerLevel: this.experience.currentLevel,
      talentLevels: this.talentLevels,
      buffs,
      activeSkillIds: [...this.playerStats.activeSkillIds],
      temporaryLuckBonus: this.temporaryLuckBonus,
    };
    this.playerStats.updateInput(input);
  }

  private activateReadySkills(): void {
    for (const status of this.skillController.getStatuses()) {
      if (status.phase === "ready" && this.skillController.activate(status.skillId)) {
        this.consumeSkillEvents();
      }
    }
  }

  private consumeSkillEvents(): void {
    const events = this.skillController.consumeEvents();
    for (const event of events) {
      this.handleSkillEvent(event);
    }
  }

  private handleSkillEvent(event: SkillEvent): void {
    if (event.type === "experience_magnet") {
      this.collectAllExperienceOrbs();
      return;
    }
    const count = event.plants.length;
    event.plants.forEach((data, index) => {
      const angle = (index / Math.max(1, count)) * Math.PI * 2;
      const plant = this.plantPool.acquire();
      Object.assign(plant, {
        id: this.createId("plant"),
        x: this.playerX + Math.cos(angle) * (data.attackRangePx * waves.simulation.plantRingRadiusFractionOfAttackRange),
        y: this.playerY + Math.sin(angle) * (data.attackRangePx * waves.simulation.plantRingRadiusFractionOfAttackRange),
        radius: data.attackRangePx,
        radiusMultiplier: data.radiusMultiplier,
        damagePerHit: data.damagePerHit,
        attackRange: data.attackRangePx,
        attackInterval: data.attackIntervalSec,
        attackCooldown: data.attackIntervalSec,
        remaining: data.lifetimeSec,
      });
      this.activePlants.push(plant);
      this.plantGrid.insert(plant);
    });
  }

  private damagePlayer(
    baseDamage: number,
    attacker?: EnemyEntity,
    source: BattlePlayerDamageSource = "collision",
    alreadyMitigated = false,
  ): void {
    if (source === "collision" && attacker?.kind === "normal" &&
      this.playerContactInvulnerabilityRemaining > 0) {
      return;
    }
    const damage = alreadyMitigated
      ? baseDamage
      : baseDamage * this.playerStats.stats.incomingDamageMultiplier;
    const appliedDamage = this.playerStats.applyDamage(damage);
    if (source === "collision" && attacker?.kind === "normal" && appliedDamage > 0) {
      this.playerContactInvulnerabilityRemaining =
        waves.simulation.playerContactInvulnerabilitySec;
    }
    this.damageTakenBySource[source] += appliedDamage;
    if (attacker && attacker.health > 0) {
      const reflectionDamage = this.skillController.resolveReflectionDamage(
        attacker.kind as TargetKind,
      );
      if (reflectionDamage > 0) {
        this.applyDamageToEnemy(attacker, reflectionDamage, "reflection", false);
      }
    }
  }

  private nearestEnemy(enemies: readonly EnemyEntity[], x: number, y: number): EnemyEntity | undefined {
    return enemies.reduce<EnemyEntity | undefined>((nearest, enemy) => {
      if (!nearest) {
        return enemy;
      }
      const distance = Math.hypot(enemy.x - x, enemy.y - y);
      const nearestDistance = Math.hypot(nearest.x - x, nearest.y - y);
      return distance < nearestDistance ? enemy : nearest;
    }, undefined);
  }

  private recordDamage(source: BattleDamageSource, damage: number, weaponId = ""): void {
    this.damageBySource[source] += damage;
    if (source === "weapon" && weaponId) {
      this.damageByWeapon[weaponId] = (this.damageByWeapon[weaponId] ?? 0) + damage;
    }
  }

  private updatePeakVisibleEntityCount(): void {
    const halfWidth = this.viewportWidth / 2;
    const halfHeight = this.viewportHeight / 2;
    const playerX = this.playerX;
    const playerY = this.playerY;
    const visible = (x: number, y: number, radius: number): boolean =>
      Math.abs(x - playerX) <= halfWidth + radius &&
      Math.abs(y - playerY) <= halfHeight + radius;
    let count = 0;
    for (const enemy of this.activeEnemies) if (visible(enemy.x, enemy.y, enemy.radius)) count += 1;
    for (const attack of this.activeAttacks) if (visible(attack.x, attack.y, attack.radius)) count += 1;
    for (const plant of this.activePlants) if (visible(plant.x, plant.y, 0)) count += 1;
    for (const orb of this.activeOrbs) if (visible(orb.x, orb.y, orb.radius)) count += 1;
    for (const text of this.activeDamageTexts) if (visible(text.x, text.y, 0)) count += 1;
    if (count > this.peakVisibleEntityCount) this.peakVisibleEntityCount = count;
  }

  private validateNumericalState(): void {
    const fault = this.findNumericFault();
    if (fault === undefined) {
      this.lastFinitePlayerX = this.playerX;
      this.lastFinitePlayerY = this.playerY;
      this.lastFinitePlayerHp = this.playerStats.currentHp;
      return;
    }
    if (this.numericGuard === "throw") {
      throw new Error(`Battle state contains a non-finite number (${fault})`);
    }
    this.numericFaultCountValue += 1;
    this.repairNumericState();
    this.onNumericFault?.(fault);
  }

  private findNumericFault(): string | undefined {
    const finite = Number.isFinite;
    if (!finite(this.elapsedSeconds)) return "elapsedSeconds";
    if (!finite(this.playerX) || !finite(this.playerY)) return "player.position";
    if (!finite(this.playerStats.currentHp) || !finite(this.playerStats.maxHp)) return "player.hp";
    if (!finite(this.playerStats.stats.finalDamageMultiplier)) return "player.finalDamageMultiplier";
    for (const value of Object.values(this.damageBySource)) if (!finite(value)) return "damageBySource";
    for (const value of Object.values(this.damageTakenBySource)) if (!finite(value)) return "damageTakenBySource";
    for (const value of Object.values(this.damageByWeapon)) if (!finite(value)) return "damageByWeapon";
    for (const enemy of this.activeEnemies) {
      if (!isFiniteEnemy(enemy)) return `enemy:${enemy.id}`;
    }
    for (const attack of this.activeAttacks) {
      if (!isFiniteAttack(attack)) return `attack:${attack.id}`;
    }
    for (const hazard of this.activeBossHazards) {
      if (!finite(hazard.x) || !finite(hazard.y) || !finite(hazard.radius) ||
        !finite(hazard.rotationDeg) || !finite(hazard.remaining) || !finite(hazard.duration)) {
        return `bossHazard:${hazard.id}`;
      }
    }
    for (const rift of this.activeSpawnRifts) {
      if (!finite(rift.x) || !finite(rift.y) || !finite(rift.remaining) ||
        !finite(rift.duration) || !finite(rift.radius)) return `rift:${rift.id}`;
    }
    for (const plant of this.activePlants) {
      if (!finite(plant.x) || !finite(plant.y) || !finite(plant.remaining) ||
        !finite(plant.damagePerHit) || !finite(plant.attackCooldown)) return `plant:${plant.id}`;
    }
    for (const orb of this.activeOrbs) if (!finite(orb.value)) return `orb:${orb.id}`;
    for (const text of this.activeDamageTexts) {
      if (!finite(text.x) || !finite(text.y) || !finite(text.damage) || !finite(text.remaining)) {
        return `damageText:${text.id}`;
      }
    }
    const task = this.activeTask;
    if (task && (!finite(task.x) || !finite(task.y) || !finite(task.remaining) ||
      !finite(task.progress) || !finite(task.health))) return `task:${task.definitionId}`;
    return undefined;
  }

  /** Removes or restores corrupted state so a released build keeps running. */
  private repairNumericState(): void {
    const finite = Number.isFinite;
    if (!finite(this.playerX) || !finite(this.playerY)) {
      this.playerX = this.lastFinitePlayerX;
      this.playerY = this.lastFinitePlayerY;
      this.prevPlayerX = this.playerX;
      this.prevPlayerY = this.playerY;
    }
    if (!finite(this.playerStats.currentHp)) {
      this.playerStats.setCurrentHp(this.lastFinitePlayerHp);
    }
    for (const key of Object.keys(this.damageBySource) as BattleDamageSource[]) {
      if (!finite(this.damageBySource[key])) this.damageBySource[key] = 0;
    }
    for (const key of Object.keys(this.damageByWeapon)) {
      if (!finite(this.damageByWeapon[key]!)) this.damageByWeapon[key] = 0;
    }
    for (const key of Object.keys(this.damageTakenBySource) as BattlePlayerDamageSource[]) {
      if (!finite(this.damageTakenBySource[key])) this.damageTakenBySource[key] = 0;
    }
    for (let index = this.activeEnemies.length - 1; index >= 0; index -= 1) {
      const enemy = this.activeEnemies[index]!;
      if (isFiniteEnemy(enemy)) continue;
      this.activeEnemies.splice(index, 1);
      this.spatialGrid.remove(enemy);
      this.enemyPool.release(enemy);
    }
    for (let index = this.activeAttacks.length - 1; index >= 0; index -= 1) {
      const attack = this.activeAttacks[index]!;
      if (!isFiniteAttack(attack)) this.releaseAttack(attack, index);
    }
    for (let index = this.activeBossHazards.length - 1; index >= 0; index -= 1) {
      const hazard = this.activeBossHazards[index]!;
      if (finite(hazard.x) && finite(hazard.y) && finite(hazard.radius) &&
        finite(hazard.rotationDeg) && finite(hazard.remaining) && finite(hazard.duration)) continue;
      this.releaseBossHazard(hazard, index);
    }
    for (let index = this.activeSpawnRifts.length - 1; index >= 0; index -= 1) {
      const rift = this.activeSpawnRifts[index]!;
      if (!finite(rift.x) || !finite(rift.y) || !finite(rift.remaining) ||
        !finite(rift.duration) || !finite(rift.radius)) this.activeSpawnRifts.splice(index, 1);
    }
    for (let index = this.activePlants.length - 1; index >= 0; index -= 1) {
      const plant = this.activePlants[index]!;
      if (!finite(plant.x) || !finite(plant.y) || !finite(plant.remaining) ||
        !finite(plant.damagePerHit) || !finite(plant.attackCooldown)) this.releasePlant(plant, index);
    }
    for (let index = this.activeOrbs.length - 1; index >= 0; index -= 1) {
      const orb = this.activeOrbs[index]!;
      if (!finite(orb.value)) this.releaseOrb(orb, index);
    }
    for (let index = this.activeDamageTexts.length - 1; index >= 0; index -= 1) {
      const text = this.activeDamageTexts[index]!;
      if (finite(text.x) && finite(text.y) && finite(text.damage) && finite(text.remaining)) continue;
      this.damageTextGrid.remove(text);
      this.damageTextPool.release(text);
      this.activeDamageTexts.splice(index, 1);
    }
    const task = this.activeTask;
    if (task && (!finite(task.x) || !finite(task.y) || !finite(task.remaining) ||
      !finite(task.progress) || !finite(task.health))) {
      this.activeTask = undefined;
    }
  }

  private finish(outcome: Exclude<BattleOutcome, "running">): void {
    if (this.outcome !== "running") {
      return;
    }
    this.outcome = outcome;
    this.activeSpawnRifts.length = 0;
    const survivedMinutes = Math.floor(
      this.elapsedSeconds / waves.simulation.secondsPerMinute,
    );
    this.metaGoldEarned += survivedMinutes * waves.rewards.goldPerSurvivalMinute;
    if (outcome === "victory") {
      this.metaGoldEarned += waves.rewards.clearBonusGold;
    }
    const result: BattleResult = Object.freeze({
      outcome,
      survivalSeconds: this.elapsedSeconds,
      finalLevel: this.experience.currentLevel,
      killCount: this.killCount,
      metaGoldEarned: this.metaGoldEarned,
      completedTaskCount: this.completedTaskCount,
      timedOutTaskCount: this.timedOutTaskCount,
      completedTaskIds: Object.freeze([...this.completedTaskIds]),
      timedOutTaskIds: Object.freeze([...this.timedOutTaskIds]),
      damageBySource: Object.freeze({ ...this.damageBySource }),
      damageSharePct: Object.freeze(calculateShares(this.damageBySource)),
      damageTakenBySource: Object.freeze({ ...this.damageTakenBySource }),
      damageByWeapon: Object.freeze({ ...this.damageByWeapon }),
      weaponDamageSharePct: Object.freeze(calculateShares(this.damageByWeapon)),
      ...(this.bossKillSeconds === undefined ? {} : { bossKillSeconds: this.bossKillSeconds }),
      peakVisibleEntityCount: this.peakVisibleEntityCount,
      bossRedAreaAttackCount: this.bossRedAreaAttackCount,
      bossRedAreaHitCount: this.bossRedAreaHitCount,
      bossRedAreaMitigatedHitCount: this.bossRedAreaMitigatedHitCount,
      bossPhaseReached: this.bossPhaseReached,
    });
    this.resultValue = result;
    this.modalQueue.length = 0;
    this.activeModalRequest = undefined;
    this.activeModal = { type: "settlement", result };
  }

  private releaseAttack(attack: AttackEntity, index = this.activeAttacks.indexOf(attack)): void {
    if (index >= 0) {
      this.activeAttacks.splice(index, 1);
      this.attackGrid.remove(attack);
      this.attackPool.release(attack);
    }
  }

  private acquireAttack(): AttackEntity {
    if (this.activeAttacks.length >= waves.simulation.poolCapacity.attacks) {
      const visualIndex = this.activeAttacks.findIndex((attack) =>
        attack.visualStartedAt !== undefined || attack.resolved,
      );
      const releaseIndex = visualIndex >= 0 ? visualIndex : 0;
      const oldest = this.activeAttacks[releaseIndex]!;
      if (oldest.kind === "weapon" && oldest.visualStartedAt === undefined && !oldest.resolved) {
        this.resolvePendingWeaponAttack(oldest);
      }
      this.releaseAttack(oldest, releaseIndex);
    }
    return this.attackPool.acquire();
  }

  private resolvePendingWeaponAttack(attack: AttackEntity): void {
    const target = this.activeEnemies.find((enemy) => enemy.id === attack.targetId);
    if (target) {
      this.resolveWeaponAttack(attack, target);
      return;
    }
    const taskTarget = this.activeTask?.targetId === attack.targetId
      ? this.activeTask
      : undefined;
    if (taskTarget?.kind !== "destroy_crystal") return;
    taskTarget.health = Math.max(0, taskTarget.health - attack.damage);
    this.recordDamage("weapon", attack.damage, attack.weaponId);
    this.createDamageText(taskTarget.x, taskTarget.y, attack.damage, "weapon", attack.critical);
  }

  private releasePlant(plant: PlantEntity, index: number): void {
    this.activePlants.splice(index, 1);
    this.plantGrid.remove(plant);
    this.plantPool.release(plant);
  }

  private releaseOrb(orb: ExperienceOrbEntity, index: number): void {
    this.activeOrbs.splice(index, 1);
    if (orb.kind === "experience") this.activeExperienceOrbCount -= 1;
    this.orbGrid.remove(orb);
    this.orbPool.release(orb);
  }

  private createId(prefix: string): string {
    this.entitySequence += 1;
    return `${prefix}-${this.entitySequence}`;
  }

  private pick<Value>(values: readonly Value[]): Value {
    if (values.length === 0) {
      throw new RangeError("Cannot choose from an empty configured list");
    }
    return values[this.rng.nextInt(0, values.length)]!;
  }

  private pickEnemyType(
    typeIds: readonly string[],
    spawnWeights?: Readonly<Partial<Record<string, number>>>,
  ): string {
    const definitions = typeIds.map((typeId) => ({
      typeId,
      weight: spawnWeights?.[typeId] ?? 1,
    }));
    const totalWeight = definitions.reduce((sum, definition) => sum + definition.weight, 0);
    let roll = this.rng.nextFloat() * totalWeight;
    for (const definition of definitions) {
      roll -= definition.weight;
      if (roll < 0) return definition.typeId;
    }
    return definitions[definitions.length - 1]!.typeId;
  }

}

function createEnemy(): EnemyEntity {
  return {
    id: "",
    typeId: "",
    kind: "normal",
    x: 0,
    y: 0,
    radius: 0,
    health: 0,
    maxHealth: 0,
    healthMultiplier: 1,
    moveSpeed: 0,
    collisionDamage: 0,
    attackInterval: 0,
    attackRange: 0,
    projectileSpeed: 0,
    attackCooldown: 0,
    contactCooldown: 0,
    experienceDrop: 0,
    goldDrop: 0,
    redAreaDamage: 0,
    redAreaRadius: 0,
    redAreaWarningDuration: 0,
    redAreaInterval: 0,
    redAreaCooldown: 0,
    warningRemaining: 0,
    warningX: 0,
    warningY: 0,
    bossGlobalCooldown: 0,
    fissureCooldown: 0,
    fissureFollowupRemaining: -1,
    meteorCooldown: 0,
    meteorShotsRemaining: 0,
    meteorLaunchCooldown: 0,
    collapseCooldown: 0,
    bossSpawnTime: 0,
    canSelfDestruct: false,
    selfDestructAt: undefined,
    prevX: 0,
    prevY: 0,
    interpStep: -1,
    bossPhase: 0,
    phaseTransitionRemaining: 0,
    barrageCooldown: 0,
    barrageVolley: 0,
    chargeState: "idle",
    chargeCooldown: 0,
    chargeWindupRemaining: 0,
    chargeFromX: 0,
    chargeFromY: 0,
    chargeToX: 0,
    chargeToY: 0,
    chargeHitApplied: false,
    incomingDamageMultiplier: 1,
  };
}

function isFiniteEnemy(enemy: EnemyEntity): boolean {
  return Number.isFinite(enemy.x) && Number.isFinite(enemy.y) && Number.isFinite(enemy.health) &&
    Number.isFinite(enemy.attackCooldown) && Number.isFinite(enemy.contactCooldown) &&
    Number.isFinite(enemy.warningRemaining) && Number.isFinite(enemy.bossGlobalCooldown) &&
    Number.isFinite(enemy.fissureCooldown) && Number.isFinite(enemy.fissureFollowupRemaining) &&
    Number.isFinite(enemy.meteorCooldown) && Number.isFinite(enemy.meteorLaunchCooldown) &&
    Number.isFinite(enemy.collapseCooldown) && Number.isFinite(enemy.selfDestructAt ?? 0);
}

function isFiniteAttack(attack: AttackEntity): boolean {
  return Number.isFinite(attack.x) && Number.isFinite(attack.y) &&
    Number.isFinite(attack.originX) && Number.isFinite(attack.originY) &&
    Number.isFinite(attack.targetX) && Number.isFinite(attack.targetY) &&
    Number.isFinite(attack.vx) && Number.isFinite(attack.vy) &&
    Number.isFinite(attack.damage) && Number.isFinite(attack.remaining);
}

function isVisibleAttack(attack: AttackEntity): boolean {
  return attack.visualStartedAt !== undefined || attack.kind === "enemy_projectile" ||
    attack.attackKind === "missile" || attack.attackKind === "fireball";
}

function createAttack(): AttackEntity {
  return {
    id: "",
    kind: "weapon",
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: 0,
    remaining: 0,
    duration: 0,
    visualStartedAt: undefined,
    resolved: false,
    targetId: "",
    originX: 0,
    originY: 0,
    targetX: 0,
    targetY: 0,
    sourceId: "",
    damage: 0,
    weaponId: "",
    attackKind: undefined,
    critical: false,
    projectileRadius: 0,
    prevX: 0,
    prevY: 0,
    interpStep: -1,
    enemyAttackKind: "projectile",
  };
}

function createPlant(): PlantEntity {
  return {
    id: "",
    x: 0,
    y: 0,
    radius: 0,
    radiusMultiplier: 1,
    damagePerHit: 0,
    attackRange: 0,
    attackInterval: 0,
    attackCooldown: 0,
    remaining: 0,
  };
}

function createOrb(): ExperienceOrbEntity {
  return { id: "", x: 0, y: 0, radius: 0, value: 0, kind: "experience" };
}

function createDamageText(): DamageTextEntity {
  return {
    id: "",
    x: 0,
    y: 0,
    radius: 0,
    damage: 0,
    source: "weapon",
    critical: false,
    remaining: 0,
  };
}

function createBossHazard(): BossHazardEntity {
  return {
    id: "",
    sourceId: "",
    kind: "fissure",
    phase: "warning",
    x: 0,
    y: 0,
    radius: 0,
    rotationDeg: 0,
    remaining: 0,
    duration: 0,
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function calculateShares(damage: Readonly<Record<string, number>>): Record<string, number> {
  const total = Object.values(damage).reduce<number>((sum, value) => sum + value, 0);
  const shares: Record<string, number> = {};
  for (const [source, amount] of Object.entries(damage)) {
    shares[source] = total > 0 ? amount / total * PERCENT_DENOMINATOR : 0;
  }
  return shares;
}

function snapshotModal(modal: BattleModal): BattleModal {
  switch (modal.type) {
    case "upgrade_choice":
    case "treasure_choice":
      return Object.freeze({
        type: modal.type,
        cards: Object.freeze(modal.cards.map((card) => Object.freeze({ ...card }))),
      });
    case "skill_choice":
      return Object.freeze({
        ...modal,
        availableSkillIds: Object.freeze([...modal.availableSkillIds]),
      });
    case "settlement":
      return Object.freeze({ ...modal });
    case "pause":
      return Object.freeze({ type: "pause" });
  }
}


function distanceBetween(
  first: { readonly x: number; readonly y: number },
  second: { readonly x: number; readonly y: number },
): number {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

function distanceSquared(
  first: { readonly x: number; readonly y: number },
  second: { readonly x: number; readonly y: number },
): number {
  const x = first.x - second.x;
  const y = first.y - second.y;
  return x * x + y * y;
}

function segmentCircleIntersectionFraction(
  start: Vector2,
  end: Vector2,
  center: Vector2,
  radius: number,
): number | undefined {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const relativeX = start.x - center.x;
  const relativeY = start.y - center.y;
  const quadratic = deltaX * deltaX + deltaY * deltaY;
  if (quadratic === 0) {
    return relativeX * relativeX + relativeY * relativeY <= radius * radius ? 0 : undefined;
  }
  const linear = 2 * (relativeX * deltaX + relativeY * deltaY);
  const constant = relativeX * relativeX + relativeY * relativeY - radius * radius;
  if (constant <= 0) return 0;
  const discriminant = linear * linear - 4 * quadratic * constant;
  if (discriminant < 0) return undefined;
  const fraction = (-linear - Math.sqrt(discriminant)) / (2 * quadratic);
  return fraction >= 0 && fraction <= 1 ? fraction : undefined;
}
