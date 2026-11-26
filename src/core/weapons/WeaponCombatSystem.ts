import { waves, weapons } from "../../config";
import { SeededRng } from "../engine";
import type { PlayerStatsSnapshot } from "../stats";
import { WeaponInventory, type WeaponId, type WeaponStats } from "./WeaponInventory";

const PERCENT_DENOMINATOR = 100;

export interface Vector2 {
  readonly x: number;
  readonly y: number;
}

export interface ArenaBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface CombatTarget {
  readonly id: string;
  readonly position: Vector2;
  readonly radiusPx: number;
}

export interface WeaponFrameContext {
  readonly playerPosition: Vector2;
  readonly movementDirection?: Vector2;
  readonly arenaBounds: ArenaBounds;
  readonly targets: readonly CombatTarget[];
  readonly visibleBounds?: ArenaBounds;
  readonly onCast?: (cast: WeaponCast) => void;
}

export interface WeaponCast {
  readonly weaponId: WeaponId;
  readonly attackKind: "fireball" | "pulse" | "meteor" | "sword" | "beam";
  readonly origin: Vector2;
  readonly targetPosition: Vector2;
  readonly sizePx: number;
  readonly durationSeconds: number;
  readonly damage?: number;
  readonly critical?: boolean;
  readonly projectileRadiusPx?: number;
  readonly projectileSpeedPxPerSec?: number;
}

export interface WeaponKinematics {
  readonly missileSpeedPxPerSec: number;
  readonly pulseExpansionSpeedPxPerSec: number;
  readonly beamDensityRadiusPx: number;
}

/** Motion-only tuning defaults. Configured damage, attack intervals, and sizes stay authoritative. */
export const DEFAULT_WEAPON_KINEMATICS: WeaponKinematics = Object.freeze({
  missileSpeedPxPerSec: 480,
  pulseExpansionSpeedPxPerSec: 320,
  beamDensityRadiusPx: 120,
});

export type WeaponAttackKind = "missile" | "fireball" | "pulse" | "meteor" | "sword" | "beam";

export interface WeaponDamageEvent {
  readonly weaponId: WeaponId;
  readonly attackKind: WeaponAttackKind;
  readonly targetId: string;
  readonly damage: number;
  readonly critical: boolean;
  readonly impactDelaySec: number;
  readonly tickIndex?: number;
}

type CombatStats = Pick<
  PlayerStatsSnapshot,
  "attackSpeedMultiplier" | "finalDamageMultiplier" | "critRatePct" | "critDamagePct"
>;

export class WeaponCombatSystem {
  private readonly cooldownRemaining = new Map<WeaponId, number>();
  private readonly kinematics: WeaponKinematics;
  private readonly swordArcRadians: number;

  constructor(
    private readonly inventory: WeaponInventory,
    private readonly rng: SeededRng,
    kinematics: Partial<WeaponKinematics> = {},
  ) {
    this.kinematics = { ...DEFAULT_WEAPON_KINEMATICS, ...kinematics };
    const swordDefinition = weapons.weapons.find(({ id }) => id === "w_sword");
    if (swordDefinition?.slashArcDeg === undefined) {
      throw new Error("Sword slash angle is missing from configuration");
    }
    this.swordArcRadians = swordDefinition.slashArcDeg * Math.PI / 180;
    this.validateKinematics();
  }

  advance(
    deltaSeconds: number,
    stats: CombatStats,
    context: WeaponFrameContext,
  ): readonly WeaponDamageEvent[] {
    validateFrame(deltaSeconds, stats, context);
    if (deltaSeconds === 0) {
      return [];
    }

    const targets = [...context.targets].sort((left, right) => left.id.localeCompare(right.id));

    const events: WeaponDamageEvent[] = [];
    const ownedWeapons = [...this.inventory.weapons].sort((left, right) =>
      left.weaponId.localeCompare(right.weaponId),
    );

    for (const instance of ownedWeapons) {
      const weaponStats = this.inventory.getWeaponStats(instance.weaponId);
      if (weaponStats.attackIntervalSec === undefined) {
        continue;
      }

      const attackCount = this.advanceWeaponCooldown(
        instance.weaponId,
        deltaSeconds,
        weaponStats.attackIntervalSec / stats.attackSpeedMultiplier,
      );
      for (let attackIndex = 0; attackIndex < attackCount; attackIndex += 1) {
        this.resolveTimedAttack(
          instance.weaponId,
          stats,
          context,
          targets,
          weaponStats,
          events,
        );
      }
    }

    return events;
  }

  private resolveTimedAttack(
    weaponId: WeaponId,
    stats: CombatStats,
    context: WeaponFrameContext,
    targets: readonly CombatTarget[],
    weaponStats: WeaponStats,
    events: WeaponDamageEvent[],
  ): void {
    switch (weaponId) {
      case "w_missile":
        this.resolveMissile(stats, context.playerPosition, targets, weaponStats, events);
        return;
      case "w_fireball":
        this.resolveFireball(stats, context, targets, weaponStats);
        return;
      case "w_pulse":
        this.resolvePulse(stats, context, targets, weaponStats, events);
        return;
      case "w_meteor":
        this.resolveMeteor(stats, context, targets, weaponStats, events);
        return;
      case "w_sword":
        this.resolveSword(stats, context, targets, weaponStats, events);
        return;
      case "w_beam":
        this.resolveBeam(stats, context, targets, weaponStats, events);
        return;
    }
  }

  private resolveFireball(
    stats: CombatStats,
    context: WeaponFrameContext,
    targets: readonly CombatTarget[],
    weaponStats: WeaponStats,
  ): void {
    const speed = weaponStats.projectileSpeedPxPerSec;
    const projectileRadius = weaponStats.projectileRadiusPx;
    const maxRange = weaponStats.maxRangePx;
    if (speed === undefined || projectileRadius === undefined || maxRange === undefined) return;

    const nearest = nearestTarget(context.playerPosition, targets);
    const fallbackDirection = context.movementDirection ?? { x: 1, y: 0 };
    const direction = normalize(
      nearest ? subtract(nearest.position, context.playerPosition) : fallbackDirection,
    );
    const critical = this.rng.nextFloat() < stats.critRatePct / PERCENT_DENOMINATOR;
    const damage = weaponStats.damage * stats.finalDamageMultiplier *
      (critical ? stats.critDamagePct / PERCENT_DENOMINATOR : 1);
    context.onCast?.({
      weaponId: "w_fireball",
      attackKind: "fireball",
      origin: context.playerPosition,
      targetPosition: {
        x: context.playerPosition.x + direction.x * maxRange,
        y: context.playerPosition.y + direction.y * maxRange,
      },
      sizePx: weaponStats.sizePx,
      durationSeconds: maxRange / speed,
      damage,
      critical,
      projectileRadiusPx: projectileRadius,
      projectileSpeedPxPerSec: speed,
    });
  }

  private resolveMissile(
    stats: CombatStats,
    playerPosition: Vector2,
    targets: readonly CombatTarget[],
    weaponStats: WeaponStats,
    events: WeaponDamageEvent[],
  ): void {
    const target = nearestTarget(playerPosition, targets);
    if (!target) {
      return;
    }
    const distance = distanceBetween(playerPosition, target.position);
    events.push(
      this.createDamageEvent(
        "w_missile",
        "missile",
        target,
        weaponStats.damage,
        stats,
        distance / this.kinematics.missileSpeedPxPerSec,
      ),
    );
  }

  private resolvePulse(
    stats: CombatStats,
    context: WeaponFrameContext,
    targets: readonly CombatTarget[],
    weaponStats: WeaponStats,
    events: WeaponDamageEvent[],
  ): void {
    const playerPosition = context.playerPosition;
    context.onCast?.({
      weaponId: "w_pulse",
      attackKind: "pulse",
      origin: playerPosition,
      targetPosition: playerPosition,
      sizePx: weaponStats.sizePx,
      durationSeconds: weaponStats.sizePx / this.kinematics.pulseExpansionSpeedPxPerSec +
        waves.simulation.pulseVisualAfterglowSec,
    });
    for (const target of targets) {
      const distance = distanceBetween(playerPosition, target.position);
      if (distance > weaponStats.sizePx + target.radiusPx) {
        continue;
      }
      const waveTravelDistance = Math.max(0, distance - target.radiusPx);
      events.push(
        this.createDamageEvent(
          "w_pulse",
          "pulse",
          target,
          weaponStats.damage,
          stats,
          waveTravelDistance / this.kinematics.pulseExpansionSpeedPxPerSec,
        ),
      );
    }
  }

  private resolveMeteor(
    stats: CombatStats,
    context: WeaponFrameContext,
    targets: readonly CombatTarget[],
    weaponStats: WeaponStats,
    events: WeaponDamageEvent[],
  ): void {
    const bounds = context.visibleBounds ?? context.arenaBounds;
    const visibleTargets = targets.filter(({ position }) =>
      position.x >= bounds.left && position.x <= bounds.right &&
      position.y >= bounds.top && position.y <= bounds.bottom,
    );
    const targetPoint = visibleTargets.length > 0
      ? visibleTargets[this.rng.nextInt(0, visibleTargets.length)]!.position
      : {
          x: bounds.left + this.rng.nextFloat() * (bounds.right - bounds.left),
          y: bounds.top + this.rng.nextFloat() * (bounds.bottom - bounds.top),
        };
    context.onCast?.({
      weaponId: "w_meteor",
      attackKind: "meteor",
      origin: context.playerPosition,
      targetPosition: targetPoint,
      sizePx: weaponStats.sizePx,
      durationSeconds: waves.simulation.meteorWarningSec + waves.simulation.meteorImpactVisualSec,
    });
    for (const target of targets) {
      if (
        distanceBetween(targetPoint, target.position) >
        weaponStats.sizePx + target.radiusPx
      ) {
        continue;
      }
      events.push(
        this.createDamageEvent(
          "w_meteor",
          "meteor",
          target,
          weaponStats.damage,
          stats,
          waves.simulation.meteorWarningSec,
        ),
      );
    }
  }

  private resolveSword(
    stats: CombatStats,
    context: WeaponFrameContext,
    targets: readonly CombatTarget[],
    weaponStats: WeaponStats,
    events: WeaponDamageEvent[],
  ): void {
    const nearest = nearestTarget(context.playerPosition, targets);
    const movementDirection = context.movementDirection;
    const nearestInRange = targets
      .map((target) => ({ target, distance: distanceBetween(context.playerPosition, target.position) }))
      .filter(({ target, distance }) => distance <= weaponStats.sizePx + target.radiusPx)
      .sort((left, right) => left.distance - right.distance)[0]?.target;
    const preferredTarget = nearestInRange ?? nearest;
    const aimDirection = normalize(
      preferredTarget
        ? subtract(preferredTarget.position, context.playerPosition)
        : movementDirection && vectorLength(movementDirection) > 0
          ? movementDirection
          : { x: 1, y: 0 },
    );
    context.onCast?.({
      weaponId: "w_sword",
      attackKind: "sword",
      origin: context.playerPosition,
      targetPosition: {
        x: context.playerPosition.x + aimDirection.x * weaponStats.sizePx,
        y: context.playerPosition.y + aimDirection.y * weaponStats.sizePx,
      },
      sizePx: weaponStats.sizePx,
      durationSeconds: waves.simulation.swordVisualLifetimeSec,
    });
    const halfArcRadians = this.swordArcRadians / 2;
    for (const target of targets) {
      const toTarget = subtract(target.position, context.playerPosition);
      const distance = vectorLength(toTarget);
      if (distance > weaponStats.sizePx + target.radiusPx) {
        continue;
      }
      if (distance > target.radiusPx) {
        const angularTolerance = Math.asin(Math.min(1, target.radiusPx / distance));
        const minimumDot = Math.cos(halfArcRadians + angularTolerance);
        if (dot(aimDirection, normalize(toTarget)) < minimumDot) continue;
      }
      events.push(
        this.createDamageEvent(
          "w_sword",
          "sword",
          target,
          weaponStats.damage,
          stats,
        ),
      );
    }
  }

  private resolveBeam(
    stats: CombatStats,
    context: WeaponFrameContext,
    targets: readonly CombatTarget[],
    weaponStats: WeaponStats,
    events: WeaponDamageEvent[],
  ): void {
    if (weaponStats.beamDurationSec === undefined || weaponStats.damageTickIntervalSec === undefined) {
      return;
    }
    const aimPoint = nearestDenseTarget(
      context.playerPosition,
      targets,
      this.kinematics.beamDensityRadiusPx,
    );
    const fallbackDirection = context.movementDirection ?? { x: 1, y: 0 };
    const direction = normalize(
      aimPoint ? subtract(aimPoint.position, context.playerPosition) : fallbackDirection,
    );
    const end = rayToBoundsEdge(context.playerPosition, direction, context.arenaBounds);
    const beamWidth = weaponStats.sizePx;
    context.onCast?.({
      weaponId: "w_beam",
      attackKind: "beam",
      origin: context.playerPosition,
      targetPosition: end,
      sizePx: beamWidth,
      durationSeconds: weaponStats.beamDurationSec,
    });
    const tickInterval = weaponStats.damageTickIntervalSec / stats.attackSpeedMultiplier;
    const tickCount = Math.round(weaponStats.beamDurationSec / tickInterval);

    for (const target of targets) {
      if (
        distanceToSegment(target.position, context.playerPosition, end) >
        beamWidth / 2 + target.radiusPx
      ) {
        continue;
      }
      for (let tickIndex = 0; tickIndex < tickCount; tickIndex += 1) {
        events.push(
          this.createDamageEvent(
            "w_beam",
            "beam",
            target,
            weaponStats.damage,
            stats,
            tickInterval * (tickIndex + 1),
            tickIndex,
          ),
        );
      }
    }
  }

  private createDamageEvent(
    weaponId: WeaponId,
    attackKind: WeaponAttackKind,
    target: CombatTarget,
    baseDamage: number,
    stats: CombatStats,
    impactDelaySec = 0,
    tickIndex?: number,
  ): WeaponDamageEvent {
    const critical = this.rng.nextFloat() < stats.critRatePct / PERCENT_DENOMINATOR;
    const damage =
      baseDamage *
      stats.finalDamageMultiplier *
      (critical ? stats.critDamagePct / PERCENT_DENOMINATOR : 1);
    return {
      weaponId,
      attackKind,
      targetId: target.id,
      damage,
      critical,
      impactDelaySec,
      ...(tickIndex === undefined ? {} : { tickIndex }),
    };
  }

  private advanceWeaponCooldown(
    weaponId: WeaponId,
    deltaSeconds: number,
    intervalSec: number,
  ): number {
    if (!Number.isFinite(intervalSec) || intervalSec <= 0) {
      throw new RangeError("weapon attack interval must be a positive finite number");
    }

    let timeRemaining = this.cooldownRemaining.get(weaponId) ?? 0;
    let timeToProcess = deltaSeconds;
    let attacks = 0;
    const comparisonTolerance = intervalSec * Number.EPSILON * 8;
    while (timeToProcess + comparisonTolerance >= timeRemaining) {
      timeToProcess = Math.max(0, timeToProcess - timeRemaining);
      attacks += 1;
      timeRemaining = intervalSec;
    }
    this.cooldownRemaining.set(weaponId, timeRemaining - timeToProcess);
    return attacks;
  }

  private validateKinematics(): void {
    for (const [name, value] of Object.entries(this.kinematics)) {
      if (!Number.isFinite(value) || value <= 0) {
        throw new RangeError(`${name} must be a positive finite number`);
      }
    }
  }
}

function validateFrame(
  deltaSeconds: number,
  stats: CombatStats,
  context: WeaponFrameContext,
): void {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) {
    throw new RangeError("deltaSeconds must be a non-negative finite number");
  }
  if (!Number.isFinite(stats.attackSpeedMultiplier) || stats.attackSpeedMultiplier <= 0) {
    throw new RangeError("attackSpeedMultiplier must be a positive finite number");
  }
  if (!Number.isFinite(stats.finalDamageMultiplier) || stats.finalDamageMultiplier < 0) {
    throw new RangeError("finalDamageMultiplier must be a non-negative finite number");
  }
  if (!Number.isFinite(stats.critRatePct) || stats.critRatePct < 0) {
    throw new RangeError("critRatePct must be a non-negative finite number");
  }
  if (!Number.isFinite(stats.critDamagePct) || stats.critDamagePct < 0) {
    throw new RangeError("critDamagePct must be a non-negative finite number");
  }
  validateVector(context.playerPosition);
  validateBounds(context.arenaBounds);
  const targetIds = new Set<string>();
  for (const target of context.targets) {
    validateVector(target.position);
    if (!target.id || !Number.isFinite(target.radiusPx) || target.radiusPx < 0) {
      throw new RangeError("targets require a non-empty id and a non-negative finite radius");
    }
    if (targetIds.has(target.id)) {
      throw new RangeError(`target ids must be unique: ${target.id}`);
    }
    targetIds.add(target.id);
  }
}

function validateVector(vector: Vector2): void {
  if (!Number.isFinite(vector.x) || !Number.isFinite(vector.y)) {
    throw new RangeError("positions must have finite coordinates");
  }
}

function validateBounds(bounds: ArenaBounds): void {
  if (
    !Number.isFinite(bounds.left) ||
    !Number.isFinite(bounds.top) ||
    !Number.isFinite(bounds.right) ||
    !Number.isFinite(bounds.bottom) ||
    bounds.right <= bounds.left ||
    bounds.bottom <= bounds.top
  ) {
    throw new RangeError("arena bounds must have positive finite width and height");
  }
}

function nearestTarget(
  origin: Vector2,
  targets: readonly CombatTarget[],
): CombatTarget | undefined {
  let nearest: CombatTarget | undefined;
  let minimumDistance = Number.POSITIVE_INFINITY;
  for (const target of targets) {
    const distance = distanceSquared(origin, target.position);
    if (distance < minimumDistance ||
      (distance === minimumDistance && nearest && target.id.localeCompare(nearest.id) < 0)) {
      nearest = target;
      minimumDistance = distance;
    }
  }
  return nearest;
}

function nearestDenseTarget(
  origin: Vector2,
  targets: readonly CombatTarget[],
  densityRadiusPx: number,
): CombatTarget | undefined {
  let bestTarget: CombatTarget | undefined;
  let bestClusterSize = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  const densityRadiusSquared = densityRadiusPx * densityRadiusPx;
  for (const candidate of targets) {
    let clusterSize = 0;
    for (const target of targets) {
      if (distanceSquared(candidate.position, target.position) <= densityRadiusSquared) clusterSize += 1;
    }
    const distance = distanceSquared(origin, candidate.position);
    if (
      clusterSize > bestClusterSize ||
      (clusterSize === bestClusterSize && distance < bestDistance) ||
      (clusterSize === bestClusterSize && distance === bestDistance && candidate.id < (bestTarget?.id ?? ""))
    ) {
      bestTarget = candidate;
      bestClusterSize = clusterSize;
      bestDistance = distance;
    }
  }
  return bestTarget;
}

function rayToBoundsEdge(origin: Vector2, direction: Vector2, bounds: ArenaBounds): Vector2 {
  const distances = [
    direction.x > 0 ? (bounds.right - origin.x) / direction.x : Number.POSITIVE_INFINITY,
    direction.x < 0 ? (bounds.left - origin.x) / direction.x : Number.POSITIVE_INFINITY,
    direction.y > 0 ? (bounds.bottom - origin.y) / direction.y : Number.POSITIVE_INFINITY,
    direction.y < 0 ? (bounds.top - origin.y) / direction.y : Number.POSITIVE_INFINITY,
  ].filter((distance) => distance >= 0);
  const travelDistance = Math.min(...distances);
  return {
    x: origin.x + direction.x * travelDistance,
    y: origin.y + direction.y * travelDistance,
  };
}

function distanceToSegment(point: Vector2, start: Vector2, end: Vector2): number {
  const segment = subtract(end, start);
  const segmentLengthSquared = dot(segment, segment);
  if (segmentLengthSquared === 0) {
    return distanceBetween(point, start);
  }
  const fromStart = subtract(point, start);
  const projectedRatio = Math.max(0, Math.min(1, dot(fromStart, segment) / segmentLengthSquared));
  const closestPoint = {
    x: start.x + segment.x * projectedRatio,
    y: start.y + segment.y * projectedRatio,
  };
  return distanceBetween(point, closestPoint);
}

function distanceSquared(left: Vector2, right: Vector2): number {
  const x = left.x - right.x;
  const y = left.y - right.y;
  return x * x + y * y;
}

function distanceBetween(left: Vector2, right: Vector2): number {
  return Math.hypot(left.x - right.x, left.y - right.y);
}

function subtract(left: Vector2, right: Vector2): Vector2 {
  return { x: left.x - right.x, y: left.y - right.y };
}

function vectorLength(vector: Vector2): number {
  return Math.hypot(vector.x, vector.y);
}

function normalize(vector: Vector2): Vector2 {
  const length = vectorLength(vector);
  return length === 0 ? { x: 1, y: 0 } : { x: vector.x / length, y: vector.y / length };
}

function dot(left: Vector2, right: Vector2): number {
  return left.x * right.x + left.y * right.y;
}
