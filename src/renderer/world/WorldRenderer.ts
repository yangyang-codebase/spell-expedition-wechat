import { clampDevicePixelRatio } from "../../platform/geometry";
import type {
  BattleAttackSnapshot,
  BattleBossHazardSnapshot,
  BattleDamageTextSnapshot,
  BattleEnemySnapshot,
  BattleSnapshot,
} from "../../core/battle";
import { ObjectPool, SeededRng } from "../../core/engine";
import { waves, weapons as weaponsConfig } from "../../config";
import { drawRuneRing } from "../theme/RuinDraw";
import { RUIN, bodyFont, titleFont, withAlpha } from "../theme/RuinTheme";
import { ParticleField, type ParticleView } from "./ParticleField";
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
const BOSS_PHASE_SHAKE_RATIO = 1.6;
const DAMAGE_TEXT_RISE_PX_PER_SECOND = 24;
const FULL_CIRCLE_RADIANS = Math.PI * 2;
const TASK_DIRECTION_ARROW_PADDING_PX = 24;
const CULL_MARGIN_PX = 96;
const ENEMY_DRAW_ORDER = ["normal", "elite", "boss"] as const;
const ENEMY_SPRITE_SCALE = { normal: 3.3, elite: 3.3, boss: 3.4 } as const;
const PLAYER_SPRITE_SIZE_PX = 44;
const PLAYER_LIGHT_SIZE_PX = 340;
const LOW_HEALTH_RATIO = 0.3;
const ARENA_EDGE_COLOR = withAlpha(RUIN.ironEdge, 0.9);
const ARENA_VOID_COLOR = "rgba(6, 4, 3, 0.97)";
const RIFT_COLORS = {
  normal: { ring: RUIN.bloodBright, core: "#2A0606" },
  elite: { ring: RUIN.curseBright, core: "#1A1028" },
  boss: { ring: RUIN.emberHot, core: "#3A0A06" },
} as const;
const ENEMY_DEATH_SPARK: Readonly<Record<string, WorldSpriteId>> = {
  stalker: "spark-rot",
  raider: "spark-blood",
  ranger: "spark-curse",
  charger: "spark-ash",
  bomber: "spark-ember",
  elite: "spark-curse",
  final_boss: "spark-ember",
};
const WEAPON_HIT_SPARK: Readonly<Record<string, WorldSpriteId>> = {
  w_missile: "spark-curse",
  w_fireball: "spark-ember",
  w_pulse: "spark-ember",
  w_meteor: "spark-ember",
  w_sword: "spark-bone",
  w_beam: "spark-curse",
};
const SWORD_DEFINITION = weaponsConfig.weapons.find(({ id }) => id === "w_sword");
const FIREBALL_VISUAL = weaponsConfig.weapons.find(({ id }) => id === "w_fireball")?.fireballVisual;
const BEAM_DURATION_SEC = weaponsConfig.weapons.find(({ id }) => id === "w_beam")?.beamDurationSec ??
  waves.simulation.attackVisualLifetimeSec;

export interface WorldRendererOptions {
  /** Viewport dimensions before applying device pixel ratio. */
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly devicePixelRatio: number;
  /** Minimum arrow-center height in 375px-base logical coordinates. */
  readonly topInsetPx?: number;
  readonly createOffscreenCanvas: CreateOffscreenCanvas;
}

export interface WorldPresentation {
  readonly screenShake: boolean;
  readonly damageNumbers: boolean;
  readonly particleBudget: number;
  readonly ambientParticles: boolean;
}

const DEFAULT_PRESENTATION: WorldPresentation = Object.freeze({
  screenShake: true,
  damageNumbers: true,
  particleBudget: 220,
  ambientParticles: true,
});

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

interface EnemyMemory {
  x: number;
  y: number;
  typeId: string;
  kind: BattleEnemySnapshot["kind"];
  radius: number;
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

/**
 * Draws the battle world in the "暗黑遗迹符文" style (docs/v1.1/4-视觉规范.md). Everything is
 * blitted from the sprite cache or drawn with simple paths; the main loop never writes shadowBlur.
 */
export class WorldRenderer {
  readonly sprites: SpriteCache;
  private dpr = 1;
  private logicalWidthPx = waves.simulation.viewportWidthPx;
  private logicalHeightPx = LOGICAL_HEIGHT_PX;
  private pixelScale = 1;
  private topInsetPx = TASK_DIRECTION_ARROW_PADDING_PX;

  private readonly activeHitFlashes = new Map<string, HitFlashState>();
  private readonly previousEnemyHealth = new Map<string, number>();
  private readonly enemyMemory = new Map<string, EnemyMemory>();
  private readonly previousLargeEnemyIds = new Set<string>();
  private readonly impactedAttackIds = new Set<string>();
  private readonly previousBossHazardPhases = new Map<string, BattleBossHazardSnapshot["phase"]>();
  private readonly damageTextPool = new ObjectPool<PooledDamageText>(
    createDamageText,
  );
  private readonly activeDamageTexts = new Map<string, PooledDamageText>();
  private readonly particles = new ParticleField();
  private readonly random = new SeededRng(0x7a11);
  private readonly weaponLevels = new Map<string, number>();
  private cameraShakeStrength = 0;
  private animationSeconds = 0;
  private walkPhase = 0;
  private previousPlayer: BattleSnapshot["player"] | undefined;
  private previousBossPhase = 0;
  private presentation: WorldPresentation = DEFAULT_PRESENTATION;
  private view: ParticleView = { left: 0, top: 0, right: 0, bottom: 0 };

  constructor(
    private readonly context: CanvasRenderingContext2D,
    options: WorldRendererOptions,
  ) {
    this.resize(options.viewportWidthPx, options.viewportHeightPx, options.devicePixelRatio, options.topInsetPx);
    this.sprites = new SpriteCache(options.createOffscreenCanvas);
    this.particles.configure(this.presentation.particleBudget, this.presentation.ambientParticles);
  }

  setPresentation(presentation: WorldPresentation): void {
    this.presentation = { ...presentation };
    this.particles.configure(presentation.particleBudget, presentation.ambientParticles);
    if (!presentation.screenShake) this.cameraShakeStrength = 0;
  }

  get currentPresentation(): WorldPresentation {
    return this.presentation;
  }

  get particleCount(): number {
    return this.particles.count;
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
    this.enemyMemory.clear();
    this.previousLargeEnemyIds.clear();
    this.impactedAttackIds.clear();
    this.previousBossHazardPhases.clear();
    this.activeDamageTexts.clear();
    this.damageTextPool.reset();
    this.particles.reset();
    this.cameraShakeStrength = 0;
    this.animationSeconds = 0;
    this.walkPhase = 0;
    this.previousPlayer = undefined;
    this.previousPlayerPosition = undefined;
    this.playerHurtSeconds = 0;
    this.previousBossPhase = 0;
  }

  render(snapshot: BattleSnapshot, frameDeltaSeconds: number): void {
    const deltaSeconds = Number.isFinite(frameDeltaSeconds)
      ? Math.max(0, frameDeltaSeconds)
      : 0;
    this.animationSeconds += deltaSeconds;
    const player = snapshot.player.position;
    this.view = {
      left: player.x - this.logicalWidthPx / 2 - CULL_MARGIN_PX,
      right: player.x + this.logicalWidthPx / 2 + CULL_MARGIN_PX,
      top: player.y - this.logicalHeightPx / 2 - CULL_MARGIN_PX,
      bottom: player.y + this.logicalHeightPx / 2 + CULL_MARGIN_PX,
    };
    this.weaponLevels.clear();
    for (const weapon of snapshot.weapons) this.weaponLevels.set(weapon.weaponId, weapon.level);
    this.updateEnemyFeedback(snapshot, deltaSeconds);
    this.updateAttackFeedback(snapshot);
    this.updateBossHazardFeedback(snapshot);
    const cameraOffset = this.updateCameraShake(deltaSeconds);
    this.updateDamageTextPool(snapshot);
    this.particles.update(deltaSeconds, this.view);

    const context = this.context;
    context.save();
    context.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = RUIN.abyss;
    context.fillRect(
      0,
      0,
      this.logicalWidthPx,
      this.logicalHeightPx,
    );
    this.drawArenaGround(snapshot, cameraOffset);
    this.drawPlayerLight(snapshot, cameraOffset);
    this.drawSpawnPoints(snapshot, cameraOffset);
    this.drawTask(snapshot, cameraOffset);
    this.drawSpawnRifts(snapshot, cameraOffset);
    this.drawBossWarnings(snapshot, cameraOffset);
    this.drawBossHazards(snapshot, cameraOffset);
    this.drawBossCharges(snapshot, cameraOffset);
    this.drawPickups(snapshot, cameraOffset);
    this.drawAttacks(snapshot.attacks, snapshot, cameraOffset, "ground");
    this.drawArenaPillars(snapshot, cameraOffset);
    this.drawEnemies(snapshot, cameraOffset);
    this.drawPlants(snapshot, cameraOffset);
    this.drawPlayer(snapshot, cameraOffset);
    this.drawAttacks(snapshot.attacks, snapshot, cameraOffset, "air");
    const offset = this.screenOffset(snapshot, cameraOffset);
    this.particles.draw(context, (id) => this.sprites.get(id) as CanvasImageSource, offset.x, offset.y, this.view);
    this.drawLighting(snapshot);
    this.drawBossTransition(snapshot, cameraOffset);
    if (this.presentation.damageNumbers) this.drawDamageTexts(snapshot, cameraOffset);
    this.drawTaskArrow(snapshot, cameraOffset);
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

  // ——— Ground layer ———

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

    // Crumbled arena edge: a dark lip and an iron-colored rim.
    context.strokeStyle = "rgba(8, 6, 5, 0.9)";
    context.lineWidth = waves.simulation.arenaVisuals.boundaryWidthPx + 6;
    context.strokeRect(left, top, right - left, bottom - top);
    context.strokeStyle = ARENA_EDGE_COLOR;
    context.lineWidth = waves.simulation.arenaVisuals.boundaryWidthPx;
    context.beginPath();
    context.moveTo(left, top);
    context.lineTo(right, top);
    context.lineTo(right, bottom);
    context.lineTo(left, bottom);
    context.closePath();
    context.stroke();

    context.strokeStyle = `rgba(142, 27, 27, ${waves.simulation.arenaVisuals.voidStripeAlphaPct / 100})`;
    context.lineWidth = waves.simulation.arenaVisuals.voidStripeWidthPx;
    const stripeSpacing = waves.simulation.arenaVisuals.voidStripeSpacingPx;
    const voidRegions = [
      { left: 0, top: 0, right: width, bottom: Math.min(height, top) },
      { left: 0, top: Math.max(0, bottom), right: width, bottom: height },
      { left: 0, top: Math.max(0, top), right: Math.min(width, left), bottom: Math.min(height, bottom) },
      { left: Math.max(0, right), top: Math.max(0, top), right: width, bottom: Math.min(height, bottom) },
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
    this.drawAltar(snapshot, cameraOffset);
    this.drawArenaLandmarks(snapshot, cameraOffset);
  }

  private drawAncientRoads(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const context = this.context;
    const road = waves.simulation.arenaVisuals.ancientRoad;
    const center = { x: snapshot.arena.widthPx / 2, y: snapshot.arena.heightPx / 2 };
    for (const nest of waves.simulation.arenaSpawnPoints) {
      if (!this.segmentVisible(center.x, center.y, nest.x, nest.y, road.widthPx)) continue;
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
      for (let slabIndex = 0; slabIndex < slabCount; slabIndex += 1) {
        const slabStart = slabIndex * road.slabLengthPx;
        const slabLength = Math.min(road.slabLengthPx, length - slabStart);
        const jitter = (random.nextFloat() - 0.5) * 10;
        context.globalAlpha = road.baseAlphaPct / 100;
        context.fillStyle = road.baseColor;
        context.fillRect(-road.widthPx / 2 + jitter, slabStart, road.widthPx, slabLength - road.seamWidthPx);
        context.globalAlpha = road.seamAlphaPct / 100;
        context.strokeStyle = road.seamColor;
        context.lineWidth = road.seamWidthPx;
        context.beginPath();
        context.moveTo(-road.widthPx / 2 + jitter, slabStart + slabLength);
        context.lineTo(road.widthPx / 2 + jitter, slabStart + slabLength);
        context.moveTo(jitter, slabStart);
        context.lineTo(jitter, slabStart + slabLength);
        context.stroke();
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

  private drawAltar(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const radius = waves.simulation.arenaVisuals.centerSigilRadiusPx;
    const centerX = snapshot.arena.widthPx / 2;
    const centerY = snapshot.arena.heightPx / 2;
    if (!this.circleVisible(centerX, centerY, radius)) return;
    const point = this.toScreen(centerX, centerY, snapshot, cameraOffset);
    const context = this.context;
    context.save();
    context.translate(point.x, point.y);
    context.rotate(this.animationSeconds * 0.05);
    context.globalAlpha = 0.34;
    context.drawImage(this.sprites.get("altar-ring") as CanvasImageSource, -radius, -radius, radius * 2, radius * 2);
    context.restore();
  }

  private drawArenaLandmarks(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    for (const landmark of waves.simulation.arenaLandmarks) {
      if (!this.circleVisible(landmark.x, landmark.y, landmark.sizePx)) continue;
      const point = this.toScreen(landmark.x, landmark.y, snapshot, cameraOffset);
      this.context.save();
      this.context.translate(point.x, point.y);
      this.context.rotate(landmark.rotationRad);
      this.drawSprite(landmark.kind as WorldSpriteId, 0, 0, landmark.sizePx, 0.8);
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

  private drawPlayerLight(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const point = this.toScreen(snapshot.player.position.x, snapshot.player.position.y, snapshot, cameraOffset);
    const flicker = 1 + Math.sin(this.animationSeconds * 7.3) * 0.02 + Math.sin(this.animationSeconds * 13.1) * 0.015;
    const size = PLAYER_LIGHT_SIZE_PX * flicker;
    this.drawSprite("light-warm", point.x, point.y, size, 1);
  }

  private drawSpawnPoints(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    const terrain = waves.simulation.arenaVisuals.terrain;
    const pulse = (Math.sin(
      this.animationSeconds * terrain.spawnNestPulseCyclesPerSecond * FULL_CIRCLE_RADIANS,
    ) + 1) / 2;
    for (const spawnPoint of snapshot.spawnPoints) {
      if (!this.circleVisible(spawnPoint.position.x, spawnPoint.position.y, terrain.spawnNestRadiusPx * 2)) continue;
      const point = this.toScreen(spawnPoint.position.x, spawnPoint.position.y, snapshot, cameraOffset);
      const size = terrain.spawnNestRadiusPx * 2.6;
      const alpha = spawnPoint.active
        ? terrain.spawnNestActiveAlphaPct / 100 * (terrain.spawnNestMinimumActiveAlphaRatio +
          (1 - terrain.spawnNestMinimumActiveAlphaRatio) * pulse)
        : terrain.spawnNestIdleAlphaPct / 100 + 0.25;
      this.drawSprite("nest-gate", point.x, point.y, size, Math.min(1, alpha + 0.2));
      if (spawnPoint.active) {
        context.save();
        context.globalCompositeOperation = "lighter";
        this.drawSprite("spark-blood", point.x, point.y, size * 1.1, 0.35 + pulse * 0.3);
        context.restore();
      }
    }
  }

  private drawSpawnRifts(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    for (const rift of snapshot.spawnRifts) {
      if (!this.circleVisible(rift.position.x, rift.position.y, rift.radiusPx)) continue;
      const point = this.toScreen(rift.position.x, rift.position.y, snapshot, cameraOffset);
      const progress = 1 - clampRatio(rift.secondsRemaining, rift.durationSeconds);
      const visuals = waves.simulation.arenaVisuals;
      const radius = rift.radiusPx * (
        visuals.spawnRiftMinScaleRatio +
        (1 - visuals.spawnRiftMinScaleRatio) * (1 - progress)
      );
      const colors = RIFT_COLORS[rift.type];
      context.save();
      context.globalAlpha = 0.6 + progress * 0.3;
      context.fillStyle = colors.core;
      context.beginPath();
      context.arc(point.x, point.y, radius * visuals.spawnRiftInnerRadiusRatio, 0, FULL_CIRCLE_RADIANS);
      context.fill();
      context.restore();
      drawRuneRing(context, point.x, point.y, radius, {
        color: colors.ring,
        alpha: 0.55 + progress * 0.4,
        lineWidth: visuals.spawnRiftRingLineWidthPx * 0.7,
        ticks: 12,
        glyphs: visuals.spawnRiftRuneCount,
        rotation: this.animationSeconds * visuals.spawnRiftRuneRotationRadPerSec,
        innerRatio: 0.76,
      });
      this.drawSprite(rift.type === "normal" ? "spark-blood" : rift.type === "elite" ? "spark-curse" : "spark-ember",
        point.x, point.y, radius * (0.6 + progress), 0.5 * progress);
    }
  }

  private drawArenaPillars(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const context = this.context;
    const visuals = waves.simulation.arenaVisuals;
    const groupedIndices = new Set<number>();
    for (const group of waves.simulation.arenaTerrainGroups) {
      for (const index of group.obstacleIndices) groupedIndices.add(index);
      const size = group.kind === "ruined_wall" ? visuals.wallSpriteSizePx : visuals.deadwoodSpriteSizePx;
      if (!this.circleVisible(group.x, group.y, size)) continue;
      const point = this.toScreen(group.x, group.y, snapshot, cameraOffset);
      const sprite = group.kind === "ruined_wall" ? "ruined_wall" : "deadwood";
      context.save();
      context.translate(point.x, point.y);
      context.rotate(group.rotationRad);
      context.globalAlpha = 0.5;
      context.drawImage(this.sprites.get("shadow") as CanvasImageSource, -size, -size * 0.2, size * 2, size * 0.75);
      context.globalAlpha = visuals.matteTerrainAlphaPct / 100;
      context.drawImage(this.sprites.get(sprite) as CanvasImageSource, -size, -size / 2, size * 2, size);
      context.restore();
    }
    for (const [index, obstacle] of snapshot.arena.obstacles.entries()) {
      if (groupedIndices.has(index)) continue;
      if (!this.circleVisible(obstacle.x, obstacle.y, obstacle.radiusPx * 2)) continue;
      const point = this.toScreen(obstacle.x, obstacle.y, snapshot, cameraOffset);
      this.drawSprite("rubble", point.x, point.y, obstacle.radiusPx * visuals.looseRockSizeRatio * 2, visuals.matteTerrainAlphaPct / 100);
    }
  }

  // ——— Level activities ———

  private drawTask(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const task = snapshot.task;
    if (!task || !this.circleVisible(task.position.x, task.position.y, task.radiusPx + 12)) return;
    const point = this.toScreen(task.position.x, task.position.y, snapshot, cameraOffset);
    const context = this.context;
    const progress = taskProgress(task);
    const rotation = this.animationSeconds * 0.4;
    if (task.currentHealth !== undefined && task.maxHealth !== undefined) {
      // Shatter the crystal.
      drawRuneRing(context, point.x, point.y, task.radiusPx, {
        color: RUIN.curseBright, alpha: 0.5, ticks: 12, glyphs: 4, rotation, innerRatio: 0.86,
      });
      this.drawSprite("shadow", point.x, point.y + task.radiusPx * 0.35, task.radiusPx * 1.2, 0.6);
      const bob = Math.sin(this.animationSeconds * 2.2) * 2;
      this.drawSprite("crystal", point.x, point.y - 6 + bob, task.radiusPx * 1.25, 1);
      this.drawHealthBar(point.x, point.y - task.radiusPx - 12, task.currentHealth, task.maxHealth,
        task.radiusPx * 1.5, RUIN.curseBright);
      return;
    }
    if (task.currentKills !== undefined && task.requiredKills !== undefined) {
      // Sacrifice ritual: a blood circle with skull marks that light up with each kill.
      context.save();
      context.globalAlpha = 0.14;
      context.fillStyle = RUIN.blood;
      context.beginPath();
      context.arc(point.x, point.y, task.radiusPx, 0, FULL_CIRCLE_RADIANS);
      context.fill();
      context.restore();
      drawRuneRing(context, point.x, point.y, task.radiusPx, {
        color: RUIN.bloodBright, alpha: 0.75, lineWidth: 2, ticks: 24, glyphs: 0, rotation: -rotation, innerRatio: 0.9,
      });
      const marks = 8;
      const lit = Math.floor(progress * marks + 1e-9);
      for (let index = 0; index < marks; index += 1) {
        const angle = -Math.PI / 2 + index * FULL_CIRCLE_RADIANS / marks;
        const x = point.x + Math.cos(angle) * task.radiusPx * 0.95;
        const y = point.y + Math.sin(angle) * task.radiusPx * 0.95;
        context.save();
        context.globalAlpha = index < lit ? 1 : 0.45;
        context.fillStyle = index < lit ? RUIN.emberHot : RUIN.boneMuted;
        context.beginPath();
        context.arc(x, y - 1, 4.5, 0, FULL_CIRCLE_RADIANS);
        context.fill();
        context.fillStyle = "#120807";
        context.fillRect(x - 2.6, y - 2, 1.8, 1.8);
        context.fillRect(x + 0.8, y - 2, 1.8, 1.8);
        context.restore();
      }
      return;
    }
    // Hold the shadow circle: gold rune circle with an ember progress arc.
    context.save();
    context.globalAlpha = 0.1;
    context.fillStyle = RUIN.gold;
    context.beginPath();
    context.arc(point.x, point.y, task.radiusPx, 0, FULL_CIRCLE_RADIANS);
    context.fill();
    context.restore();
    drawRuneRing(context, point.x, point.y, task.radiusPx, {
      color: RUIN.gold, alpha: 0.8, lineWidth: 1.8, ticks: 32, glyphs: 6, rotation, innerRatio: 0.88,
    });
    context.save();
    context.strokeStyle = RUIN.ember;
    context.globalAlpha = 0.95;
    context.lineWidth = 4;
    context.lineCap = "round";
    context.beginPath();
    context.arc(point.x, point.y, task.radiusPx + 6, -Math.PI / 2, -Math.PI / 2 + FULL_CIRCLE_RADIANS * progress);
    context.stroke();
    context.restore();
  }

  private drawTaskArrow(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const task = snapshot.task;
    if (!task) return;
    const point = this.toScreen(task.position.x, task.position.y, snapshot, cameraOffset);
    if (point.x >= 0 && point.x <= this.logicalWidthPx && point.y >= 0 && point.y <= this.logicalHeightPx) return;
    const edge = screenEdgePoint(
      task.directionFromPlayer.x,
      task.directionFromPlayer.y,
      this.logicalWidthPx,
      this.logicalHeightPx,
      this.topInsetPx,
    );
    if (!edge) return;
    const context = this.context;
    const pulse = 1 + Math.sin(this.animationSeconds * 5) * 0.08;
    context.save();
    context.translate(edge.x, edge.y);
    context.rotate(Math.atan2(task.directionFromPlayer.y, task.directionFromPlayer.x) + Math.PI / 2);
    context.scale(pulse, pulse);
    context.globalAlpha = 0.95;
    context.fillStyle = RUIN.ember;
    context.strokeStyle = "#1A0F08";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(0, -10);
    context.lineTo(8, 7);
    context.lineTo(0, 3);
    context.lineTo(-8, 7);
    context.closePath();
    context.stroke();
    context.fill();
    context.restore();
  }

  private drawBossWarnings(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    for (const enemy of snapshot.enemies) {
      const warning = enemy.bossWarning;
      if (!warning) continue;
      const point = this.toScreen(warning.position.x, warning.position.y, snapshot, cameraOffset);
      const fullWarningSeconds = waves.boss.redAreaAttack.warningDurationSec;
      const elapsedRatio = 1 - clampRatio(warning.secondsRemaining, fullWarningSeconds);
      context.save();
      context.globalAlpha = 0.18;
      context.fillStyle = RUIN.bloodBright;
      context.beginPath();
      context.arc(point.x, point.y, warning.radiusPx, 0, FULL_CIRCLE_RADIANS);
      context.fill();
      context.globalAlpha = 0.32;
      context.beginPath();
      context.moveTo(point.x, point.y);
      context.arc(point.x, point.y, warning.radiusPx, -Math.PI / 2, -Math.PI / 2 + FULL_CIRCLE_RADIANS * elapsedRatio);
      context.closePath();
      context.fill();
      context.restore();
      drawRuneRing(context, point.x, point.y, warning.radiusPx, {
        color: RUIN.bloodBright, alpha: 0.9, lineWidth: 2, ticks: 24, glyphs: 6,
        rotation: this.animationSeconds * 1.2, innerRatio: 0.9,
      });
    }
  }

  private drawBossHazards(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const context = this.context;
    const skills = waves.boss.skills;
    for (const hazard of snapshot.bossHazards ?? []) {
      const cullRadius = hazard.kind === "collapse" ? skills.collapse.safeRadiusPx
        : hazard.kind === "meteor" ? hazard.radiusPx + skills.visuals.meteorDropHeightPx
        : hazard.radiusPx;
      if (hazard.position.x + cullRadius < this.view.left ||
        hazard.position.x - cullRadius > this.view.right ||
        hazard.position.y + cullRadius < this.view.top ||
        hazard.position.y - cullRadius > this.view.bottom) continue;
      const point = this.toScreen(hazard.position.x, hazard.position.y, snapshot, cameraOffset);
      const progress = 1 - clampRatio(hazard.secondsRemaining, hazard.durationSeconds);
      context.save();
      context.globalAlpha = hazard.phase === "warning" ? skills.visuals.warningAlpha : skills.visuals.impactAlpha;
      context.strokeStyle = hazard.phase === "warning" ? RUIN.bloodBright : RUIN.emberHot;
      context.fillStyle = hazard.phase === "warning" ? withAlpha(RUIN.blood, skills.visuals.warningAlpha) :
        withAlpha(RUIN.bloodBright, skills.visuals.impactAlpha * (1 - progress * skills.visuals.impactFadeRatio));
      context.lineWidth = skills.visuals.lineWidthPx;

      if (hazard.kind === "fissure") {
        const fissure = skills.fissure;
        const rotation = hazard.rotationDeg * Math.PI / 180;
        context.lineCap = "butt";
        context.lineWidth = fissure.widthPx;
        context.globalAlpha *= hazard.phase === "warning"
          ? skills.visuals.fissureWarningAlphaBase + progress * skills.visuals.fissureWarningAlphaGain
          : 1 - progress;
        context.strokeStyle = hazard.phase === "warning" ? RUIN.bloodBright : RUIN.emberHot;
        for (const directionDeg of fissure.directionAnglesDeg) {
          const angle = directionDeg * Math.PI / 180 + rotation;
          context.beginPath();
          context.moveTo(point.x, point.y);
          context.lineTo(
            point.x + Math.cos(angle) * fissure.lengthPx,
            point.y + Math.sin(angle) * fissure.lengthPx,
          );
          context.stroke();
        }
        context.lineCap = "butt";
        context.globalAlpha = skills.visuals.fissureCoreAlpha;
        context.lineWidth = skills.visuals.lineWidthPx;
        context.strokeStyle = RUIN.emberHot;
        context.beginPath();
        context.arc(point.x, point.y, fissure.widthPx * skills.visuals.fissureCoreRadiusRatio, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
      } else if (hazard.kind === "meteor") {
        context.globalAlpha = hazard.phase === "warning" ? skills.visuals.warningAlpha + progress * skills.visuals.meteorWarningAlphaGain :
          skills.visuals.impactAlpha * (1 - progress);
        context.beginPath();
        context.arc(point.x, point.y, hazard.radiusPx, 0, FULL_CIRCLE_RADIANS);
        context.fill();
        context.globalAlpha = skills.visuals.meteorOutlineAlpha;
        context.lineWidth = skills.visuals.lineWidthPx;
        context.beginPath();
        context.arc(point.x, point.y, hazard.radiusPx * (hazard.phase === "warning"
          ? skills.visuals.meteorWarningRingMinRatio + progress * skills.visuals.meteorWarningRingProgressRatio
          : skills.visuals.meteorImpactRingMinRatio + progress * (1 - skills.visuals.meteorImpactRingMinRatio)), 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.beginPath();
        context.moveTo(point.x, point.y - hazard.radiusPx);
        context.lineTo(point.x, point.y + hazard.radiusPx);
        context.stroke();
        if (hazard.phase === "warning") {
          const meteorY = point.y - skills.visuals.meteorDropHeightPx * (1 - progress);
          context.globalAlpha = skills.visuals.impactAlpha;
          context.strokeStyle = RUIN.ember;
          context.lineWidth = skills.visuals.meteorSpriteRadiusPx;
          context.beginPath();
          context.moveTo(point.x, meteorY - skills.visuals.meteorTailLengthPx);
          context.lineTo(point.x, meteorY);
          context.stroke();
          context.fillStyle = RUIN.emberHot;
          context.beginPath();
          context.arc(point.x, meteorY, skills.visuals.meteorSpriteRadiusPx, 0, FULL_CIRCLE_RADIANS);
          context.fill();
        }
      } else if (hazard.kind === "lava_pool") {
        context.globalAlpha = skills.visuals.poolAlpha * clampRatio(hazard.secondsRemaining, hazard.durationSeconds);
        context.fillStyle = withAlpha(RUIN.blood, skills.visuals.poolAlpha);
        context.beginPath();
        context.arc(point.x, point.y, hazard.radiusPx, 0, FULL_CIRCLE_RADIANS);
        context.fill();
        context.globalAlpha = skills.visuals.lavaPoolOutlineAlpha;
        context.strokeStyle = RUIN.ember;
        context.lineWidth = skills.visuals.lineWidthPx;
        context.beginPath();
        context.arc(point.x, point.y, hazard.radiusPx * skills.visuals.lavaPoolInnerRingRatio, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
      } else {
        const collapse = skills.collapse;
        context.globalAlpha = hazard.phase === "warning"
          ? skills.visuals.collapseWarningAlphaBase + progress * skills.visuals.collapseWarningAlphaGain
          : 1 - progress;
        context.fillStyle = withAlpha(RUIN.blood, skills.visuals.warningAlpha);
        context.beginPath();
        context.arc(point.x, point.y, collapse.radiusPx, 0, FULL_CIRCLE_RADIANS);
        context.fill();
        context.strokeStyle = RUIN.bloodBright;
        context.lineWidth = skills.visuals.lineWidthPx;
        context.beginPath();
        context.arc(point.x, point.y, collapse.radiusPx, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.strokeStyle = RUIN.emberHot;
        context.globalAlpha = skills.visuals.collapseBoundaryAlpha;
        context.beginPath();
        context.arc(point.x, point.y, collapse.safeRadiusPx, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        for (let index = 0; index < skills.visuals.runeCount; index += 1) {
          const angle = index * FULL_CIRCLE_RADIANS / skills.visuals.runeCount;
          context.beginPath();
          context.moveTo(point.x + Math.cos(angle) * collapse.radiusPx, point.y + Math.sin(angle) * collapse.radiusPx);
          context.lineTo(point.x + Math.cos(angle) * collapse.safeRadiusPx, point.y + Math.sin(angle) * collapse.safeRadiusPx);
          context.stroke();
        }
      }
      context.restore();
    }
  }

  private drawBossCharges(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const context = this.context;
    for (const enemy of snapshot.enemies) {
      const charge = enemy.boss?.charge;
      if (!charge) continue;
      const from = this.toScreen(charge.from.x, charge.from.y, snapshot, cameraOffset);
      const to = this.toScreen(charge.to.x, charge.to.y, snapshot, cameraOffset);
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (length <= 0) continue;
      const windupRatio = charge.state === "windup"
        ? 1 - clampRatio(charge.secondsRemaining, charge.windupSeconds)
        : 1;
      const half = charge.widthPx / 2;
      context.save();
      context.translate(from.x, from.y);
      context.rotate(Math.atan2(to.y - from.y, to.x - from.x));
      context.globalAlpha = charge.state === "windup" ? 0.16 + windupRatio * 0.14 : 0.36;
      context.fillStyle = RUIN.bloodBright;
      context.fillRect(0, -half, length, half * 2);
      context.globalAlpha = 0.9;
      context.strokeStyle = RUIN.bloodBright;
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(0, -half);
      context.lineTo(length, -half);
      context.moveTo(0, half);
      context.lineTo(length, half);
      context.stroke();
      // Chevrons advance along the lane as the windup fills.
      context.strokeStyle = RUIN.emberHot;
      context.lineWidth = 3;
      const chevronCount = Math.max(2, Math.floor(length / 70));
      const lit = Math.ceil(chevronCount * windupRatio);
      for (let index = 0; index < chevronCount; index += 1) {
        const x = (index + 0.5) * length / chevronCount;
        context.globalAlpha = index < lit ? 0.95 : 0.25;
        context.beginPath();
        context.moveTo(x - 10, -half * 0.5);
        context.lineTo(x + 4, 0);
        context.lineTo(x - 10, half * 0.5);
        context.stroke();
      }
      context.restore();
    }
  }

  private drawBossTransition(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const boss = snapshot.enemies.find((enemy) => enemy.boss && enemy.boss.transitionSecondsRemaining > 0);
    if (!boss?.boss) return;
    const progress = 1 - clampRatio(boss.boss.transitionSecondsRemaining, boss.boss.transitionDurationSeconds);
    const point = this.toScreen(boss.position.x, boss.position.y, snapshot, cameraOffset);
    const context = this.context;
    context.save();
    context.globalAlpha = 0.18 * (1 - progress);
    context.fillStyle = RUIN.bloodBright;
    context.fillRect(0, 0, this.logicalWidthPx, this.logicalHeightPx);
    for (const delay of [0, 0.25]) {
      const ringProgress = clamp((progress - delay) / (1 - delay), 0, 1);
      if (ringProgress <= 0) continue;
      context.globalAlpha = 0.85 * (1 - ringProgress);
      context.strokeStyle = delay === 0 ? RUIN.emberHot : RUIN.bloodBright;
      context.lineWidth = 6 * (1 - ringProgress) + 1;
      context.beginPath();
      context.arc(point.x, point.y, boss.radiusPx + ringProgress * 260, 0, FULL_CIRCLE_RADIANS);
      context.stroke();
    }
    context.restore();
  }

  // ——— Actors ———

  private drawEnemies(snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const context = this.context;
    const playerX = snapshot.player.position.x;
    for (const kind of ENEMY_DRAW_ORDER) {
      for (const enemy of snapshot.enemies) {
        if (enemy.kind !== kind) continue;
        const scale = ENEMY_SPRITE_SCALE[enemy.kind];
        const size = enemy.radiusPx * scale;
        if (!this.circleVisible(enemy.position.x, enemy.position.y, size)) continue;
        const point = this.toScreen(enemy.position.x, enemy.position.y, snapshot, cameraOffset);
        const phase = hashPhase(enemy.id);
        const motion = enemyMotion(enemy.typeId, enemy.kind, this.animationSeconds + phase);
        const facingLeft = playerX < enemy.position.x;
        const spriteId = enemySpriteId(enemy, facingLeft);
        let alpha = 1;
        let pulseScale = 1;
        if (enemy.selfDestruct) {
          const config = waves.simulation.selfDestruct;
          const progress = 1 - clampRatio(enemy.selfDestruct.secondsRemaining, enemy.selfDestruct.durationSeconds);
          const flash = config.flashMinimumAlphaPct / 100 + config.flashAlphaVariationPct / 100 *
            (Math.sin(this.animationSeconds * config.flashCyclesPerSecond * FULL_CIRCLE_RADIANS) + 1) / 2;
          pulseScale = 1 + 0.1 * flash;
          context.save();
          context.globalAlpha = config.warningFillAlphaPct / 100 * flash;
          context.fillStyle = RUIN.bloodBright;
          context.beginPath();
          context.arc(point.x, point.y, enemy.selfDestruct.blastRadiusPx, 0, FULL_CIRCLE_RADIANS);
          context.fill();
          context.globalAlpha = 0.5 + 0.5 * flash;
          context.strokeStyle = RUIN.ember;
          context.lineWidth = config.warningRingWidthPx;
          context.beginPath();
          context.arc(point.x, point.y, enemy.selfDestruct.blastRadiusPx * (1 - progress * config.warningRingCollapseRatio), 0, FULL_CIRCLE_RADIANS);
          context.stroke();
          context.fillStyle = RUIN.emberHot;
          context.strokeStyle = "#1A0805";
          context.lineWidth = 3;
          context.font = bodyFont(config.countdownFontPx, 800);
          context.textAlign = "center";
          context.textBaseline = "middle";
          const label = enemy.selfDestruct.secondsRemaining.toFixed(1);
          context.strokeText(label, point.x, point.y - size * 0.55);
          context.fillText(label, point.x, point.y - size * 0.55);
          context.restore();
          alpha = 0.75 + 0.25 * flash;
        }
        if (enemy.kind !== "normal") {
          const ringColor = enemy.kind === "boss"
            ? (enemy.boss?.phase === 2 ? RUIN.bloodBright : RUIN.gold)
            : RUIN.curseBright;
          drawRuneRing(context, point.x, point.y + size * 0.3, size * 0.48, {
            color: ringColor,
            alpha: 0.55,
            lineWidth: enemy.kind === "boss" ? 2 : 1.4,
            ticks: enemy.kind === "boss" ? 24 : 12,
            glyphs: enemy.kind === "boss" ? 8 : 4,
            rotation: this.animationSeconds * (enemy.kind === "boss" ? 0.7 : 1.2),
            innerRatio: 0.84,
          });
        }
        this.drawSpriteRect("shadow", point.x, point.y + size * 0.36, size * 0.8, size * 0.28, 0.75);
        const width = size * pulseScale * motion.scaleX;
        const height = size * pulseScale * motion.scaleY;
        this.drawSpriteRect(spriteId, point.x, point.y + motion.offsetY, width, height, alpha);
        const flash = this.activeHitFlashes.get(enemy.id);
        if (flash && flash.remainingSeconds > 0) {
          this.drawSprite(
            "hit-flash",
            point.x,
            point.y,
            size * 0.85,
            flash.remainingSeconds / ENEMY_HIT_FLASH_SECONDS,
          );
        }
        if (enemy.kind === "boss" && enemy.boss?.phase === 2 && this.random.nextFloat() < 0.35) {
          this.particles.emit(enemy.position.x, enemy.position.y, {
            sprite: "spark-ember", count: 1, speed: [10, 30], life: [0.6, 1.2], size: [4, 8],
            gravity: -40, drag: 0.6, spawnRadius: enemy.radiusPx, alpha: 0.9,
          });
        }
        if (enemy.kind === "elite" || enemy.kind === "boss") {
          this.drawHealthBar(
            point.x,
            point.y - size * 0.55,
            enemy.currentHp,
            enemy.maxHp,
            size * 0.8,
            enemy.kind === "boss" ? RUIN.bloodBright : RUIN.curseBright,
          );
        }
      }
    }
  }

  private drawPickups(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    for (const orb of snapshot.experienceOrbs) {
      if (!this.circleVisible(orb.position.x, orb.position.y, orb.visualRadiusPx * 2)) continue;
      const point = this.toScreen(orb.position.x, orb.position.y, snapshot, cameraOffset);
      const bob = Math.sin(this.animationSeconds * 3 + hashPhase(orb.id)) * 1.5;
      this.drawSprite("experience", point.x, point.y + bob, orb.visualRadiusPx * 2.6, orb.visualAlphaPct / 100);
    }
    for (const drop of snapshot.eliteDrops) {
      if (!this.circleVisible(drop.position.x, drop.position.y, 30)) continue;
      const point = this.toScreen(drop.position.x, drop.position.y, snapshot, cameraOffset);
      const bob = Math.sin(this.animationSeconds * 2.4) * 2;
      this.drawSprite("spark-ember", point.x, point.y, 40, 0.35);
      this.drawSprite(
        drop.kind === "experience_magnet" ? "experience-magnet" : "healing-orb",
        point.x,
        point.y + bob,
        24,
      );
    }
    if (snapshot.pendingModal?.type === "treasure_choice") {
      const player = this.toScreen(snapshot.player.position.x, snapshot.player.position.y, snapshot, cameraOffset);
      this.drawSprite("spark-ember", player.x, player.y - 44, 60, 0.5);
      this.drawSprite("treasure", player.x, player.y - 44, 36);
    }
  }

  private drawPlants(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    for (const plant of snapshot.plants) {
      const size = 38 * plant.radiusMultiplier;
      if (!this.circleVisible(plant.position.x, plant.position.y, size)) continue;
      const point = this.toScreen(plant.position.x, plant.position.y, snapshot, cameraOffset);
      this.drawSpriteRect("shadow", point.x, point.y + size * 0.3, size * 0.9, size * 0.3, 0.6);
      context.save();
      context.translate(point.x, point.y);
      context.rotate(Math.sin(this.animationSeconds * 1.5 + hashPhase(plant.id)) * 0.12);
      this.drawSprite("plant", 0, 0, size);
      context.restore();
    }
  }

  private drawPlayer(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const player = snapshot.player;
    const point = this.toScreen(player.position.x, player.position.y, snapshot, cameraOffset);
    const context = this.context;
    const previous = this.previousPlayerPosition;
    const moved = previous !== undefined &&
      (previous.x !== player.position.x || previous.y !== player.position.y);
    this.previousPlayerPosition = { x: player.position.x, y: player.position.y };
    if (moved) this.walkPhase += this.lastDeltaSeconds * 10;
    const bob = moved ? -Math.abs(Math.sin(this.walkPhase)) * 2 : 0;

    if (player.maxHp > 0 && player.currentHp / player.maxHp < LOW_HEALTH_RATIO) {
      const pulse = (Math.sin(this.animationSeconds * 6) + 1) / 2;
      context.save();
      context.globalAlpha = 0.25 + pulse * 0.35;
      context.strokeStyle = RUIN.bloodBright;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(point.x, point.y + 6, 20 + pulse * 4, 0, FULL_CIRCLE_RADIANS);
      context.stroke();
      context.restore();
    }
    for (const skill of player.skills) {
      if (skill.phase !== "active") continue;
      if (skill.skillId === "s_demon") {
        drawRuneRing(context, point.x, point.y, 27, {
          color: RUIN.bloodBright, alpha: 0.85, lineWidth: 2, ticks: 16, glyphs: 6,
          rotation: this.animationSeconds * 2.4, innerRatio: 0.82,
        });
        if (this.random.nextFloat() < 0.5) {
          this.particles.emit(player.position.x, player.position.y + 8, {
            sprite: "spark-blood", count: 1, speed: [6, 18], life: [0.4, 0.8], size: [4, 7],
            gravity: -60, drag: 0.5, spawnRadius: 18, alpha: 0.9,
          });
        }
      } else if (skill.skillId === "s_holy") {
        drawRuneRing(context, point.x, point.y, 31, {
          color: RUIN.goldBright, alpha: 0.9, lineWidth: 2.2, ticks: 24, glyphs: Math.max(3, Math.min(8, skill.reflectionLayers)),
          rotation: -this.animationSeconds * 0.9, innerRatio: 0.86,
        });
      } else if (skill.skillId === "s_life") {
        drawRuneRing(context, point.x, point.y, 35, {
          color: RUIN.rotBright, alpha: 0.75, lineWidth: 1.6, ticks: 20, glyphs: 5,
          rotation: this.animationSeconds * 0.6, innerRatio: 0.9,
        });
      }
    }
    this.drawSpriteRect("shadow", point.x, point.y + 17, 34, 11, 0.85);
    const facingLeft = player.heading.x < 0;
    this.drawSprite(facingLeft ? "player-left" : "player", point.x, point.y + bob, PLAYER_SPRITE_SIZE_PX);
    if (this.playerHurtSeconds > 0) {
      this.drawSprite("spark-blood", point.x, point.y, PLAYER_SPRITE_SIZE_PX * 1.4,
        this.playerHurtSeconds / ENEMY_HIT_FLASH_SECONDS * 0.8);
    }
  }

  private previousPlayerPosition: { x: number; y: number } | undefined;
  private lastDeltaSeconds = 0;
  private playerHurtSeconds = 0;

  // ——— Weapons ———

  private drawAttacks(
    attacks: readonly BattleAttackSnapshot[],
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
    layer: "ground" | "air",
  ): void {
    const drawnAreaEffects = new Set<string>();
    for (const attack of attacks) {
      const airborne = attack.kind === "enemy_projectile" || attack.attackKind === "missile" ||
        (attack.attackKind === "fireball" && attack.phase === "pending");
      if ((layer === "air") !== airborne) continue;
      if (!this.attackVisible(attack)) continue;
      if (attack.kind === "self_destruct") {
        this.drawSelfDestruct(attack, snapshot, cameraOffset);
        continue;
      }
      if (attack.kind === "enemy_projectile") {
        const point = this.toScreen(attack.position.x, attack.position.y, snapshot, cameraOffset);
        const barrage = attack.enemyAttackKind === "boss_barrage";
        this.drawSprite(barrage ? "boss-projectile" : "enemy-projectile", point.x, point.y,
          Math.max(barrage ? 20 : 14, attack.sizePx * (barrage ? 4.2 : 2.8)));
        continue;
      }
      const effectGroup = attackEffectGroupKey(attack);
      if (effectGroup && drawnAreaEffects.has(effectGroup)) continue;
      if (effectGroup) drawnAreaEffects.add(effectGroup);
      this.drawWeaponAttack(attack, snapshot, cameraOffset);
    }
  }

  private drawSelfDestruct(attack: BattleAttackSnapshot, snapshot: BattleSnapshot, cameraOffset: CameraOffset): void {
    const point = this.toScreen(attack.position.x, attack.position.y, snapshot, cameraOffset);
    const config = waves.simulation.selfDestruct;
    const duration = attack.lifetimeSeconds ?? config.explosionVisualDurationSec;
    const remainingRatio = clampRatio(attack.secondsRemaining, duration);
    const radius = attack.sizePx * (1 - remainingRatio * config.warningRingCollapseRatio);
    const context = this.context;
    context.save();
    context.globalAlpha = 0.45 * remainingRatio;
    context.fillStyle = RUIN.ember;
    context.beginPath();
    context.arc(point.x, point.y, radius, 0, FULL_CIRCLE_RADIANS);
    context.fill();
    context.globalAlpha = remainingRatio;
    context.strokeStyle = RUIN.bloodBright;
    context.lineWidth = config.explosionRingWidthPx;
    context.beginPath();
    context.arc(point.x, point.y, radius, 0, FULL_CIRCLE_RADIANS);
    context.stroke();
    context.restore();
  }

  private drawWeaponAttack(
    attack: BattleAttackSnapshot,
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    const origin = this.toScreen(attack.origin.x, attack.origin.y, snapshot, cameraOffset);
    const target = this.toScreen(attack.targetPosition.x, attack.targetPosition.y, snapshot, cameraOffset);
    const current = this.toScreen(attack.position.x, attack.position.y, snapshot, cameraOffset);
    const size = attack.sizePx;
    const level = this.weaponLevels.get(attack.weaponId ?? "") ?? 1;
    const awakened = level >= 4;

    switch (attack.attackKind) {
      case "missile": {
        const angle = Math.atan2(target.y - origin.y, target.x - origin.x);
        const traveled = Math.hypot(current.x - origin.x, current.y - origin.y);
        const trail = Math.min(traveled, size * (level >= 2 ? 6 : 3.5));
        const color = awakened ? RUIN.goldBright : RUIN.curseBright;
        context.save();
        context.globalAlpha = 0.5;
        context.strokeStyle = color;
        context.lineWidth = Math.max(2, size * (awakened ? 0.55 : 0.38));
        context.lineCap = "round";
        context.beginPath();
        context.moveTo(current.x - Math.cos(angle) * trail, current.y - Math.sin(angle) * trail);
        context.lineTo(current.x, current.y);
        context.stroke();
        context.restore();
        this.drawRotatedSprite(awakened ? "weapon-missile-awakened" : "weapon-missile", current.x, current.y, size * 3.4, angle);
        if (level >= 3) {
          const orbit = this.animationSeconds * 9 + hashPhase(attack.id);
          this.drawSprite(awakened ? "spark-ember" : "spark-curse",
            current.x + Math.cos(orbit) * size * 1.6, current.y + Math.sin(orbit) * size * 1.6, size * 1.4, 0.9);
        }
        if (level >= 2 && this.random.nextFloat() < 0.3) {
          this.particles.emit(attack.position.x, attack.position.y, {
            sprite: awakened ? "spark-ember" : "spark-curse", count: 1, speed: [5, 20], life: [0.2, 0.4],
            size: [3, 6], drag: 0.3,
          });
        }
        return;
      }
      case "fireball": {
        const visual = FIREBALL_VISUAL;
        if (!visual) return;
        const remainingRatio = clampRatio(
          attack.secondsRemaining,
          attack.lifetimeSeconds ?? waves.simulation.attackVisualLifetimeSec,
        );
        if (attack.phase === "pending") {
          const projectileRadius = attack.projectileRadiusPx ?? size;
          const angle = Math.atan2(current.y - origin.y, current.x - origin.x);
          const directionLength = Math.hypot(current.x - origin.x, current.y - origin.y);
          const trailLength = Math.min(directionLength, projectileRadius * visual.trailLengthProjectileRadiusRatio *
            (level >= 2 ? 1.4 : 1));
          const trailStart = {
            x: current.x - Math.cos(angle) * trailLength,
            y: current.y - Math.sin(angle) * trailLength,
          };
          context.save();
          context.lineCap = "round";
          context.globalAlpha = visual.trailOuterAlpha;
          context.strokeStyle = visual.trailOuterColor;
          context.lineWidth = projectileRadius * visual.trailOuterWidthProjectileRadiusRatio * (level >= 2 ? 1.25 : 1);
          context.beginPath();
          context.moveTo(trailStart.x, trailStart.y);
          context.lineTo(current.x, current.y);
          context.stroke();
          context.globalAlpha = visual.trailInnerAlpha;
          context.strokeStyle = awakened ? "#CFEFFF" : visual.trailInnerColor;
          context.lineWidth = projectileRadius * visual.trailInnerWidthProjectileRadiusRatio;
          context.beginPath();
          context.moveTo(trailStart.x, trailStart.y);
          context.lineTo(current.x, current.y);
          context.stroke();
          context.restore();
          this.drawRotatedSprite(
            awakened ? "weapon-fireball-awakened" : "weapon-fireball",
            current.x,
            current.y,
            projectileRadius * visual.projectileSpriteScale * 1.25,
            angle,
          );
          if (level >= 3) {
            drawRuneRing(context, current.x, current.y, projectileRadius * 1.9, {
              color: awakened ? RUIN.emberHot : RUIN.ember, alpha: 0.7, lineWidth: 1.2, ticks: 8, glyphs: 3,
              rotation: this.animationSeconds * 6, innerRatio: 0.78,
            });
          }
          return;
        }
        const progress = 1 - remainingRatio;
        const blastRadius = size * Math.max(progress, remainingRatio * visual.explosionMinimumRadiusRatio);
        context.save();
        context.globalAlpha = remainingRatio * visual.explosionFillAlpha * 1.4;
        context.fillStyle = awakened ? "#FFE9B0" : visual.explosionFillColor;
        context.beginPath();
        context.arc(current.x, current.y, blastRadius, 0, FULL_CIRCLE_RADIANS);
        context.fill();
        context.globalAlpha = remainingRatio;
        context.strokeStyle = visual.explosionOuterColor;
        context.lineWidth = visual.explosionOuterRingWidthPx * remainingRatio + 0.5;
        context.beginPath();
        context.arc(current.x, current.y, blastRadius, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.strokeStyle = awakened ? "#CFEFFF" : visual.explosionInnerColor;
        context.lineWidth = visual.explosionInnerRingWidthPx * remainingRatio + 0.5;
        context.beginPath();
        context.arc(current.x, current.y, blastRadius * visual.explosionInnerRadiusRatio, 0, FULL_CIRCLE_RADIANS);
        context.stroke();
        context.restore();
        this.drawSprite("spark-ember", current.x, current.y, blastRadius * 1.6, 0.6 * remainingRatio);
        return;
      }
      case "pulse": {
        const lifeRatio = clampRatio(attack.secondsRemaining, attack.lifetimeSeconds ?? waves.simulation.pulseVisualAfterglowSec);
        const expanded = size * (1 - 0.9 * lifeRatio);
        const rings: readonly { readonly ratio: number; readonly color: string; readonly width: number }[] = awakened
          ? [{ ratio: 1, color: RUIN.goldBright, width: 3 }, { ratio: 0.86, color: RUIN.bloodBright, width: 2.5 }, { ratio: 0.72, color: RUIN.ember, width: 2 }]
          : level >= 2
            ? [{ ratio: 1, color: RUIN.gold, width: 2.6 }, { ratio: 0.86, color: RUIN.ember, width: 1.8 }]
            : [{ ratio: 1, color: RUIN.gold, width: 2.4 }];
        context.save();
        context.globalAlpha = 0.14 * lifeRatio;
        context.fillStyle = RUIN.ember;
        context.beginPath();
        context.arc(origin.x, origin.y, expanded, 0, FULL_CIRCLE_RADIANS);
        context.fill();
        for (const ring of rings) {
          context.globalAlpha = 0.85 * lifeRatio;
          context.strokeStyle = ring.color;
          context.lineWidth = Math.max(ring.width, size * 0.03);
          context.beginPath();
          context.arc(origin.x, origin.y, expanded * ring.ratio, 0, FULL_CIRCLE_RADIANS);
          context.stroke();
        }
        context.restore();
        if (level >= 3) {
          drawRuneRing(context, origin.x, origin.y, expanded * 0.94, {
            color: awakened ? RUIN.goldBright : RUIN.gold, alpha: 0.7 * lifeRatio, lineWidth: 1, ticks: 24, glyphs: 8,
            rotation: this.animationSeconds, innerRatio: 0.9,
          });
        }
        return;
      }
      case "meteor": {
        const pending = attack.phase === "pending";
        const lifetime = attack.lifetimeSeconds ?? waves.simulation.meteorWarningSec + waves.simulation.meteorImpactVisualSec;
        const age = Math.max(0, lifetime - attack.secondsRemaining);
        const fall = clamp(age / waves.simulation.meteorWarningSec, 0, 1);
        drawRuneRing(context, target.x, target.y, size, {
          color: awakened ? RUIN.emberHot : RUIN.ember,
          alpha: pending ? 0.85 : 0.5,
          lineWidth: pending ? 2 : 1.5,
          ticks: 16,
          glyphs: 4,
          rotation: this.animationSeconds * 2,
          innerRatio: 0.84,
        });
        if (pending) {
          const height = (1 - fall) * 150;
          context.save();
          context.globalAlpha = 0.55;
          context.strokeStyle = awakened ? RUIN.emberHot : RUIN.ember;
          context.lineWidth = Math.max(2, size * 0.18) * (level >= 2 ? 1.4 : 1);
          context.lineCap = "round";
          context.beginPath();
          context.moveTo(target.x + 40 * (1 - fall) + 30, target.y - height - 50);
          context.lineTo(target.x + 40 * (1 - fall), target.y - height);
          context.stroke();
          context.restore();
          this.drawSprite(awakened ? "weapon-meteor-awakened" : "weapon-meteor",
            target.x + 40 * (1 - fall), target.y - height, size * 1.3, 0.95);
        } else {
          const impactRatio = 1 - clamp((age - waves.simulation.meteorWarningSec) / waves.simulation.meteorImpactVisualSec, 0, 1);
          context.save();
          context.globalAlpha = 0.5 * impactRatio;
          context.fillStyle = awakened ? RUIN.emberHot : RUIN.ember;
          context.beginPath();
          context.arc(target.x, target.y, size * (1.1 - impactRatio * 0.3), 0, FULL_CIRCLE_RADIANS);
          context.fill();
          context.restore();
          this.drawSprite("spark-ember", target.x, target.y, size * 2.6, 0.7 * impactRatio);
          this.drawSprite(awakened ? "weapon-meteor-awakened" : "weapon-meteor", target.x, target.y, size * 1.1, impactRatio);
        }
        return;
      }
      case "sword":
        this.drawSword(attack, origin, target, size, level);
        return;
      case "beam": {
        const distance = Math.hypot(target.x - origin.x, target.y - origin.y);
        const directionX = distance > 0 ? (target.x - origin.x) / distance : snapshot.player.heading.x;
        const directionY = distance > 0 ? (target.y - origin.y) / distance : snapshot.player.heading.y;
        const beamLength = Math.hypot(this.logicalWidthPx, this.logicalHeightPx);
        const end = { x: origin.x + directionX * beamLength, y: origin.y + directionY * beamLength };
        const beamAlpha = attack.phase === "pending"
          ? 0.92
          : 0.55 + 0.35 * clampRatio(attack.secondsRemaining, attack.lifetimeSeconds ?? BEAM_DURATION_SEC);
        const widthScale = level >= 2 ? 1.25 : 1;
        context.save();
        context.lineCap = "round";
        context.globalAlpha = beamAlpha * 0.32;
        context.strokeStyle = RUIN.curse;
        context.lineWidth = size * 2.1 * widthScale;
        context.beginPath();
        context.moveTo(origin.x, origin.y);
        context.lineTo(end.x, end.y);
        context.stroke();
        context.globalAlpha = beamAlpha * 0.9;
        context.strokeStyle = RUIN.curseBright;
        context.lineWidth = size * 1.1 * widthScale;
        context.stroke();
        context.globalAlpha = beamAlpha;
        context.strokeStyle = awakened ? "#FFF6E2" : "#160C24";
        context.lineWidth = Math.max(2, size * 0.38);
        context.stroke();
        if (level >= 3) {
          context.fillStyle = awakened ? RUIN.goldBright : "#F4ECFF";
          const step = 46;
          const shift = (this.animationSeconds * 220) % step;
          for (let travelled = 30 + shift; travelled < beamLength; travelled += step) {
            const x = origin.x + directionX * travelled;
            const y = origin.y + directionY * travelled;
            context.beginPath();
            context.moveTo(x + directionX * 5, y + directionY * 5);
            context.lineTo(x - directionY * 3.5, y + directionX * 3.5);
            context.lineTo(x - directionX * 5, y - directionY * 5);
            context.lineTo(x + directionY * 3.5, y - directionX * 3.5);
            context.closePath();
            context.fill();
          }
        }
        context.restore();
        this.drawSprite("weapon-beam", origin.x, origin.y, size * 2.4, 0.5);
        return;
      }
    }
  }

  private drawSword(
    attack: BattleAttackSnapshot,
    origin: ScreenPoint,
    target: ScreenPoint,
    size: number,
    level: number,
  ): void {
    const definition = SWORD_DEFINITION;
    const visual = definition?.swordVisual;
    if (definition?.slashArcDeg === undefined || !visual) return;
    const context = this.context;
    const awakened = level >= 4;
    const angle = Math.atan2(target.y - origin.y, target.x - origin.x);
    const halfArc = definition.slashArcDeg * Math.PI / 360;
    const lifetime = attack.lifetimeSeconds ?? waves.simulation.swordVisualLifetimeSec;
    const elapsedRatio = 1 - clampRatio(attack.secondsRemaining, lifetime);
    const sweepProgress = clamp(elapsedRatio / visual.sweepDurationRatio, 0, 1);
    const fadeRatio = visual.sweepDurationRatio < 1
      ? clamp((1 - elapsedRatio) / (1 - visual.sweepDurationRatio), 0, 1)
      : 1;
    const sweepAngle = angle - halfArc + definition.slashArcDeg * Math.PI / 180 * sweepProgress;
    const trailingStartAngle = angle - halfArc;
    const trailingEndAngle = sweepAngle;
    const fillColor = awakened ? RUIN.goldBright : visual.fillColor;
    const edgeColor = awakened ? RUIN.emberHot : visual.innerBladeColor;

    context.save();
    context.globalAlpha = visual.fillAlphaPct / 100 * fadeRatio;
    context.fillStyle = fillColor;
    context.beginPath();
    context.moveTo(origin.x, origin.y);
    context.arc(origin.x, origin.y, size, trailingStartAngle, trailingEndAngle);
    context.closePath();
    context.fill();

    context.globalAlpha = visual.innerFillAlphaPct / 100 * fadeRatio;
    context.fillStyle = visual.innerFillColor;
    context.beginPath();
    context.moveTo(origin.x, origin.y);
    context.arc(origin.x, origin.y, size * visual.innerRadiusRatio, trailingStartAngle, trailingEndAngle);
    context.closePath();
    context.fill();

    context.globalAlpha = visual.trailAlphaPct / 100 * fadeRatio;
    context.strokeStyle = awakened ? RUIN.ember : visual.trailColor;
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
    context.strokeStyle = edgeColor;
    context.lineWidth = size * visual.innerBladeWidthRatio;
    context.beginPath();
    context.arc(origin.x, origin.y, size * visual.innerBladeRadiusRatio, trailingStartAngle, trailingEndAngle);
    context.stroke();

    const blades = level >= 2 ? [{ offset: -0.32, alpha: 0.35 }, { offset: 0, alpha: 1 }] : [{ offset: 0, alpha: 1 }];
    for (const blade of blades) {
      context.save();
      context.translate(origin.x, origin.y);
      context.rotate(sweepAngle + blade.offset);
      const handleLength = size * visual.handleLengthRatio;
      const bladeStart = handleLength;
      const bladeMiddle = bladeStart + (size - bladeStart) * visual.bladeStartRatio;
      const bladeWidth = size * visual.bladeWidthRatio;
      context.globalAlpha = fadeRatio * blade.alpha;

      context.fillStyle = awakened ? RUIN.goldBright : visual.bladeColor;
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

      context.strokeStyle = awakened ? RUIN.bloodBright : visual.bladeSpineColor;
      context.lineWidth = size * visual.bladeSpineWidthRatio;
      context.beginPath();
      context.moveTo(bladeStart, 0);
      context.lineTo(size, 0);
      context.stroke();

      if (level >= 3) {
        context.fillStyle = awakened ? RUIN.bloodBright : RUIN.ember;
        for (let index = 1; index <= 3; index += 1) {
          const x = bladeStart + (size - bladeStart) * index / 4.4;
          context.beginPath();
          context.moveTo(x, -bladeWidth * 0.22);
          context.lineTo(x + bladeWidth * 0.18, 0);
          context.lineTo(x, bladeWidth * 0.22);
          context.lineTo(x - bladeWidth * 0.18, 0);
          context.closePath();
          context.fill();
        }
      }

      context.fillStyle = visual.handleColor;
      context.fillRect(size * visual.pommelRadiusRatio, -size * visual.handleWidthRatio / 2, handleLength, size * visual.handleWidthRatio);
      context.fillStyle = visual.guardColor;
      context.fillRect(handleLength - size * visual.guardThicknessRatio / 2, -size * visual.guardWidthRatio / 2,
        size * visual.guardThicknessRatio, size * visual.guardWidthRatio);
      context.fillStyle = visual.pommelColor;
      context.beginPath();
      context.arc(0, 0, size * visual.pommelRadiusRatio, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
    context.restore();
  }

  // ——— Overlays ———

  private drawLighting(snapshot: BattleSnapshot): void {
    void snapshot;
    const context = this.context;
    context.save();
    context.globalAlpha = 1;
    context.drawImage(
      this.sprites.get("light-vignette") as CanvasImageSource,
      -this.logicalWidthPx * 0.08,
      -this.logicalHeightPx * 0.08,
      this.logicalWidthPx * 1.16,
      this.logicalHeightPx * 1.16,
    );
    context.restore();
  }

  private drawDamageTexts(
    snapshot: BattleSnapshot,
    cameraOffset: CameraOffset,
  ): void {
    const context = this.context;
    context.save();
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.lineJoin = "round";
    for (const visual of this.activeDamageTexts.values()) {
      const rise = (visual.lifetimeSeconds - visual.remainingSeconds) * DAMAGE_TEXT_RISE_PX_PER_SECOND;
      const point = this.toScreen(visual.x, visual.y - rise, snapshot, cameraOffset);
      if (point.x < -40 || point.x > this.logicalWidthPx + 40 || point.y < -40 || point.y > this.logicalHeightPx + 40) continue;
      context.globalAlpha = clamp(visual.remainingSeconds / visual.lifetimeSeconds, 0, 1);
      context.font = visual.critical ? titleFont(17) : bodyFont(12, 700);
      context.strokeStyle = "rgba(10, 6, 4, 0.85)";
      context.lineWidth = visual.critical ? 4 : 3;
      context.strokeText(visual.text, point.x, point.y);
      context.fillStyle = visual.critical ? RUIN.emberHot : visual.color;
      context.fillText(visual.text, point.x, point.y);
    }
    context.restore();
  }

  // ——— Helpers ———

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

  /** Translation that maps world coordinates to screen coordinates this frame. */
  private screenOffset(snapshot: BattleSnapshot, cameraOffset: CameraOffset): ScreenPoint {
    return {
      x: this.logicalWidthPx / 2 - snapshot.player.position.x + cameraOffset.x,
      y: this.logicalHeightPx / 2 - snapshot.player.position.y + cameraOffset.y,
    };
  }

  private circleVisible(x: number, y: number, radius: number): boolean {
    const view = this.view;
    return x + radius >= view.left && x - radius <= view.right &&
      y + radius >= view.top && y - radius <= view.bottom;
  }

  private segmentVisible(x0: number, y0: number, x1: number, y1: number, padding: number): boolean {
    const view = this.view;
    return Math.max(x0, x1) + padding >= view.left && Math.min(x0, x1) - padding <= view.right &&
      Math.max(y0, y1) + padding >= view.top && Math.min(y0, y1) - padding <= view.bottom;
  }

  private attackVisible(attack: BattleAttackSnapshot): boolean {
    if (attack.attackKind === "beam") return true;
    if (attack.attackKind === "meteor") return this.circleVisible(attack.targetPosition.x, attack.targetPosition.y, attack.sizePx + 160);
    if (attack.attackKind === "pulse" || attack.attackKind === "sword") {
      return this.circleVisible(attack.origin.x, attack.origin.y, attack.sizePx);
    }
    return this.circleVisible(attack.position.x, attack.position.y, attack.sizePx * 4);
  }

  private drawHealthBar(
    centerX: number,
    centerY: number,
    currentHp: number,
    maxHp: number,
    width: number,
    fillColor: string,
  ): void {
    if (maxHp <= 0) return;
    const barWidth = Math.max(22, width);
    const barHeight = 3.5;
    const ratio = clampRatio(currentHp, maxHp);
    const context = this.context;
    context.save();
    context.globalAlpha = 0.92;
    context.fillStyle = "rgba(10, 7, 6, 0.9)";
    context.fillRect(centerX - barWidth / 2 - 1, centerY - 1, barWidth + 2, barHeight + 2);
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
    this.drawSpriteRect(id, x, y, sizePx, sizePx, alpha);
  }

  private drawSpriteRect(
    id: WorldSpriteId,
    x: number,
    y: number,
    width: number,
    height: number,
    alpha = 1,
  ): void {
    const context = this.context;
    context.save();
    context.globalAlpha = clamp(alpha, 0, 1);
    context.drawImage(
      // The platform surface type is structural. Both adapters provide a drawable canvas.
      this.sprites.get(id) as CanvasImageSource,
      x - width / 2,
      y - height / 2,
      width,
      height,
    );
    context.restore();
  }

  private drawRotatedSprite(id: WorldSpriteId, x: number, y: number, sizePx: number, angle: number): void {
    const context = this.context;
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.drawImage(this.sprites.get(id) as CanvasImageSource, -sizePx / 2, -sizePx / 2, sizePx, sizePx);
    context.restore();
  }

  private updateEnemyFeedback(snapshot: BattleSnapshot, deltaSeconds: number): void {
    this.lastDeltaSeconds = deltaSeconds;
    const activeIds = new Set<string>();
    for (const enemy of snapshot.enemies) {
      activeIds.add(enemy.id);
      const previousHealth = this.previousEnemyHealth.get(enemy.id);
      if (previousHealth !== undefined && enemy.currentHp < previousHealth) {
        this.activeHitFlashes.set(enemy.id, { remainingSeconds: ENEMY_HIT_FLASH_SECONDS });
        this.particles.emit(enemy.position.x, enemy.position.y, {
          sprite: "spark-ember", count: enemy.kind === "normal" ? 2 : 3, speed: [40, 110], life: [0.15, 0.35],
          size: [3, 6], drag: 0.05, spawnRadius: enemy.radiusPx * 0.5,
        });
      } else {
        const flash = this.activeHitFlashes.get(enemy.id);
        if (flash) flash.remainingSeconds = Math.max(0, flash.remainingSeconds - deltaSeconds);
      }
      this.previousEnemyHealth.set(enemy.id, enemy.currentHp);
      let memory = this.enemyMemory.get(enemy.id);
      if (!memory) {
        memory = { x: 0, y: 0, typeId: enemy.typeId, kind: enemy.kind, radius: enemy.radiusPx };
        this.enemyMemory.set(enemy.id, memory);
      }
      memory.x = enemy.position.x;
      memory.y = enemy.position.y;
    }

    for (const id of this.previousLargeEnemyIds) {
      // The battle snapshot only removes enemies on death.
      if (!activeIds.has(id)) this.addShake(CAMERA_SHAKE_MAX_PX * LARGE_ENEMY_KILL_SHAKE_RATIO);
    }
    for (const [id, memory] of this.enemyMemory) {
      if (activeIds.has(id)) continue;
      const sprite = ENEMY_DEATH_SPARK[memory.typeId] ?? "spark-ash";
      this.particles.emit(memory.x, memory.y, {
        sprite, count: memory.kind === "normal" ? 6 : 14, speed: [20, 70], life: [0.35, 0.8],
        size: [4, memory.kind === "normal" ? 8 : 12], gravity: -30, drag: 0.15, spawnRadius: memory.radius * 0.6,
      });
      this.particles.emit(memory.x, memory.y, {
        sprite: "spark-ash", count: memory.kind === "normal" ? 3 : 8, speed: [10, 40], life: [0.5, 1],
        size: [3, 6], gravity: 20, drag: 0.3, spawnRadius: memory.radius * 0.6, alpha: 0.8,
      });
      this.enemyMemory.delete(id);
    }
    for (const id of this.previousEnemyHealth.keys()) {
      if (!activeIds.has(id)) {
        this.previousEnemyHealth.delete(id);
        this.activeHitFlashes.delete(id);
      }
    }
    this.previousLargeEnemyIds.clear();
    let bossPhase = 0;
    for (const enemy of snapshot.enemies) {
      if (enemy.kind !== "normal") this.previousLargeEnemyIds.add(enemy.id);
      if (enemy.boss) bossPhase = enemy.boss.phase;
    }
    if (bossPhase === 2 && this.previousBossPhase === 1) this.addShake(CAMERA_SHAKE_MAX_PX * BOSS_PHASE_SHAKE_RATIO);
    this.previousBossPhase = bossPhase;

    const previous = this.previousPlayer;
    const player = snapshot.player;
    this.playerHurtSeconds = Math.max(0, this.playerHurtSeconds - deltaSeconds);
    if (previous && player.currentHp < hpBeforeChange(previous, player)) {
      this.addShake(CAMERA_SHAKE_MAX_PX);
      this.playerHurtSeconds = ENEMY_HIT_FLASH_SECONDS;
    }
    this.previousPlayer = player;
  }

  private updateAttackFeedback(snapshot: BattleSnapshot): void {
    const seen = new Set<string>();
    for (const attack of snapshot.attacks) {
      if (attack.phase !== "impact" || (attack.attackKind !== "fireball" && attack.attackKind !== "meteor")) continue;
      seen.add(attack.id);
      if (this.impactedAttackIds.has(attack.id)) continue;
      this.impactedAttackIds.add(attack.id);
      const level = this.weaponLevels.get(attack.weaponId ?? "") ?? 1;
      const at = attack.attackKind === "meteor" ? attack.targetPosition : attack.position;
      this.particles.emit(at.x, at.y, {
        sprite: WEAPON_HIT_SPARK[attack.weaponId ?? ""] ?? "spark-ember",
        count: 6 + level * 2, speed: [60, 160], life: [0.25, 0.55], size: [3, 7],
        gravity: 60, drag: 0.08, spawnRadius: attack.sizePx * 0.3,
      });
      if (attack.attackKind === "meteor" && level >= 3) {
        this.particles.emit(at.x, at.y, {
          sprite: "spark-ash", count: 6, speed: [50, 120], life: [0.4, 0.7], size: [4, 8], gravity: 160, drag: 0.2,
        });
      }
    }
    for (const id of this.impactedAttackIds) if (!seen.has(id)) this.impactedAttackIds.delete(id);
  }

  private updateBossHazardFeedback(snapshot: BattleSnapshot): void {
    const seen = new Set<string>();
    const visual = waves.boss.skills.visuals;
    for (const hazard of snapshot.bossHazards ?? []) {
      seen.add(hazard.id);
      const previousPhase = this.previousBossHazardPhases.get(hazard.id);
      if (previousPhase === "warning" && hazard.phase === "impact" &&
        hazard.position.x >= this.view.left && hazard.position.x <= this.view.right &&
        hazard.position.y >= this.view.top && hazard.position.y <= this.view.bottom) {
        this.particles.emit(hazard.position.x, hazard.position.y, {
          sprite: hazard.kind === "collapse" ? "spark-ash" : "spark-ember",
          count: visual.impactParticleCount,
          speed: [visual.particleSpeedMinimumPxPerSec, visual.particleSpeedMaximumPxPerSec],
          life: [visual.particleLifeMinimumSec, visual.particleLifeMaximumSec],
          size: [visual.particleSizeMinimumPx, visual.particleSizeMaximumPx],
          gravity: visual.particleGravityPxPerSecSquared,
          drag: visual.particleDragPct / 100,
          spawnRadius: hazard.radiusPx * visual.particleSpawnRadiusPct / 100,
        });
      }
      this.previousBossHazardPhases.set(hazard.id, hazard.phase);
    }
    for (const id of this.previousBossHazardPhases.keys()) {
      if (!seen.has(id)) this.previousBossHazardPhases.delete(id);
    }
  }

  private addShake(strength: number): void {
    if (!this.presentation.screenShake) return;
    this.cameraShakeStrength = Math.max(this.cameraShakeStrength, strength);
  }

  private updateCameraShake(
    deltaSeconds: number,
  ): CameraOffset {
    if (!this.presentation.screenShake) this.cameraShakeStrength = 0;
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

function hpBeforeChange(previous: BattleSnapshot["player"], current: BattleSnapshot["player"]): number {
  return previous.maxHp === current.maxHp
    ? previous.currentHp
    : Math.ceil(previous.currentHp / previous.maxHp * current.maxHp);
}

function createDamageText(): PooledDamageText {
  return {
    text: "",
    x: 0,
    y: 0,
    remainingSeconds: 0,
    lifetimeSeconds: 1,
    critical: false,
    color: RUIN.bone,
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
    ? RUIN.rotBright
    : snapshot.source === "reflection"
      ? RUIN.goldBright
      : snapshot.source === "self_destruct"
        ? RUIN.ember
        : RUIN.bone;
}

function enemySpriteId(enemy: BattleEnemySnapshot, facingLeft: boolean): WorldSpriteId {
  const base = enemy.kind === "boss"
    ? (enemy.boss?.phase === 2 ? "enemy-boss-awakened" : "enemy-boss")
    : enemy.kind === "elite"
      ? "enemy-elite"
      : enemy.typeId === "raider" ? "enemy-raider"
        : enemy.typeId === "bomber" ? "enemy-bomber"
          : enemy.typeId === "ranger" ? "enemy-ranger"
            : enemy.typeId === "charger" ? "enemy-charger"
              : "enemy-stalker";
  return (facingLeft ? `${base}-left` : base) as WorldSpriteId;
}

/** Per-type idle/walk motion: bob height and squash. */
function enemyMotion(
  typeId: string,
  kind: BattleEnemySnapshot["kind"],
  time: number,
): { readonly offsetY: number; readonly scaleX: number; readonly scaleY: number } {
  if (kind === "boss") return { offsetY: Math.sin(time * 1.4) * 2, scaleX: 1, scaleY: 1 + Math.sin(time * 1.4) * 0.015 };
  switch (typeId) {
    case "raider": {
      const flap = Math.sin(time * 16);
      return { offsetY: Math.sin(time * 5) * 3, scaleX: 1 + flap * 0.04, scaleY: 1 - flap * 0.12 };
    }
    case "charger":
      return { offsetY: -Math.abs(Math.sin(time * 4)) * 2, scaleX: 1, scaleY: 1 };
    case "bomber":
      return { offsetY: 0, scaleX: 1 + Math.sin(time * 3) * 0.04, scaleY: 1 - Math.sin(time * 3) * 0.04 };
    case "ranger":
      return { offsetY: Math.sin(time * 2) * 2.5, scaleX: 1, scaleY: 1 };
    default:
      return { offsetY: -Math.abs(Math.sin(time * 5)) * 2, scaleX: 1, scaleY: 1 + Math.sin(time * 5) * 0.03 };
  }
}

function hashPhase(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) | 0;
  return (hash >>> 0) % 628 / 100;
}

function taskProgress(task: NonNullable<BattleSnapshot["task"]>): number {
  if (task.currentHealth !== undefined && task.maxHealth !== undefined) {
    return task.maxHealth > 0 ? 1 - task.currentHealth / task.maxHealth : 0;
  }
  if (task.currentKills !== undefined && task.requiredKills !== undefined) {
    return clampRatio(task.currentKills, task.requiredKills);
  }
  return clampRatio(task.progress, task.requiredProgress);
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

function validateViewport(width: number, height: number): void {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new RangeError("Viewport dimensions must be positive finite numbers");
  }
}
