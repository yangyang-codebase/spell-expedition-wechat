import { buffs as buffsConfig, game, tasks as tasksConfig, waves } from "../../config";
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
  DEFAULT_WEAPON_KINEMATICS,
  type ArenaBounds,
  type CombatTarget,
  type WeaponAttackKind,
  type WeaponDamageEvent,
} from "../weapons";
import type {
  BattleAttackSnapshot,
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
  BattleResult,
  BattleSnapshot,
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
  bossSpawnTime: number;
}

interface AttackEntity {
  id: string;
  kind: "weapon" | "enemy_projectile";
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
  resolved: boolean;
  targetId: string;
  sourceId: string;
  damage: number;
  weaponId: string;
  attackKind: WeaponAttackKind | undefined;
  critical: boolean;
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
  source: BattleDamageSource;
  critical: boolean;
  remaining: number;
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
  private playerX = waves.simulation.arenaWidthPx / 2;
  private playerY = waves.simulation.arenaHeightPx / 2;
  private headingX = 1;
  private headingY = 0;
  private movementX = 0;
  private movementY = 0;
  private movementTimer = 0;
  private orbAngle = 0;
  private elapsedSeconds = 0;
  private nextEnemySpawnAt = 0;
  private nextTaskIndex = 0;
  private nextEliteSpawnAt = 0;
  private elitePhaseId = "";
  private entitySequence = 0;
  private killCount = 0;
  private metaGoldEarned = 0;
  private completedTaskCount = 0;
  private timedOutTaskCount = 0;
  private readonly completedTaskIds: string[] = [];
  private readonly timedOutTaskIds: string[] = [];
  private temporaryLuckStacks = 0;
  private peakVisibleEntityCount = 0;
  private bossRedAreaAttackCount = 0;
  private bossRedAreaHitCount = 0;
  private bossRedAreaMitigatedHitCount = 0;
  private bossKillSeconds: number | undefined;
  private outcome: BattleOutcome = "running";
  private resultValue: BattleResult | undefined;
  private activeTask: ActiveTask | undefined;
  private activeModal: BattleModal | undefined;
  private pausedModal: BattleModal | undefined;
  private activeModalRequest: ModalRequest | undefined;

  constructor(options: BattleEngineOptions) {
    this.rng = new SeededRng(options.seed);
    this.autoPlay = options.autoPlay ?? false;
    this.autoMovement = options.autoMovement ?? this.autoPlay;
    this.skillLoadout = options.skillLoadout ?? ["s_demon", "s_life"];
    this.experience = new ExperienceProgression(1);
    this.playerStats = new PlayerStatsState(
      { playerLevel: 1 },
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
    if (this.playerStats.currentHp === 0) {
      this.finish("defeat");
    }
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

  getSnapshot(): BattleSnapshot {
    const phase = this.getCurrentPhase();
    const player = Object.freeze({
      position: Object.freeze({ x: this.playerX, y: this.playerY }),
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
        position: Object.freeze({ x: enemy.x, y: enemy.y }),
        radiusPx: enemy.radius,
        currentHp: enemy.health,
        maxHp: enemy.maxHealth,
        ...(warning ? { bossWarning: warning } : {}),
      }) as BattleEnemySnapshot;
    }));
    const weapons = Object.freeze(this.inventory.weapons.map((weapon) => {
      const stats = this.inventory.getWeaponStats(weapon.weaponId);
      const orbCount = stats.initialOrbCount ?? 0;
      const orbitDistance = stats.orbitDistancePx ?? 0;
      const orbitingPositions = Array.from({ length: orbCount }, (_, index) => {
        const angle = this.orbAngle + Math.PI * 2 * index / orbCount;
        return Object.freeze({
          x: this.playerX + Math.cos(angle) * orbitDistance,
          y: this.playerY + Math.sin(angle) * orbitDistance,
        });
      });
      return Object.freeze({
        weaponId: weapon.weaponId,
        level: weapon.level,
        position: player.position,
        sizePx: stats.sizePx,
        damageMultiplier: stats.damageMultiplier,
        ...(orbCount > 0 ? { orbitingPositions: Object.freeze(orbitingPositions) } : {}),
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
    const attacks = Object.freeze(this.activeAttacks.map((attack): BattleAttackSnapshot =>
      Object.freeze({
        id: attack.id,
        kind: attack.kind,
        position: Object.freeze({ x: attack.x, y: attack.y }),
        origin: Object.freeze({ x: attack.originX, y: attack.originY }),
        targetPosition: Object.freeze({ x: attack.targetX, y: attack.targetY }),
        targetId: attack.targetId,
        sizePx: attack.radius,
        secondsRemaining: Math.max(0, attack.remaining),
        phase: attack.resolved ? "impact" : "pending",
        ...(attack.weaponId ? { weaponId: attack.weaponId } : {}),
        ...(attack.attackKind ? { attackKind: attack.attackKind } : {}),
      }),
    ));
    const experienceOrbs = Object.freeze(this.activeOrbs.filter(({ kind }) => kind === "experience").map((orb) =>
      Object.freeze({ id: orb.id, position: Object.freeze({ x: orb.x, y: orb.y }), value: orb.value }),
    ));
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
      waveId: phase?.id ?? "complete",
      player,
      enemies,
      weapons,
      plants,
      attacks,
      experienceOrbs,
      eliteDrops,
      damageTexts,
      ...(this.activeTask ? { task: this.snapshotTask(this.activeTask) } : {}),
      ...(this.activeModal ? { pendingModal: snapshotModal(this.activeModal) } : {}),
      ...(this.resultValue ? { result: this.resultValue } : {}),
    });
  }

  private step(deltaSeconds: number): void {
    if (this.outcome !== "running") {
      return;
    }
    this.elapsedSeconds = this.clock.elapsedSeconds;
    this.spawnScheduledTask();
    this.spawnWaveEnemies();
    this.updateMovement(deltaSeconds);
    this.orbAngle = (
      this.orbAngle + DEFAULT_WEAPON_KINEMATICS.orbAngularSpeedRadPerSec * deltaSeconds
    ) % (Math.PI * 2);
    this.updateEnemies(deltaSeconds);
    this.rebuildSpatialGrid();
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
    } else if (this.elapsedSeconds >= game.runDurationSec) {
      this.finish("timeout");
    }
  }

  private getCurrentPhase() {
    return waves.phases.find(
      (phase) => this.elapsedSeconds >= phase.startSec && this.elapsedSeconds < phase.endSec,
    );
  }

  private spawnWaveEnemies(): void {
    const phase = this.getCurrentPhase();
    if (!phase) {
      return;
    }
    if (phase.enemySpawnIntervalSec && phase.enemyTypeIds?.length &&
      this.elapsedSeconds >= this.nextEnemySpawnAt) {
      this.spawnEnemyFromType(this.pick(phase.enemyTypeIds));
      const density = phase.enemyDensityMultiplier ?? 1;
      this.nextEnemySpawnAt = this.elapsedSeconds + phase.enemySpawnIntervalSec / density;
    }

    if (phase.id !== this.elitePhaseId) {
      this.elitePhaseId = phase.id;
      this.nextEliteSpawnAt = phase.eliteFirstSpawnSec ??
        phase.startSec + (phase.eliteSpawnIntervalSec ?? Number.POSITIVE_INFINITY);
    }
    if (phase.eliteSpawnIntervalSec && this.elapsedSeconds >= this.nextEliteSpawnAt) {
      for (let index = 0; index < (phase.eliteSpawnCount ?? 1); index += 1) {
        this.spawnEnemyFromType("elite");
      }
      this.nextEliteSpawnAt += phase.eliteSpawnIntervalSec;
    }
    if (phase.finalBossSpawnSec !== undefined && this.elapsedSeconds >= phase.finalBossSpawnSec) {
      if (!this.activeEnemies.some((enemy) => enemy.kind === "boss")) {
        this.spawnBoss();
      }
    }
  }

  private spawnEnemyFromType(typeId: string): void {
    if (this.activeEnemies.length >= waves.simulation.maxAliveEnemies) {
      return;
    }
    const definition = waves.enemyTypes.find((enemy) => enemy.id === typeId);
    if (!definition) {
      throw new Error(`Unknown enemy type configured for a wave: ${typeId}`);
    }
    const position = this.randomSpawnPosition(waves.simulation.spawnDistanceFromPlayerPx);
    const enemy = this.enemyPool.acquire();
    Object.assign(enemy, {
      id: this.createId("enemy"),
      typeId: definition.id,
      kind: definition.kind,
      x: position.x,
      y: position.y,
      radius: definition.radiusPx,
      health: definition.health,
      maxHealth: definition.health,
      moveSpeed: definition.moveSpeedPxPerSec,
      collisionDamage: definition.collisionDamage,
      attackInterval: definition.attackIntervalSec,
      attackRange: definition.attackRangePx,
      projectileSpeed: definition.projectileSpeedPxPerSec ?? 0,
      attackCooldown: this.rng.nextFloat() * definition.attackIntervalSec,
      contactCooldown: this.rng.nextFloat() * definition.attackIntervalSec,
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
    });
    this.activeEnemies.push(enemy);
  }

  private spawnBoss(): void {
    const definition = waves.boss;
    const position = this.randomSpawnPosition({
      minimum: definition.spawnDistanceFromPlayerPx,
      maximum: definition.spawnDistanceFromPlayerPx,
    });
    const boss = this.enemyPool.acquire();
    Object.assign(boss, {
      id: this.createId("boss"),
      typeId: definition.id,
      kind: "boss",
      x: position.x,
      y: position.y,
      radius: definition.radiusPx,
      health: definition.health,
      maxHealth: definition.health,
      moveSpeed: definition.moveSpeedPxPerSec,
      collisionDamage: definition.collisionDamage,
      attackInterval: definition.attackIntervalSec,
      attackRange: definition.attackRangePx,
      projectileSpeed: 0,
      attackCooldown: definition.attackIntervalSec,
      contactCooldown: this.rng.nextFloat() * definition.attackIntervalSec,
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
    });
    this.activeEnemies.push(boss);
  }

  private randomSpawnPosition(distanceRange: { minimum: number; maximum: number }): { x: number; y: number } {
    while (true) {
      const angle = this.rng.nextFloat() * Math.PI * 2;
      const directionX = Math.cos(angle);
      const directionY = Math.sin(angle);
      const horizontalReach = directionX > 0
        ? (waves.simulation.arenaWidthPx - this.playerX) / directionX
        : directionX < 0 ? -this.playerX / directionX : Number.POSITIVE_INFINITY;
      const verticalReach = directionY > 0
        ? (waves.simulation.arenaHeightPx - this.playerY) / directionY
        : directionY < 0 ? -this.playerY / directionY : Number.POSITIVE_INFINITY;
      const maximumReach = Math.min(horizontalReach, verticalReach);
      if (maximumReach < distanceRange.minimum) {
        continue;
      }
      const maximumDistance = Math.min(distanceRange.maximum, maximumReach);
      const distance = distanceRange.minimum +
        this.rng.nextFloat() * (maximumDistance - distanceRange.minimum);
      return {
        x: this.playerX + directionX * distance,
        y: this.playerY + directionY * distance,
      };
    }
  }

  private updateMovement(deltaSeconds: number): void {
    if (this.autoMovement) {
      const boss = this.activeEnemies.find((enemy) => enemy.kind === "boss");
      if (boss?.warningRemaining && boss.warningRemaining > 0) {
        const awayX = this.playerX - boss.warningX;
        const awayY = this.playerY - boss.warningY;
        const escapeDirection = Math.hypot(awayX, awayY) > 0
          ? { x: awayX, y: awayY }
          : { x: this.headingX, y: this.headingY };
        this.setMovementDirection(
          escapeDirection.x,
          escapeDirection.y,
        );
      } else if (boss) {
        const dx = boss.x - this.playerX;
        const dy = boss.y - this.playerY;
        if (Math.hypot(dx, dy) > waves.simulation.bossEngagementDistancePx) {
          this.setMovementDirection(dx, dy);
        } else {
          this.setMovementDirection(0, 0);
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
        this.movementTimer -= deltaSeconds;
        if (this.movementTimer <= 0) {
          const angle = this.rng.nextFloat() * Math.PI * 2;
          this.setMovementDirection(Math.cos(angle), Math.sin(angle));
          this.movementTimer = waves.simulation.movementDirectionChangeSec;
        }
      }
    }

    const moveSpeed = this.playerStats.stats.moveSpeedPxPerSec;
    this.playerX = clamp(
      this.playerX + this.movementX * moveSpeed * deltaSeconds,
      waves.simulation.playerRadiusPx,
      waves.simulation.arenaWidthPx - waves.simulation.playerRadiusPx,
    );
    this.playerY = clamp(
      this.playerY + this.movementY * moveSpeed * deltaSeconds,
      waves.simulation.playerRadiusPx,
      waves.simulation.arenaHeightPx - waves.simulation.playerRadiusPx,
    );
  }

  private getTaskDestination(): { x: number; y: number } | undefined {
    if (!this.activeTask) {
      return undefined;
    }
    return { x: this.activeTask.x, y: this.activeTask.y };
  }

  private updateEnemies(deltaSeconds: number): void {
    for (const enemy of this.activeEnemies) {
      const dx = this.playerX - enemy.x;
      const dy = this.playerY - enemy.y;
      const distance = Math.hypot(dx, dy);
      if (distance > enemy.attackRange && distance > 0) {
        enemy.x += (dx / distance) * enemy.moveSpeed * deltaSeconds;
        enemy.y += (dy / distance) * enemy.moveSpeed * deltaSeconds;
      }
      enemy.attackCooldown -= deltaSeconds;
      if (enemy.attackCooldown <= 0 && distance <= enemy.attackRange) {
        if (enemy.projectileSpeed > 0) {
          this.createEnemyAttack(enemy, distance);
          enemy.attackCooldown += enemy.attackInterval;
        }
      }
      enemy.contactCooldown -= deltaSeconds;
      if (enemy.contactCooldown <= 0 && distance <= enemy.radius + waves.simulation.playerRadiusPx) {
        this.damagePlayer(enemy.collisionDamage, enemy);
        enemy.contactCooldown += enemy.attackInterval;
      }
      if (enemy.projectileSpeed > 0 && enemy.attackCooldown <= 0) {
        enemy.attackCooldown += enemy.attackInterval;
      }
      if (enemy.kind === "boss") {
        this.updateBossWarning(enemy, deltaSeconds);
      }
    }
  }

  private updateBossWarning(boss: EnemyEntity, deltaSeconds: number): void {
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
      return;
    }

    boss.redAreaCooldown -= deltaSeconds;
    if (boss.redAreaCooldown <= 0) {
      boss.warningX = this.playerX;
      boss.warningY = this.playerY;
      boss.warningRemaining = boss.redAreaWarningDuration;
    }
  }

  private createEnemyAttack(enemy: EnemyEntity, distance: number): void {
    const projectile = enemy.projectileSpeed > 0 && distance > waves.simulation.playerRadiusPx;
    if (!projectile) {
      return;
    }
    const attack = this.attackPool.acquire();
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
      resolved: false,
      targetId: "player",
      sourceId: enemy.id,
      damage: enemy.collisionDamage,
      weaponId: undefined,
      attackKind: undefined,
      critical: false,
    });
    this.activeAttacks.push(attack);
    this.attackGrid.insert(attack);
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
      .queryCircle(this.playerX, this.playerY, waves.simulation.weaponTargetQueryRadiusPx)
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
      targets,
    });
    for (const attack of attacks) {
      this.enqueueWeaponAttack(attack);
    }
  }

  private enqueueWeaponAttack(event: WeaponDamageEvent): void {
    const target = this.activeEnemies.find((enemy) => enemy.id === event.targetId);
    const taskTarget = event.targetId === this.activeTask?.targetId ? this.activeTask : undefined;
    const targetPosition = target
      ? { x: target.x, y: target.y }
      : taskTarget ? { x: taskTarget.x, y: taskTarget.y } : { x: this.playerX, y: this.playerY };
    const weaponStats = this.inventory.getWeaponStats(event.weaponId);
    const attack = this.attackPool.acquire();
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
      attack.resolved = true;
      attack.duration = waves.simulation.attackVisualLifetimeSec;
      attack.remaining = waves.simulation.attackVisualLifetimeSec;
    }
  }

  private updateAttacks(deltaSeconds: number): void {
    for (let index = this.activeAttacks.length - 1; index >= 0; index -= 1) {
      const attack = this.activeAttacks[index]!;
      if (attack.kind === "enemy_projectile") {
        this.attackGrid.remove(attack);
        attack.x += attack.vx * deltaSeconds;
        attack.y += attack.vy * deltaSeconds;
        this.attackGrid.insert(attack);
        attack.remaining -= deltaSeconds;
        const distance = Math.hypot(this.playerX - attack.x, this.playerY - attack.y);
        if (distance <= attack.radius + waves.simulation.playerRadiusPx) {
          const source = this.activeEnemies.find((enemy) => enemy.id === attack.sourceId);
          this.damagePlayer(attack.damage, source, "projectile");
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
        attack.resolved = true;
        attack.duration = waves.simulation.attackVisualLifetimeSec;
        attack.remaining = waves.simulation.attackVisualLifetimeSec;
      }
    }
  }

  private resolveWeaponAttack(
    attack: AttackEntity,
    target: EnemyEntity,
  ): void {
    this.applyDamageToEnemy(target, attack.damage, "weapon", attack.critical, attack.weaponId);
    const directResult = this.skillController.resolveDirectWeaponHit(attack.damage);
    if (directResult.healingApplied > 0) {
      this.createDamageText(this.playerX, this.playerY, directResult.healingApplied, "weapon", false);
    }
  }

  private applyDamageToEnemy(
    enemy: EnemyEntity,
    damage: number,
    source: BattleDamageSource,
    critical: boolean,
    weaponId = "",
  ): void {
    if (!this.activeEnemies.includes(enemy)) {
      return;
    }
    const applied = Math.min(enemy.health, Math.max(0, damage));
    enemy.health -= applied;
    this.recordDamage(source, applied, weaponId);
    this.createDamageText(enemy.x, enemy.y, applied, source, critical);
    if (enemy.health <= 0) {
      this.killEnemy(enemy);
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
      this.finish("victory");
      return;
    }

    const orb = this.orbPool.acquire();
    Object.assign(orb, {
      id: this.createId("orb"),
      x: enemy.x,
      y: enemy.y,
      radius: waves.simulation.projectileRadiusPx,
      value: enemy.experienceDrop,
      kind: "experience",
    });
    this.activeOrbs.push(orb);
    this.orbGrid.insert(orb);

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

  private spawnEliteDrop(x: number, y: number): void {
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
        x,
        y,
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
    source: BattleDamageSource,
    critical: boolean,
  ): void {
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
    const spawnPosition = this.randomSpawnPosition(tasksConfig.spawnDistanceFromPlayerPx);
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
      radius: definition.radiusPx ?? waves.simulation.crystalRadiusPx,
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
    const luckStacks = Math.floor(
      tasksConfig.rewards.temporaryLuckBonus / this.findBuffValue("b_luck"),
    );
    this.temporaryLuckStacks += luckStacks;
    this.refreshPlayerStats();
    this.modalQueue.push({ kind: "treasure" });
    this.showNextModal();
  }

  private findBuffValue(buffId: string): number {
    const definition = this.getBuffDefinition(buffId);
    return definition?.rarityValues.common ?? 1;
  }

  private getBuffDefinition(buffId: string) {
    return buffsConfig.buffs.find((buff) => buff.id === buffId);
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
      const cards = this.upgradeDraft.createTreasureOffer(this.playerStats.stats.luck);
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
      ? ["b_regen", "b_hp", "b_dmg", "b_aspd", "b_crit", "b_cdmg", "b_luck"]
      : ["b_dmg", "b_aspd", "b_regen", "b_hp", "b_crit", "b_cdmg", "b_luck"];
    const buff = cards
      .filter((card) => card.type === "buff")
      .sort((left, right) => {
        if (left.type !== "buff" || right.type !== "buff") {
          return 0;
        }
        return buffPriority.indexOf(left.buffId) - buffPriority.indexOf(right.buffId);
      })[0];
    const card = weapon ?? buff ?? cards[0];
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
    for (let index = 0; index < this.temporaryLuckStacks; index += 1) {
      buffs.push({ id: "b_luck", rarity: "common" });
    }
    const input: PlayerStatsInput = {
      playerLevel: this.experience.currentLevel,
      buffs,
      activeSkillIds: [...this.playerStats.activeSkillIds],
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
  ): void {
    const damage = baseDamage * this.playerStats.stats.incomingDamageMultiplier;
    const appliedDamage = this.playerStats.applyDamage(damage);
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
    const halfWidth = waves.simulation.viewportWidthPx / 2;
    const halfHeight = waves.simulation.viewportHeightPx / 2;
    const visible = (x: number, y: number, radius = 0): boolean =>
      Math.abs(x - this.playerX) <= halfWidth + radius &&
      Math.abs(y - this.playerY) <= halfHeight + radius;
    let count = this.activeEnemies.filter((enemy) => visible(enemy.x, enemy.y, enemy.radius)).length;
    count += this.activeAttacks.filter((attack) => visible(attack.x, attack.y, attack.radius)).length;
    count += this.activePlants.filter((plant) => visible(plant.x, plant.y)).length;
    count += this.activeOrbs.filter((orb) => visible(orb.x, orb.y, orb.radius)).length;
    count += this.activeDamageTexts.filter((text) => visible(text.x, text.y)).length;
    this.peakVisibleEntityCount = Math.max(this.peakVisibleEntityCount, count);
  }

  private validateNumericalState(): void {
    const values = [
      this.elapsedSeconds,
      this.playerX,
      this.playerY,
      this.playerStats.currentHp,
      this.playerStats.maxHp,
      this.playerStats.stats.finalDamageMultiplier,
      ...Object.values(this.damageBySource),
      ...Object.values(this.damageByWeapon),
      ...this.activeEnemies.flatMap((enemy) => [
        enemy.x, enemy.y, enemy.health, enemy.attackCooldown, enemy.contactCooldown,
        enemy.warningRemaining,
      ]),
      ...this.activeAttacks.flatMap((attack) => [
        attack.x, attack.y, attack.originX, attack.originY, attack.targetX, attack.targetY,
        attack.vx, attack.vy, attack.damage, attack.remaining,
      ]),
      ...this.activePlants.flatMap((plant) => [
        plant.x, plant.y, plant.remaining, plant.damagePerHit, plant.attackCooldown,
      ]),
      ...this.activeOrbs.map((orb) => orb.value),
      ...this.activeDamageTexts.flatMap((text) => [
        text.x, text.y, text.damage, text.remaining,
      ]),
      ...(this.activeTask
        ? [
            this.activeTask.x,
            this.activeTask.y,
            this.activeTask.remaining,
            this.activeTask.progress,
            this.activeTask.health,
          ]
        : []),
    ];
    if (!values.every(Number.isFinite)) {
      throw new Error("Battle state contains a non-finite number");
    }
  }

  private finish(outcome: Exclude<BattleOutcome, "running">): void {
    if (this.outcome !== "running") {
      return;
    }
    this.outcome = outcome;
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

  private releasePlant(plant: PlantEntity, index: number): void {
    this.activePlants.splice(index, 1);
    this.plantGrid.remove(plant);
    this.plantPool.release(plant);
  }

  private releaseOrb(orb: ExperienceOrbEntity, index: number): void {
    this.activeOrbs.splice(index, 1);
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
    bossSpawnTime: 0,
  };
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

