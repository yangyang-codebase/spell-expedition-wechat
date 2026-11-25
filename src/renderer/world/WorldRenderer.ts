import { clampDevicePixelRatio } from "../../platform/geometry";
import type {
  BattleAttackSnapshot,
  BattleDamageTextSnapshot,
  BattleEnemySnapshot,
  BattleSnapshot,
  BattleWeaponSnapshot,
} from "../../core/battle";
import { ObjectPool } from "../../core/engine";
import { waves } from "../../config";
import {
  SpriteCache,
  type CreateOffscreenCanvas,
  type WorldSpriteId,
} from "./SpriteCache";

const GRID_SPACING_PX = 56;
const GRID_PARALLAX_RATIO = 0.12;
const GRID_MAJOR_EVERY = 4;
const LOGICAL_WIDTH_PX = waves.simulation.viewportWidthPx;
const ENEMY_HIT_FLASH_SECONDS = 0.16;
const CAMERA_SHAKE_DECAY_PER_SECOND = 8;
const CAMERA_SHAKE_FREQUENCY = 93;
const CAMERA_SHAKE_MAX_PX = 5;
const LARGE_ENEMY_KILL_SHAKE_RATIO = 0.7;
const DAMAGE_TEXT_RISE_PX_PER_SECOND = 24;
const FULL_CIRCLE_RADIANS = Math.PI * 2;
const TASK_DIRECTION_ARROW_PADDING_PX = 24;
const ENEMY_DRAW_ORDER = ["normal", "elite", "boss"] as const;
const PLAYER_SKILL_RINGS = [
  { skillId: "s_demon", color: "#ff5eec", radius: 25, width: 2 },
  { skillId: "s_holy", color: "#ffe58a", radius: 29, width: 3 },
  { skillId: "s_life", color: "#87ff79", radius: 34, width: 2 },
] as const;

export interface WorldRendererOptions {
  /** Viewport dimensions before applying device pixel ratio. */
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly devicePixelRatio: number;
  /** Minimum arrow-center height in 375px-base logical coordinates. */
  readonly topInsetPx?: number;
  readonly createOffscreenCanvas: CreateOffscreenCanvas;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

interface CameraOffset {
  readonly x: number;
  readonly y: number;
}

interface HitFlashState {
  remainingSeconds: number;
}

interface PooledDamageText {
  text: string;
  x: number;
  y: number;
  remainingSeconds: number;
  lifetimeSeconds: number;
  critical: boolean;
  color: string;
}

export function worldToScreen(
  worldX: number,
  worldY: number,
  cameraX: number,
  cameraY: number,
  viewportWidthPx: number,
  viewportHeightPx: number,
  offset: CameraOffset = { x: 0, y: 0 },
): ScreenPoint {
  return {
    x: worldX - cameraX + viewportWidthPx / 2 + offset.x,
    y: worldY - cameraY + viewportHeightPx / 2 + offset.y,
  };
}

export function screenEdgePoint(
  directionX: number,
  directionY: number,
  viewportWidthPx: number,
  viewportHeightPx: number,
  topInsetPx = TASK_DIRECTION_ARROW_PADDING_PX,
): ScreenPoint | undefined {
  const magnitude = Math.hypot(directionX, directionY);
  if (!Number.isFinite(magnitude) || magnitude === 0) {
    return undefined;
  }

  const normalizedX = directionX / magnitude;
  const normalizedY = directionY / magnitude;
  const horizontalScale = Math.abs(normalizedX) > 0
    ? (viewportWidthPx / 2 - TASK_DIRECTION_ARROW_PADDING_PX) / Math.abs(normalizedX)
    : Infinity;
  const verticalScale = Math.abs(normalizedY) > 0
    ? Math.max(0, viewportHeightPx / 2 - (
        normalizedY < 0 ? Math.max(TASK_DIRECTION_ARROW_PADDING_PX, topInsetPx) : TASK_DIRECTION_ARROW_PADDING_PX
      )) / Math.abs(normalizedY)
    : Infinity;
  const scale = Math.min(horizontalScale, verticalScale);
  return {
    x: viewportWidthPx / 2 + normalizedX * scale,
    y: viewportHeightPx / 2 + normalizedY * scale,
  };
}

export class WorldRenderer {
  readonly sprites: SpriteCache;
  private dpr = 1;
  private logicalHeightPx = 0;
  private pixelScale = 1;
  private topInsetPx = TASK_DIRECTION_ARROW_PADDING_PX;

  private readonly activeHitFlashes = new Map<string, HitFlashState>();
  private readonly previousEnemyHealth = new Map<string, number>();
  private readonly previousLargeEnemyIds = new Set<string>();
  private readonly damageTextPool = new ObjectPool<PooledDamageText>(
    createDamageText,
  );
  private readonly activeDamageTexts = new Map<string, PooledDamageText>();
  private cameraShakeStrength = 0;
  private animationSeconds = 0;
  private previousPlayer: BattleSnapshot["player"] | undefined;

  constructor(
    private readonly context: CanvasRenderingContext2D,
    options: WorldRendererOptions,
  ) {
    this.resize(options.viewportWidthPx, options.viewportHeightPx, options.devicePixelRatio, options.topInsetPx);
    this.sprites = new SpriteCache(options.createOffscreenCanvas);
  }

  get devicePixelRatio(): number {
    return this.dpr;
  }

  resize(width: number, height: number, dpr: number, topInsetPx = this.topInsetPx): void {
    validateViewport(width, height);
    this.dpr = clampDevicePixelRatio(dpr);
    const viewportScale = width / LOGICAL_WIDTH_PX;
    this.logicalHeightPx = height / viewportScale;
    this.pixelScale = this.dpr * viewportScale;
    this.topInsetPx = Number.isFinite(topInsetPx) ? topInsetPx : TASK_DIRECTION_ARROW_PADDING_PX;
  }

  reset(): void {
    this.activeHitFlashes.clear();
    this.previousEnemyHealth.clear();
    this.previousLargeEnemyIds.clear();
    this.activeDamageTexts.clear();
    this.damageTextPool.reset();
    this.cameraShakeStrength = 0;
    this.animationSeconds = 0;
    this.previousPlayer = undefined;
  }

  render(snapshot: BattleSnapshot, frameDeltaSeconds: number): void {
    const deltaSeconds = Number.isFinite(frameDeltaSeconds)
      ? Math.max(0, frameDeltaSeconds)
      : 0;
    this.animationSeconds += deltaSeconds;
    this.updateEnemyFeedback(snapshot, deltaSeconds);
    const cameraOffset = this.updateCameraShake(deltaSeconds);
    this.updateDamageTextPool(snapshot);

    const context = this.context;
    context.save();
    context.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = "#080a12";
    context.fillRect(
      0,
      0,
      LOGICAL_WIDTH_PX,
      this.logicalHeightPx,
    );
    this.drawBackground(snapshot);
    this.drawTask(snapshot, cameraOffset);
    this.drawWeapons(snapshot, cameraOffset);
    this.drawAttacks(snapshot.attacks, snapshot, cameraOffset);
    this.drawBossWarnings(snapshot, cameraOffset);
    this.drawEnemies(snapshot, cameraOffset);
    this.drawPickups(snapshot, cameraOffset);
    this.drawPlants(snapshot, cameraOffset);
    this.drawPlayer(snapshot, cameraOffset);
    this.drawDamageTexts(snapshot, cameraOffset);
    context.restore();
  }

  getDamageTextPoolStatistics(): {
    readonly active: number;
    readonly available: number;
    readonly created: number;
  } {
    return {
      active: this.damageTextPool.activeCount,
      available: this.damageTextPool.availableCount,
      created: this.damageTextPool.totalCreatedCount,
    };
  }

  private drawBackground(snapshot: BattleSnapshot): void {
    const context = this.context;
    const width = LOGICAL_WIDTH_PX;
    const height = this.logicalHeightPx;
    const gridX = width / 2 - snapshot.player.position.x * GRID_PARALLAX_RATIO;
    const gridY = height / 2 - snapshot.player.position.y * GRID_PARALLAX_RATIO;
    const offsetX = positiveModulo(gridX, GRID_SPACING_PX);
    const offsetY = positiveModulo(gridY, GRID_SPACING_PX);

    context.save();
    context.lineWidth = 1;
    for (let x = offsetX, column = -Math.floor(gridX / GRID_SPACING_PX);
      x <= width; x += GRID_SPACING_PX, column += 1) {
      context.beginPath();
      context.strokeStyle = column % GRID_MAJOR_EVERY === 0
        ? "rgba(44, 70, 114, 0.38)"
        : "rgba(31, 46, 77, 0.25)";
      context.moveTo(x, 0);
      context.lineTo(x, height);
      context.stroke();
    }
    for (let y = offsetY, row = -Math.floor(gridY / GRID_SPACING_PX);
      y <= height; y += GRID_SPACING_PX, row += 1) {
      context.beginPath();
      context.strokeStyle = row % GRID_MAJOR_EVERY === 0
        ? "rgba(44, 70, 114, 0.38)"
        : "rgba(31, 46, 77, 0.25)";
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }
    context.restore();
  }

  private drawTask(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const task = snapshot.task;
    if (!task) {
      return;
    }
    const point = this.toScreen(task.position.x, task.position.y, snapshot, cameraOffset);
    const context = this.context;
    const progress = clampRatio(task.progress, task.requiredProgress);
    context.save();
    context.globalAlpha = 0.72;
    context.beginPath();
    context.arc(point.x, point.y, task.radiusPx, 0, FULL_CIRCLE_RADIANS);
    context.fillStyle = task.currentHealth !== undefined
      ? "rgba(104, 143, 255, 0.12)"
      : task.currentKills !== undefined
        ? "rgba(255, 62, 103, 0.10)"
        : "rgba(146, 57, 255, 0.12)";
    context.fill();
    context.strokeStyle = task.currentHealth !== undefined
      ? "#8ca7ff"
      : task.currentKills !== undefined
        ? "#ff537a"
        : "#a965ff";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(point.x, point.y, task.radiusPx, 0, FULL_CIRCLE_RADIANS);
    context.stroke();
    context.lineWidth = 4;
    context.beginPath();
    context.arc(
      point.x,
      point.y,
      task.radiusPx + 6,
      -Math.PI / 2,
      -Math.PI / 2 + FULL_CIRCLE_RADIANS * progress,
    );
    context.stroke();
    context.restore();

    if (task.currentHealth !== undefined && task.maxHealth !== undefined) {
      this.drawHealthBar(
        point.x,
        point.y - task.radiusPx - 10,
        task.currentHealth,
        task.maxHealth,
        task.radiusPx * 1.5,
        "#9aaeff",
      );
      this.drawSprite("crystal", point.x, point.y, task.radiusPx * 0.9, 0.9);
    }
    if (
      point.x < 0 || point.x > LOGICAL_WIDTH_PX ||
      point.y < 0 || point.y > this.logicalHeightPx
    ) {
      this.drawTaskDirectionArrow(task.directionFromPlayer);
    }
  }

  private drawTaskDirectionArrow(direction: ScreenPoint): void {
    const point = screenEdgePoint(
      direction.x,
      direction.y,
      LOGICAL_WIDTH_PX,
      this.logicalHeightPx,
      this.topInsetPx,
    );
    if (!point) {
      return;
    }

    const context = this.context;
    context.save();
    context.translate(point.x, point.y);
    context.rotate(Math.atan2(direction.y, direction.x) + Math.PI / 2);
    context.globalAlpha = 0.9;
    context.fillStyle = "#b98bff";
    context.strokeStyle = "#f3e7ff";
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(0, -8);
    context.lineTo(7, 7);
    context.lineTo(0, 4);
    context.lineTo(-7, 7);
    context.closePath();
    context.fill();
    context.stroke();
    context.restore();
  }

  private drawBossWarnings(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    for (const enemy of snapshot.enemies) {
      const warning = enemy.bossWarning;
      if (!warning) {
        continue;
      }
      const point = this.toScreen(
        warning.position.x,
        warning.position.y,
        snapshot,
        cameraOffset,
      );
      const fullWarningSeconds = waves.boss.redAreaAttack.warningDurationSec;
      const elapsedRatio = 1 - clampRatio(warning.secondsRemaining, fullWarningSeconds);
      const expandedRadius = warning.radiusPx * (0.58 + elapsedRatio * 0.42);
      const context = this.context;
      context.save();
      context.globalAlpha = 0.42;
      context.fillStyle = "rgba(255, 40, 77, 0.22)";
      context.beginPath();
      context.moveTo(point.x, point.y);
      context.arc(
        point.x,
        point.y,
        warning.radiusPx,
        -Math.PI / 2,
        -Math.PI / 2 + FULL_CIRCLE_RADIANS * elapsedRatio,
      );
      context.closePath();
      context.fill();
      context.globalAlpha = 0.28;
      context.fillStyle = "#ff294f";
      context.beginPath();
      context.arc(point.x, point.y, warning.radiusPx, 0, FULL_CIRCLE_RADIANS);
      context.fill();
      context.globalAlpha = 0.9;
      context.strokeStyle = "#ff6480";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(point.x, point.y, warning.radiusPx, 0, FULL_CIRCLE_RADIANS);
      context.stroke();
      context.globalAlpha = 0.65;
      context.beginPath();
      context.arc(point.x, point.y, expandedRadius, 0, FULL_CIRCLE_RADIANS);
      context.stroke();
      context.restore();
    }
  }

  private drawEnemies(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    for (const kind of ENEMY_DRAW_ORDER) {
      for (const enemy of snapshot.enemies) {
        if (enemy.kind !== kind) {
          continue;
        }

        const point = this.toScreen(
          enemy.position.x,
          enemy.position.y,
          snapshot,
          cameraOffset,
        );
        const radius = enemy.radiusPx * (enemy.kind === "boss" ? 1.5 : 1.25);
        const spriteId = enemySpriteId(enemy);
        this.drawSprite(spriteId, point.x, point.y, radius * 2);
        if (enemy.kind === "boss" || enemy.kind === "elite") {
          this.drawHealthBar(
            point.x,
            point.y - radius - 9,
            enemy.currentHp,
            enemy.maxHp,
            radius * 2.2,
            enemy.kind === "boss" ? "#ff5278" : "#e77bff",
          );
        }
        const flash = this.activeHitFlashes.get(enemy.id);
        if (flash && flash.remainingSeconds > 0) {
          this.drawSprite(
            "hit-flash",
            point.x,
            point.y,
            radius * 2.15,
            flash.remainingSeconds / ENEMY_HIT_FLASH_SECONDS,
          );
        }
        const context = this.context;
        context.save();
        context.globalAlpha = 0.85;
        context.strokeStyle = enemy.kind === "boss" ? "#ff466d" : "#f4d9ff";
        context.lineWidth = enemy.kind === "boss" ? 2 : 1;
        context.beginPath();
        context.arc(point.x, point.y, radius * 0.82, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.restore();
      }
    }
  }

  private drawWeapons(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    for (const weapon of snapshot.weapons) {
      if (weapon.weaponId === "w_orbs") {
        this.drawOrbitingWeapon(weapon, snapshot, cameraOffset);
      }
    }
  }

  private drawOrbitingWeapon(
    weapon: BattleWeaponSnapshot,
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const positions = weapon.orbitingPositions;
    const first = positions?.[0];
    if (!positions || !first) {
      return;
    }
    const player = this.toScreen(weapon.position.x, weapon.position.y, snapshot, cameraOffset);
    const orbitRadius = Math.hypot(
      first.x - weapon.position.x,
      first.y - weapon.position.y,
    );
    const context = this.context;
    context.save();
    context.globalAlpha = 0.32;
    context.strokeStyle = "#5bdfff";
    context.lineWidth = 1;
    context.setLineDash([3, 5]);
    context.beginPath();
    context.arc(player.x, player.y, orbitRadius, 0, FULL_CIRCLE_RADIANS);
    context.stroke();
    context.restore();

    for (const position of positions) {
      const point = this.toScreen(position.x, position.y, snapshot, cameraOffset);
      this.drawSprite("weapon-orb", point.x, point.y, weapon.sizePx * 1.8);
    }
  }

  private drawPickups(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    for (const orb of snapshot.experienceOrbs) {
      const point = this.toScreen(
        orb.position.x,
        orb.position.y,
        snapshot,
        cameraOffset,
      );
      this.drawSprite("experience", point.x, point.y, 15);
    }
    for (const drop of snapshot.eliteDrops) {
      const point = this.toScreen(
        drop.position.x,
        drop.position.y,
        snapshot,
        cameraOffset,
      );
      this.drawSprite(
        drop.kind === "experience_magnet" ? "experience-magnet" : "healing-orb",
        point.x,
        point.y,
        23,
      );
    }
    if (snapshot.pendingModal?.type === "treasure_choice") {
      const player = this.toScreen(
        snapshot.player.position.x,
        snapshot.player.position.y,
        snapshot,
        cameraOffset,
      );
      this.drawSprite("treasure", player.x, player.y - 42, 32);
    }
  }

  private drawPlants(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    for (const plant of snapshot.plants) {
      const point = this.toScreen(
        plant.position.x,
        plant.position.y,
        snapshot,
        cameraOffset,
      );
      this.drawSprite("plant", point.x, point.y, 36 * plant.radiusMultiplier);
      const context = this.context;
      context.save();
      context.globalAlpha = 0.25;
      context.strokeStyle = "#a4ff58";
      context.lineWidth = 1;
      context.beginPath();
      context.arc(point.x, point.y, 11 * plant.radiusMultiplier, 0, FULL_CIRCLE_RADIANS);
      context.stroke();
      context.restore();
    }
  }

  private drawPlayer(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const point = this.toScreen(
      snapshot.player.position.x,
      snapshot.player.position.y,
      snapshot,
      cameraOffset,
    );
    const context = this.context;
    context.save();
    context.globalAlpha = 0.9;
    context.lineWidth = 1;
    context.strokeStyle = "#52efff";
    context.beginPath();
    context.arc(point.x, point.y, 20, 0, FULL_CIRCLE_RADIANS);
    context.stroke();
    for (const ring of PLAYER_SKILL_RINGS) {
      if (!snapshot.player.skills.some(
        (skill) => skill.skillId === ring.skillId && skill.phase === "active",
      )) {
        continue;
      }
      context.strokeStyle = ring.color;
      context.lineWidth = ring.width;
      context.beginPath();
      context.arc(point.x, point.y, ring.radius, 0, FULL_CIRCLE_RADIANS);
      context.stroke();
    }
    context.restore();
    this.drawSprite("player", point.x, point.y, 37);

    context.save();
    context.strokeStyle = "#d7ffff";
    context.globalAlpha = 0.9;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(point.x, point.y);
    context.lineTo(
      point.x + snapshot.player.heading.x * 18,
      point.y + snapshot.player.heading.y * 18,
    );
    context.stroke();
    context.restore();
  }

  private drawAttacks(
    attacks: readonly BattleAttackSnapshot[],
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const drawnAreaEffects = new Set<string>();
    for (const attack of attacks) {
      if (attack.kind === "enemy_projectile") {
        const point = this.toScreen(attack.position.x, attack.position.y, snapshot, cameraOffset);
        this.drawSprite("enemy-projectile", point.x, point.y, Math.max(14, attack.sizePx * 2.4));
        continue;
      }
      const effectGroup = attackEffectGroupKey(attack);
      if (effectGroup && drawnAreaEffects.has(effectGroup)) {
        continue;
      }
      if (effectGroup) {
        drawnAreaEffects.add(effectGroup);
      }
      this.drawWeaponAttack(attack, snapshot, cameraOffset);
    }
  }

  private drawWeaponAttack(
    attack: BattleAttackSnapshot,
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    const origin = this.toScreen(attack.origin.x, attack.origin.y, snapshot, cameraOffset);
    const target = this.toScreen(
      attack.targetPosition.x,
      attack.targetPosition.y,
      snapshot,
      cameraOffset,
    );
    const current = this.toScreen(
      attack.position.x,
      attack.position.y,
      snapshot,
      cameraOffset,
    );
    const size = attack.sizePx;

    switch (attack.attackKind) {
      case "missile": {
        const traveled = Math.hypot(current.x - origin.x, current.y - origin.y);
        const tailRatio = traveled > 0 ? Math.min(1, size * 3 / traveled) : 0;
        context.save();
        context.globalAlpha = 0.42;
        context.strokeStyle = "#ff70dc";
        context.lineWidth = Math.max(2, size * 0.28);
        context.beginPath();
        context.moveTo(
          current.x + (origin.x - current.x) * tailRatio,
          current.y + (origin.y - current.y) * tailRatio,
        );
        context.lineTo(current.x, current.y);
        context.stroke();
        context.restore();
        this.drawSprite("weapon-missile", current.x, current.y, size * 1.7);
        return;
      }
      case "pulse": {
        const progress = 1 - clampRatio(attack.secondsRemaining, waves.simulation.attackVisualLifetimeSec);
        const expandedSize = size * (0.55 + 0.45 * progress);
        this.drawSprite("weapon-pulse", origin.x, origin.y, expandedSize * 2, 0.09);
        context.save();
        context.globalAlpha = attack.phase === "impact" ? 0.16 : 0.22;
        context.strokeStyle = "#bd69ff";
        context.lineWidth = Math.max(2, expandedSize * 0.07);
        context.beginPath();
        context.arc(origin.x, origin.y, expandedSize, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.globalAlpha *= 0.56;
        context.lineWidth *= 0.55;
        context.beginPath();
        context.arc(origin.x, origin.y, expandedSize * 0.78, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.restore();
        return;
      }
      case "meteor": {
        const pending = attack.phase === "pending";
        context.save();
        context.globalAlpha = 0.42;
        context.strokeStyle = "#ff9a5e";
        context.lineWidth = 2;
        if (pending) {
          context.setLineDash([4, 4]);
        }
        context.beginPath();
        context.arc(target.x, target.y, size, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.setLineDash([]);
        if (!pending) {
          context.globalAlpha = 0.3;
          context.strokeStyle = "#ffe1a1";
          context.lineWidth = Math.max(2, size * 0.12);
          context.beginPath();
          context.moveTo(target.x, 0);
          context.lineTo(target.x, target.y);
          context.stroke();
        }
        context.restore();
        this.drawSprite("weapon-meteor", target.x, target.y, size * 1.8, pending ? 0.16 : 0.38);
        return;
      }
      case "sword": {
        const angle = Math.atan2(target.y - origin.y, target.x - origin.x);
        context.save();
        context.globalAlpha = 0.31;
        context.strokeStyle = "#9feaff";
        context.lineWidth = Math.max(3, size * 0.18);
        context.beginPath();
        context.arc(
          origin.x,
          origin.y,
          size,
          angle - Math.PI / 3,
          angle + Math.PI / 3,
        );
        context.stroke();
        context.restore();
        this.drawSprite("weapon-sword", target.x, target.y, size * 0.5, 0.25);
        return;
      }
      case "beam": {
        const distance = Math.hypot(target.x - origin.x, target.y - origin.y);
        const directionX = distance > 0 ? (target.x - origin.x) / distance : snapshot.player.heading.x;
        const directionY = distance > 0 ? (target.y - origin.y) / distance : snapshot.player.heading.y;
        const beamLength = Math.hypot(LOGICAL_WIDTH_PX, this.logicalHeightPx);
        const end = {
          x: origin.x + directionX * beamLength,
          y: origin.y + directionY * beamLength,
        };
        this.drawSprite("weapon-beam", origin.x, origin.y, size * 2, 0.26);
        context.save();
        context.globalAlpha = 0.18;
        context.strokeStyle = "#53bfff";
        context.lineWidth = size * 2.2;
        context.beginPath();
        context.moveTo(origin.x, origin.y);
        context.lineTo(end.x, end.y);
        context.stroke();
        context.globalAlpha = 0.82;
        context.strokeStyle = "#f5fdff";
        context.lineWidth = Math.max(2, size * 0.35);
        context.beginPath();
        context.moveTo(origin.x, origin.y);
        context.lineTo(end.x, end.y);
        context.stroke();
        context.restore();
        return;
      }
      case "orb":
        this.drawSprite("weapon-orb", current.x, current.y, size * 1.6, 0.5);
        return;
    }
  }

  private drawDamageTexts(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    context.save();
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = "600 13px system-ui, sans-serif";
    for (const visual of this.activeDamageTexts.values()) {
      const rise = (
        visual.lifetimeSeconds - visual.remainingSeconds
      ) * DAMAGE_TEXT_RISE_PX_PER_SECOND;
      const point = this.toScreen(visual.x, visual.y - rise, snapshot, cameraOffset);
      context.globalAlpha = clamp(visual.remainingSeconds / visual.lifetimeSeconds, 0, 1);
      context.fillStyle = visual.critical ? "#fff1a6" : visual.color;
      context.font = visual.critical
        ? "700 16px system-ui, sans-serif"
        : "600 13px system-ui, sans-serif";
      context.fillText(visual.text, point.x, point.y);
    }
    context.restore();
  }

  private toScreen(
    worldX: number,
    worldY: number,
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): ScreenPoint {
    return worldToScreen(
      worldX,
      worldY,
      snapshot.player.position.x,
      snapshot.player.position.y,
      LOGICAL_WIDTH_PX,
      this.logicalHeightPx,
      cameraOffset,
    );
  }

  private drawHealthBar(
    centerX: number,
    centerY: number,
    currentHp: number,
    maxHp: number,
    width: number,
    fillColor: string,
  ): void {
    if (maxHp <= 0) {
      return;
    }
    const barWidth = Math.max(18, width);
    const barHeight = 3;
    const ratio = clampRatio(currentHp, maxHp);
    const context = this.context;
    context.save();
    context.globalAlpha = 0.86;
    context.fillStyle = "rgba(4, 6, 12, 0.82)";
    context.fillRect(centerX - barWidth / 2, centerY, barWidth, barHeight);
    context.fillStyle = fillColor;
    context.fillRect(centerX - barWidth / 2, centerY, barWidth * ratio, barHeight);
    context.restore();
  }

  private drawSprite(
    id: WorldSpriteId,
    x: number,
    y: number,
    sizePx: number,
    alpha = 1,
  ): void {
    const context = this.context;
    context.save();
    context.globalAlpha = clamp(alpha, 0, 1);
    context.drawImage(
      // The platform surface type is structural. Both adapters provide a drawable canvas.
      this.sprites.get(id) as CanvasImageSource,
      x - sizePx / 2,
      y - sizePx / 2,
      sizePx,
      sizePx,
    );
    context.restore();
  }

  private updateEnemyFeedback(snapshot: BattleSnapshot, deltaSeconds: number): void {
    const activeIds = new Set<string>();
    for (const enemy of snapshot.enemies) {
      activeIds.add(enemy.id);
      const previousHealth = this.previousEnemyHealth.get(enemy.id);
      if (previousHealth !== undefined && enemy.currentHp < previousHealth) {
        this.activeHitFlashes.set(enemy.id, {
          remainingSeconds: ENEMY_HIT_FLASH_SECONDS,
        });
      } else {
        const flash = this.activeHitFlashes.get(enemy.id);
        if (flash) {
          flash.remainingSeconds = Math.max(0, flash.remainingSeconds - deltaSeconds);
        }
      }
      this.previousEnemyHealth.set(enemy.id, enemy.currentHp);
    }

    for (const id of this.previousLargeEnemyIds) {
      // The battle snapshot only removes enemies on death.
      if (!activeIds.has(id)) {
        this.cameraShakeStrength = Math.max(
          this.cameraShakeStrength,
          CAMERA_SHAKE_MAX_PX * LARGE_ENEMY_KILL_SHAKE_RATIO,
        );
      }
    }
    for (const id of this.previousEnemyHealth.keys()) {
      if (!activeIds.has(id)) {
        this.previousEnemyHealth.delete(id);
        this.activeHitFlashes.delete(id);
      }
    }
    this.previousLargeEnemyIds.clear();
    for (const enemy of snapshot.enemies) {
      if (enemy.kind !== "normal") {
        this.previousLargeEnemyIds.add(enemy.id);
      }
    }

    const previous = this.previousPlayer;
    const player = snapshot.player;
    const hpBeforeDamage = previous && previous.maxHp === player.maxHp
      ? previous.currentHp
      : previous && Math.ceil(previous.currentHp / previous.maxHp * player.maxHp);
    if (hpBeforeDamage !== undefined && player.currentHp < hpBeforeDamage) {
      this.cameraShakeStrength = Math.max(this.cameraShakeStrength, CAMERA_SHAKE_MAX_PX);
    }
    this.previousPlayer = player;
  }

  private updateCameraShake(
    deltaSeconds: number,
  ): CameraOffset {
    this.cameraShakeStrength *= Math.exp(-CAMERA_SHAKE_DECAY_PER_SECOND * deltaSeconds);
    const strength = this.cameraShakeStrength;
    const phase = this.animationSeconds * CAMERA_SHAKE_FREQUENCY;
    return {
      x: Math.sin(phase) * strength,
      y: Math.cos(phase * 0.83) * strength * 0.72,
    };
  }

  private updateDamageTextPool(snapshot: BattleSnapshot): void {
    const activeIds = new Set<string>();
    for (const damage of snapshot.damageTexts) {
      activeIds.add(damage.id);
      let visual = this.activeDamageTexts.get(damage.id);
      if (!visual) {
        visual = this.damageTextPool.acquire();
        this.activeDamageTexts.set(damage.id, visual);
      }
      updateDamageText(visual, damage);
    }
    for (const [id, visual] of this.activeDamageTexts) {
      if (!activeIds.has(id)) {
        this.activeDamageTexts.delete(id);
        this.damageTextPool.release(visual);
      }
    }
  }
}

function createDamageText(): PooledDamageText {
  return {
    text: "",
    x: 0,
    y: 0,
    remainingSeconds: 0,
    lifetimeSeconds: 1,
    critical: false,
    color: "#ffffff",
  };
}

function updateDamageText(
  target: PooledDamageText,
  snapshot: BattleDamageTextSnapshot,
): void {
  target.text = Math.round(snapshot.damage).toString();
  target.x = snapshot.position.x;
  target.y = snapshot.position.y;
  target.remainingSeconds = snapshot.secondsRemaining;
  target.lifetimeSeconds = waves.simulation.damageTextLifetimeSec;
  target.critical = snapshot.critical;
  target.color = snapshot.source === "plant"
    ? "#a4ff58"
    : snapshot.source === "reflection"
      ? "#fff08b"
      : "#f3f8ff";
}

function enemySpriteId(enemy: BattleEnemySnapshot): WorldSpriteId {
  if (enemy.kind === "boss") {
    return "enemy-boss";
  }
  if (enemy.kind === "elite") {
    return "enemy-elite";
  }
  switch (enemy.typeId) {
    case "raider":
      return "enemy-raider";
    case "ranger":
      return "enemy-ranger";
    case "charger":
      return "enemy-charger";
    default:
      return "enemy-stalker";
  }
}

function attackEffectGroupKey(attack: BattleAttackSnapshot): string | undefined {
  const weaponId = attack.weaponId ?? "";
  if (
    attack.attackKind === "pulse" ||
    attack.attackKind === "sword" ||
    attack.attackKind === "beam"
  ) {
    const originCellX = Math.round(attack.origin.x / 32);
    const originCellY = Math.round(attack.origin.y / 32);
    return `${weaponId}:${attack.attackKind}:${originCellX}:${originCellY}`;
  }
  if (attack.attackKind === "meteor") {
    const impactCellSize = Math.max(attack.sizePx, 1);
    const impactCellX = Math.round(attack.targetPosition.x / impactCellSize);
    const impactCellY = Math.round(attack.targetPosition.y / impactCellSize);
    return `${weaponId}:meteor:${impactCellX}:${impactCellY}`;
  }
  return undefined;
}

function clampRatio(value: number, maximum: number): number {
  return maximum > 0 ? clamp(value / maximum, 0, 1) : 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function validateViewport(width: number, height: number): void {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new RangeError("Viewport dimensions must be positive finite numbers");
  }
}
