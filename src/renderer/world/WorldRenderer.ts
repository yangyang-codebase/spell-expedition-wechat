import { clampDevicePixelRatio } from "../../platform/geometry";
import type {
  BattleAttackSnapshot,
  BattleDamageTextSnapshot,
  BattleEnemySnapshot,
  BattleSnapshot,
} from "../../core/battle";
import { ObjectPool, SeededRng } from "../../core/engine";
import { waves, weapons as weaponsConfig } from "../../config";
import {
  SpriteCache,
  type CreateOffscreenCanvas,
  type WorldSpriteId,
} from "./SpriteCache";

const LOGICAL_HEIGHT_PX = waves.simulation.viewportHeightPx;
const ENEMY_HIT_FLASH_SECONDS = 0.16;
const CAMERA_SHAKE_DECAY_PER_SECOND = 8;
const CAMERA_SHAKE_FREQUENCY = 93;
const CAMERA_SHAKE_MAX_PX = 5;
const LARGE_ENEMY_KILL_SHAKE_RATIO = 0.7;
const DAMAGE_TEXT_RISE_PX_PER_SECOND = 24;
const FULL_CIRCLE_RADIANS = Math.PI * 2;
const TASK_DIRECTION_ARROW_PADDING_PX = 24;
const ENEMY_DRAW_ORDER = ["normal", "elite", "boss"] as const;
const ARENA_EDGE_COLOR = "rgba(140, 94, 126, 0.86)";
const ARENA_VOID_COLOR = "rgba(1, 2, 8, 0.96)";
const ARENA_RUNE_COLOR = "rgba(119, 93, 125, 0.17)";
const PILLAR_SHADOW_COLOR = "rgba(0, 0, 0, 0.48)";
const RIFT_COLORS = {
  normal: { outer: "#a05aff", inner: "#45205e" },
  elite: { outer: "#df55ff", inner: "#541c60" },
  boss: { outer: "#ff3c67", inner: "#60152c" },
} as const;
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
  private logicalWidthPx = waves.simulation.viewportWidthPx;
  private logicalHeightPx = LOGICAL_HEIGHT_PX;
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
    const viewportScale = height / LOGICAL_HEIGHT_PX;
    this.logicalWidthPx = width / viewportScale;
    this.logicalHeightPx = LOGICAL_HEIGHT_PX;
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
      this.logicalWidthPx,
      this.logicalHeightPx,
    );
    this.drawArenaGround(snapshot, cameraOffset);
    this.drawSpawnPoints(snapshot, cameraOffset);
    this.drawTask(snapshot, cameraOffset);
    this.drawSpawnRifts(snapshot, cameraOffset);
    this.drawAttacks(snapshot.attacks, snapshot, cameraOffset);
    this.drawBossWarnings(snapshot, cameraOffset);
    this.drawArenaPillars(snapshot, cameraOffset);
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

  private drawArenaGround(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    const arena = snapshot.arena;
    const topLeft = this.toScreen(0, 0, snapshot, cameraOffset);
    const bottomRight = this.toScreen(arena.widthPx, arena.heightPx, snapshot, cameraOffset);
    const width = this.logicalWidthPx;
    const height = this.logicalHeightPx;
    const left = topLeft.x;
    const top = topLeft.y;
    const right = bottomRight.x;
    const bottom = bottomRight.y;

    context.save();
    context.fillStyle = ARENA_VOID_COLOR;
    if (top > 0) context.fillRect(0, 0, width, Math.min(height, top));
    if (bottom < height) context.fillRect(0, Math.max(0, bottom), width, height - Math.max(0, bottom));
    if (left > 0) context.fillRect(0, Math.max(0, top), Math.min(width, left), Math.max(0, Math.min(height, bottom) - Math.max(0, top)));
    if (right < width) context.fillRect(Math.max(0, right), Math.max(0, top), width - Math.max(0, right), Math.max(0, Math.min(height, bottom) - Math.max(0, top)));

    context.fillStyle = waves.simulation.arenaVisuals.terrain.baseColor;
    context.fillRect(left, top, right - left, bottom - top);
    this.drawTerrainTiles(snapshot, cameraOffset);

    context.strokeStyle = ARENA_EDGE_COLOR;
    context.lineWidth = waves.simulation.arenaVisuals.boundaryWidthPx;
    context.beginPath();
    context.moveTo(left, top);
    context.lineTo(right, top);
    context.lineTo(right, bottom);
    context.lineTo(left, bottom);
    context.closePath();
    context.stroke();

    context.strokeStyle = `rgba(119, 63, 154, ${
      waves.simulation.arenaVisuals.voidStripeAlphaPct / 100
    })`;
    context.lineWidth = waves.simulation.arenaVisuals.voidStripeWidthPx;
    const stripeSpacing = waves.simulation.arenaVisuals.voidStripeSpacingPx;
    const voidRegions = [
      { left: 0, top: 0, right: width, bottom: Math.min(height, top) },
      { left: 0, top: Math.max(0, bottom), right: width, bottom: height },
      {
        left: 0,
        top: Math.max(0, top),
        right: Math.min(width, left),
        bottom: Math.min(height, bottom),
      },
      {
        left: Math.max(0, right),
        top: Math.max(0, top),
        right: width,
        bottom: Math.min(height, bottom),
      },
    ];
    for (let offset = -height; offset < width + height; offset += stripeSpacing) {
      for (const region of voidRegions) {
        const startY = Math.max(region.top, region.left - offset);
        const endY = Math.min(region.bottom, region.right - offset);
        if (endY <= startY) continue;
        context.beginPath();
        context.moveTo(offset + startY, startY);
        context.lineTo(offset + endY, endY);
        context.stroke();
      }
    }
    context.restore();

    this.drawAncientRoads(snapshot, cameraOffset);
    this.drawArenaLandmarks(snapshot, cameraOffset);
  }

  private drawAncientRoads(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const context = this.context;
    const road = waves.simulation.arenaVisuals.ancientRoad;
    const center = { x: snapshot.arena.widthPx / 2, y: snapshot.arena.heightPx / 2 };
    for (const nest of waves.simulation.arenaSpawnPoints) {
      const start = this.toScreen(center.x, center.y, snapshot, cameraOffset);
      const end = this.toScreen(nest.x, nest.y, snapshot, cameraOffset);
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const length = Math.hypot(dx, dy);
      const slabCount = Math.ceil(length / road.slabLengthPx);
      const random = new SeededRng(Math.floor(nest.x + nest.y));
      context.save();
      context.translate(start.x, start.y);
      context.rotate(Math.atan2(dy, dx) - Math.PI / 2);
      context.globalAlpha = road.baseAlphaPct / 100;
      context.fillStyle = road.baseColor;
      for (let slabIndex = 0; slabIndex < slabCount; slabIndex += 1) {
        const slabStart = slabIndex * road.slabLengthPx;
        const slabLength = Math.min(road.slabLengthPx, length - slabStart);
        context.fillRect(-road.widthPx / 2, slabStart, road.widthPx, slabLength);
        context.globalAlpha = road.seamAlphaPct / 100;
        context.strokeStyle = road.seamColor;
        context.lineWidth = road.seamWidthPx;
        context.strokeRect(-road.widthPx / 2, slabStart, road.widthPx, slabLength);
        context.beginPath();
        context.moveTo(-road.widthPx / 2, slabStart + slabLength);
        context.lineTo(road.widthPx / 2, slabStart + slabLength);
        context.stroke();
        context.globalAlpha = road.baseAlphaPct / 100;
      }
      context.globalAlpha = road.seamAlphaPct / 100;
      context.strokeStyle = road.crackColor;
      context.lineWidth = road.crackWidthPx;
      for (let crackIndex = 0; crackIndex < road.crackCountPerRoad; crackIndex += 1) {
        const crackX = (random.nextFloat() - 0.5) * road.widthPx;
        const crackY = random.nextFloat() * length;
        context.beginPath();
        context.moveTo(crackX, crackY);
        context.lineTo(
          crackX + (random.nextFloat() - 0.5) * road.crackLengthPx,
          crackY + road.crackLengthPx * road.crackBendRatio,
        );
        context.lineTo(
          crackX + (random.nextFloat() - 0.5) * road.crackLengthPx,
          crackY + road.crackLengthPx * road.crackEndRatio,
        );
        context.stroke();
      }
      context.restore();
    }
  }

  private drawArenaLandmarks(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    for (const landmark of waves.simulation.arenaLandmarks) {
      const point = this.toScreen(landmark.x, landmark.y, snapshot, cameraOffset);
      this.context.save();
      this.context.translate(point.x, point.y);
      this.context.rotate(landmark.rotationRad);
      this.drawSprite(landmark.kind as WorldSpriteId, 0, 0, landmark.sizePx, 0.62);
      this.context.restore();
    }
  }
  private drawTerrainTiles(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    const tileSize = waves.simulation.arenaVisuals.terrain.tileSizePx;
    const arena = snapshot.arena;
    const leftWorld = Math.max(
      0,
      snapshot.player.position.x - this.logicalWidthPx / 2 - cameraOffset.x,
    );
    const topWorld = Math.max(
      0,
      snapshot.player.position.y - this.logicalHeightPx / 2 - cameraOffset.y,
    );
    const rightWorld = Math.min(arena.widthPx, leftWorld + this.logicalWidthPx);
    const bottomWorld = Math.min(arena.heightPx, topWorld + this.logicalHeightPx);
    const firstTileX = Math.floor(leftWorld / tileSize) * tileSize;
    const firstTileY = Math.floor(topWorld / tileSize) * tileSize;
    const texture = this.sprites.get("terrain") as CanvasImageSource;

    for (let worldY = firstTileY; worldY < bottomWorld; worldY += tileSize) {
      for (let worldX = firstTileX; worldX < rightWorld; worldX += tileSize) {
        const sourceX = Math.max(0, -worldX);
        const sourceY = Math.max(0, -worldY);
        const sourceWidth = Math.min(tileSize - sourceX, arena.widthPx - worldX - sourceX);
        const sourceHeight = Math.min(tileSize - sourceY, arena.heightPx - worldY - sourceY);
        if (sourceWidth <= 0 || sourceHeight <= 0) continue;
        const point = this.toScreen(worldX + sourceX, worldY + sourceY, snapshot, cameraOffset);
        context.drawImage(
          texture,
          sourceX,
          sourceY,
          sourceWidth,
          sourceHeight,
          point.x,
          point.y,
          sourceWidth,
          sourceHeight,
        );
      }
    }
  }

  private drawSpawnPoints(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    const terrain = waves.simulation.arenaVisuals.terrain;
    const pulseCycle = Math.sin(
      this.animationSeconds * terrain.spawnNestPulseCyclesPerSecond * FULL_CIRCLE_RADIANS,
    );
    for (const spawnPoint of snapshot.spawnPoints) {
      const point = this.toScreen(
        spawnPoint.position.x,
        spawnPoint.position.y,
        snapshot,
        cameraOffset,
      );
      const alpha = spawnPoint.active
        ? terrain.spawnNestActiveAlphaPct / 100 * (
            terrain.spawnNestMinimumActiveAlphaRatio +
            (1 - terrain.spawnNestMinimumActiveAlphaRatio) * (pulseCycle + 1) / 2
          )
        : terrain.spawnNestIdleAlphaPct / 100;
      context.save();
      context.globalAlpha = alpha;
      context.fillStyle = "#1c1117";
      context.strokeStyle = terrain.spawnNestColor;
      context.lineWidth = waves.simulation.arenaVisuals.spawnRiftRingLineWidthPx;
      context.beginPath();
      context.arc(point.x, point.y, terrain.spawnNestRadiusPx, 0, FULL_CIRCLE_RADIANS);
      context.fill();
      context.stroke();
      context.fillStyle = terrain.spawnNestColor;
      context.beginPath();
      context.arc(point.x, point.y, terrain.spawnNestCoreRadiusPx, 0, FULL_CIRCLE_RADIANS);
      context.fill();
      context.strokeStyle = "#35151b";
      context.lineWidth = waves.simulation.arenaVisuals.spawnRiftRuneLineWidthPx;
      for (let rune = 0; rune < waves.simulation.arenaVisuals.spawnRiftRuneCount; rune += 1) {
        const angle = FULL_CIRCLE_RADIANS * rune /
          waves.simulation.arenaVisuals.spawnRiftRuneCount +
          this.animationSeconds * terrain.spawnNestRuneRotationRadPerSec;
        context.beginPath();
        context.moveTo(
          point.x + Math.cos(angle) * terrain.spawnNestCoreRadiusPx,
          point.y + Math.sin(angle) * terrain.spawnNestCoreRadiusPx,
        );
        context.lineTo(
          point.x + Math.cos(angle) * terrain.spawnNestRadiusPx,
          point.y + Math.sin(angle) * terrain.spawnNestRadiusPx * terrain.spawnNestHeightRatio,
        );
        context.stroke();
      }
      context.restore();
    }
  }

  private drawSpawnRifts(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    for (const rift of snapshot.spawnRifts) {
      const point = this.toScreen(
        rift.position.x,
        rift.position.y,
        snapshot,
        cameraOffset,
      );
      const progress = 1 - clampRatio(rift.secondsRemaining, rift.durationSeconds);
      const visuals = waves.simulation.arenaVisuals;
      const radius = rift.radiusPx * (
        visuals.spawnRiftMinScaleRatio +
        (1 - visuals.spawnRiftMinScaleRatio) * (1 - progress)
      );
      const colors = RIFT_COLORS[rift.type];
      context.save();
      context.globalAlpha = 0.78;
      context.fillStyle = colors.inner;
      context.beginPath();
      context.arc(
        point.x,
        point.y,
        radius * visuals.spawnRiftInnerRadiusRatio,
        0,
        FULL_CIRCLE_RADIANS,
      );
      context.fill();
      context.globalAlpha = 0.9;
      context.strokeStyle = colors.outer;
      context.lineWidth = visuals.spawnRiftRingLineWidthPx;
      context.beginPath();
      context.arc(point.x, point.y, radius, 0, FULL_CIRCLE_RADIANS);
      context.stroke();
      context.translate(point.x, point.y);
      context.rotate(this.animationSeconds * visuals.spawnRiftRuneRotationRadPerSec);
      context.strokeStyle = colors.outer;
      context.lineWidth = visuals.spawnRiftRuneLineWidthPx;
      for (let runeIndex = 0; runeIndex < visuals.spawnRiftRuneCount; runeIndex += 1) {
        context.rotate(FULL_CIRCLE_RADIANS / visuals.spawnRiftRuneCount);
        context.beginPath();
        context.moveTo(0, -radius * visuals.spawnRiftRuneInnerRadiusRatio);
        context.lineTo(
          radius * visuals.spawnRiftRuneWidthRatio,
          -radius * visuals.spawnRiftRuneMiddleRadiusRatio,
        );
        context.lineTo(0, -radius * visuals.spawnRiftRuneOuterRadiusRatio);
        context.lineTo(
          -radius * visuals.spawnRiftRuneWidthRatio,
          -radius * visuals.spawnRiftRuneMiddleRadiusRatio,
        );
        context.closePath();
        context.stroke();
      }
      context.restore();
    }
  }

  private drawArenaPillars(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const context = this.context;
    const visuals = waves.simulation.arenaVisuals;
    const groupedIndices = new Set<number>();
    for (const group of waves.simulation.arenaTerrainGroups) {
      const point = this.toScreen(group.x, group.y, snapshot, cameraOffset);
      for (const index of group.obstacleIndices) groupedIndices.add(index);
      const sprite = group.kind === "ruined_wall" ? "ruined_wall" : "deadwood";
      const size = group.kind === "ruined_wall" ? visuals.wallSpriteSizePx : visuals.deadwoodSpriteSizePx;
      context.save();
      context.translate(point.x, point.y);
      context.rotate(group.rotationRad);
      context.globalAlpha = visuals.matteTerrainAlphaPct / 100;
      context.drawImage(this.sprites.get(sprite) as CanvasImageSource, -size, -size / 2, size * 2, size);
      context.restore();
    }
    for (const [index, obstacle] of snapshot.arena.obstacles.entries()) {
      if (groupedIndices.has(index)) continue;
      const point = this.toScreen(obstacle.x, obstacle.y, snapshot, cameraOffset);
      this.drawSprite("rubble", point.x, point.y, obstacle.radiusPx * visuals.looseRockSizeRatio * 2, visuals.matteTerrainAlphaPct / 100);
    }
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
      point.x < 0 || point.x > this.logicalWidthPx ||
      point.y < 0 || point.y > this.logicalHeightPx
    ) {
      this.drawTaskDirectionArrow(task.directionFromPlayer);
    }
  }

  private drawTaskDirectionArrow(direction: ScreenPoint): void {
    const point = screenEdgePoint(
      direction.x,
      direction.y,
      this.logicalWidthPx,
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
        let selfDestructPulse = 1;
        if (enemy.selfDestruct) {
          const config = waves.simulation.selfDestruct;
          const progress = 1 - clampRatio(enemy.selfDestruct.secondsRemaining, enemy.selfDestruct.durationSeconds);
          selfDestructPulse = config.flashMinimumAlphaPct / 100 +
            config.flashAlphaVariationPct / 100 *
            (Math.sin(this.animationSeconds * config.flashCyclesPerSecond * FULL_CIRCLE_RADIANS) + 1) / 2;
          this.context.save();
          this.context.globalAlpha = config.warningFillAlphaPct / 100 * selfDestructPulse;
          this.context.fillStyle = config.warningColor;
          this.context.beginPath();
          this.context.arc(point.x, point.y, enemy.selfDestruct.blastRadiusPx, 0, FULL_CIRCLE_RADIANS);
          this.context.fill();
          this.context.globalAlpha = selfDestructPulse;
          this.context.strokeStyle = config.warningColor;
          this.context.lineWidth = config.warningRingWidthPx;
          this.context.beginPath();
          this.context.arc(point.x, point.y, enemy.selfDestruct.blastRadiusPx * (1 - progress * config.warningRingCollapseRatio), 0, FULL_CIRCLE_RADIANS);
          this.context.stroke();
          this.context.fillStyle = "#fff2de";
          this.context.font = `700 ${config.countdownFontPx}px system-ui, sans-serif`;
          this.context.textAlign = "center";
          this.context.textBaseline = "middle";
          this.context.fillText(enemy.selfDestruct.secondsRemaining.toFixed(1), point.x, point.y - radius);
          this.context.restore();
        }
        this.drawSprite(spriteId, point.x, point.y, radius * 2, selfDestructPulse);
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
        if (enemy.kind === "boss" || enemy.kind === "elite") {
          context.save();
          context.globalAlpha = enemy.kind === "boss" ? 0.8 : 0.6;
          context.strokeStyle = enemy.kind === "boss" ? "#ff466d" : "#f4d9ff";
          context.lineWidth = enemy.kind === "boss" ? 2 : 1;
          context.beginPath();
          context.arc(point.x, point.y, radius * 0.82, 0, FULL_CIRCLE_RADIANS);
          context.stroke();
          context.restore();
        }
      }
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
      this.drawSprite("experience", point.x, point.y, orb.visualRadiusPx * 2, orb.visualAlphaPct / 100);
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
      if (attack.kind === "self_destruct") {
        const point = this.toScreen(attack.position.x, attack.position.y, snapshot, cameraOffset);
        const config = waves.simulation.selfDestruct;
        const duration = attack.lifetimeSeconds ?? config.explosionVisualDurationSec;
        const remainingRatio = clampRatio(attack.secondsRemaining, duration);
        const radius = attack.sizePx * (1 - remainingRatio * config.warningRingCollapseRatio);
        this.context.save();
        this.context.globalAlpha = config.warningFillAlphaPct / 100 * remainingRatio;
        this.context.fillStyle = config.explosionColor;
        this.context.beginPath();
        this.context.arc(point.x, point.y, radius, 0, FULL_CIRCLE_RADIANS);
        this.context.fill();
        this.context.globalAlpha = remainingRatio;
        this.context.strokeStyle = config.warningColor;
        this.context.lineWidth = config.explosionRingWidthPx;
        this.context.beginPath();
        this.context.arc(point.x, point.y, radius, 0, FULL_CIRCLE_RADIANS);
        this.context.stroke();
        this.context.restore();
        continue;
      }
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
      case "fireball": {
        const visual = weaponsConfig.weapons.find(({ id }) => id === "w_fireball")?.fireballVisual;
        if (!visual) return;
        const remainingRatio = clampRatio(
          attack.secondsRemaining,
          attack.lifetimeSeconds ?? waves.simulation.attackVisualLifetimeSec,
        );
        if (attack.phase === "pending") {
          const projectileRadius = attack.projectileRadiusPx ?? size;
          const directionLength = Math.hypot(current.x - origin.x, current.y - origin.y);
          const trailLength = Math.min(
            directionLength,
            projectileRadius * visual.trailLengthProjectileRadiusRatio,
          );
          const trailStart = directionLength > 0
            ? {
                x: current.x - (current.x - origin.x) / directionLength * trailLength,
                y: current.y - (current.y - origin.y) / directionLength * trailLength,
              }
            : current;
          context.save();
          context.globalAlpha = visual.trailOuterAlpha;
          context.strokeStyle = visual.trailOuterColor;
          context.lineWidth = projectileRadius * visual.trailOuterWidthProjectileRadiusRatio;
          context.beginPath();
          context.moveTo(trailStart.x, trailStart.y);
          context.lineTo(current.x, current.y);
          context.stroke();
          context.globalAlpha = visual.trailInnerAlpha;
          context.strokeStyle = visual.trailInnerColor;
          context.lineWidth = projectileRadius * visual.trailInnerWidthProjectileRadiusRatio;
          context.beginPath();
          context.moveTo(trailStart.x, trailStart.y);
          context.lineTo(current.x, current.y);
          context.stroke();
          context.restore();
          this.drawSprite(
            "weapon-fireball",
            current.x,
            current.y,
            projectileRadius * visual.projectileSpriteScale,
          );
          return;
        }
        const progress = 1 - remainingRatio;
        const blastRadius = size * Math.max(
          progress,
          remainingRatio * visual.explosionMinimumRadiusRatio,
        );
        context.save();
        context.globalAlpha = remainingRatio * visual.explosionFillAlpha;
        context.fillStyle = visual.explosionFillColor;
        context.beginPath();
        context.arc(current.x, current.y, blastRadius, 0, FULL_CIRCLE_RADIANS);
        context.fill();
        context.globalAlpha = remainingRatio;
        context.strokeStyle = visual.explosionOuterColor;
        context.lineWidth = visual.explosionOuterRingWidthPx * remainingRatio;
        context.beginPath();
        context.arc(current.x, current.y, blastRadius, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.strokeStyle = visual.explosionInnerColor;
        context.lineWidth = visual.explosionInnerRingWidthPx * remainingRatio;
        context.beginPath();
        context.arc(current.x, current.y, blastRadius * visual.explosionInnerRadiusRatio, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.restore();
        return;
      }
      case "pulse": {
        const progress = clampRatio(attack.secondsRemaining, attack.lifetimeSeconds ?? waves.simulation.pulseVisualAfterglowSec);
        const expandedSize = size * (1 - 0.9 * progress);
        context.save();
        context.globalAlpha = 0.54 * progress;
        context.strokeStyle = "#f0c4ff";
        context.lineWidth = Math.max(3, size * 0.055);
        context.beginPath();
        context.arc(origin.x, origin.y, expandedSize, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.globalAlpha = 0.72 * progress;
        context.strokeStyle = "#a953ff";
        context.lineWidth = Math.max(2, size * 0.022);
        context.beginPath();
        context.arc(origin.x, origin.y, expandedSize * 0.86, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.restore();
        return;
      }
      case "meteor": {
        const pending = attack.phase === "pending";
        context.save();
        const warning = attack.phase === "pending";
        context.globalAlpha = warning ? 0.72 : 0.68;
        context.strokeStyle = warning ? "#ffd27b" : "#fff1c4";
        context.lineWidth = warning ? 3 : 2;
        if (pending) {
          context.setLineDash([7, 5]);
        }
        context.beginPath();
        context.arc(target.x, target.y, size, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.setLineDash([]);
        if (!pending) {
          context.globalAlpha = 0.7;
          context.strokeStyle = "#ffe1a1";
          context.lineWidth = Math.max(3, size * 0.18);
          context.beginPath();
          context.moveTo(target.x, 0);
          context.lineTo(target.x, target.y);
          context.stroke();
        }
        context.restore();
        this.drawSprite("weapon-meteor", target.x, target.y, size * 1.8, pending ? 0.32 : 0.56);
        return;
      }
      case "sword": {
        const angle = Math.atan2(target.y - origin.y, target.x - origin.x);
        const definition = weaponsConfig.weapons.find(({ id }) => id === "w_sword");
        const visual = definition?.swordVisual;
        if (definition?.slashArcDeg === undefined || !visual) return;
        const halfArc = definition.slashArcDeg * Math.PI / 360;
        context.save();
        const lifetime = attack.lifetimeSeconds ?? waves.simulation.swordVisualLifetimeSec;
        const elapsedRatio = 1 - clampRatio(attack.secondsRemaining, lifetime);
        const sweepProgress = clamp(elapsedRatio / visual.sweepDurationRatio, 0, 1);
        const fadeRatio = visual.sweepDurationRatio < 1
          ? clamp((1 - elapsedRatio) / (1 - visual.sweepDurationRatio), 0, 1)
          : 1;
        const sweepAngle = angle - halfArc + definition.slashArcDeg *
          Math.PI / 180 * sweepProgress;
        const trailingStartAngle = angle - halfArc;
        const trailingEndAngle = angle - halfArc + definition.slashArcDeg *
          Math.PI / 180 * sweepProgress;

        context.globalAlpha = visual.fillAlphaPct / 100 * fadeRatio;
        context.fillStyle = visual.fillColor;
        context.beginPath();
        context.moveTo(origin.x, origin.y);
        context.arc(
          origin.x,
          origin.y,
          size,
          trailingStartAngle,
          trailingEndAngle,
        );
        context.closePath();
        context.fill();

        context.globalAlpha = visual.innerFillAlphaPct / 100 * fadeRatio;
        context.fillStyle = visual.innerFillColor;
        context.beginPath();
        context.moveTo(origin.x, origin.y);
        context.arc(
          origin.x,
          origin.y,
          size * visual.innerRadiusRatio,
          trailingStartAngle,
          trailingEndAngle,
        );
        context.closePath();
        context.fill();

        context.globalAlpha = visual.trailAlphaPct / 100 * fadeRatio;
        context.strokeStyle = visual.trailColor;
        context.lineWidth = size * visual.trailMaximumWidthRatio;
        context.beginPath();
        context.arc(origin.x, origin.y, size, trailingStartAngle, trailingEndAngle);
        context.stroke();

        context.globalAlpha = visual.outerBladeAlphaPct / 100 * fadeRatio;
        context.strokeStyle = visual.outerBladeColor;
        context.lineWidth = size * visual.outerBladeWidthRatio;
        context.beginPath();
        context.arc(origin.x, origin.y, size, trailingStartAngle, trailingEndAngle);
        context.stroke();

        context.globalAlpha = visual.innerBladeAlphaPct / 100 * fadeRatio;
        context.strokeStyle = visual.innerBladeColor;
        context.lineWidth = size * visual.innerBladeWidthRatio;
        context.beginPath();
        context.arc(
          origin.x,
          origin.y,
          size * visual.innerBladeRadiusRatio,
          trailingStartAngle,
          trailingEndAngle,
        );
        context.stroke();

        context.translate(origin.x, origin.y);
        context.rotate(sweepAngle);
        const handleLength = size * visual.handleLengthRatio;
        const bladeStart = handleLength;
        const bladeMiddle = bladeStart + (size - bladeStart) * visual.bladeStartRatio;
        const bladeWidth = size * visual.bladeWidthRatio;
        const tipWidth = size * visual.bladeTipWidthRatio;
        context.globalAlpha = fadeRatio;

        context.fillStyle = visual.bladeColor;
        context.beginPath();
        context.moveTo(bladeStart, -bladeWidth / 2);
        context.lineTo(bladeMiddle, -bladeWidth / 2);
        context.lineTo(size, 0);
        context.lineTo(bladeMiddle, bladeWidth / 2);
        context.lineTo(bladeStart, bladeWidth / 2);
        context.closePath();
        context.fill();

        context.strokeStyle = visual.bladeEdgeColor;
        context.lineWidth = size * visual.bladeTipWidthRatio;
        context.beginPath();
        context.moveTo(bladeStart, -bladeWidth / 2);
        context.lineTo(bladeMiddle, -bladeWidth / 2);
        context.lineTo(size, 0);
        context.lineTo(bladeMiddle, bladeWidth / 2);
        context.lineTo(bladeStart, bladeWidth / 2);
        context.stroke();

        context.strokeStyle = visual.bladeSpineColor;
        context.lineWidth = size * visual.bladeSpineWidthRatio;
        context.beginPath();
        context.moveTo(bladeStart, 0);
        context.lineTo(size, 0);
        context.stroke();

        context.fillStyle = visual.handleColor;
        context.fillRect(
          size * visual.pommelRadiusRatio,
          -size * visual.handleWidthRatio / 2,
          handleLength,
          size * visual.handleWidthRatio,
        );
        context.fillStyle = visual.guardColor;
        context.fillRect(
          handleLength - size * visual.guardThicknessRatio / 2,
          -size * visual.guardWidthRatio / 2,
          size * visual.guardThicknessRatio,
          size * visual.guardWidthRatio,
        );
        context.fillStyle = visual.pommelColor;
        context.beginPath();
        context.arc(0, 0, size * visual.pommelRadiusRatio, 0, Math.PI * 2);
        context.fill();
        context.restore();
        return;
      }
      case "beam": {
        const distance = Math.hypot(target.x - origin.x, target.y - origin.y);
        const directionX = distance > 0 ? (target.x - origin.x) / distance : snapshot.player.heading.x;
        const directionY = distance > 0 ? (target.y - origin.y) / distance : snapshot.player.heading.y;
        const beamLength = Math.hypot(this.logicalWidthPx, this.logicalHeightPx);
        const end = {
          x: origin.x + directionX * beamLength,
          y: origin.y + directionY * beamLength,
        };
        const beamAlpha = attack.phase === "pending"
          ? 0.92
          : 0.55 + 0.35 * clampRatio(attack.secondsRemaining, attack.lifetimeSeconds ?? weaponsConfig.weapons.find(({ id }) => id === "w_beam")?.beamDurationSec ?? waves.simulation.attackVisualLifetimeSec);
        this.drawSprite("weapon-beam", origin.x, origin.y, size * 1.7, 0.08);
        context.save();
        context.globalAlpha = beamAlpha * 0.62;
        context.strokeStyle = "#34aaff";
        context.lineWidth = size * 2.6;
        context.beginPath();
        context.moveTo(origin.x, origin.y);
        context.lineTo(end.x, end.y);
        context.stroke();
        context.globalAlpha = beamAlpha;
        context.strokeStyle = "#f9feff";
        context.lineWidth = Math.max(3, size * 0.4);
        context.beginPath();
        context.moveTo(origin.x, origin.y);
        context.lineTo(end.x, end.y);
        context.stroke();
        context.restore();
        return;
      }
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
      this.logicalWidthPx,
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
      : snapshot.source === "self_destruct"
        ? waves.simulation.selfDestruct.explosionColor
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
    case "bomber":
      return "enemy-bomber";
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
