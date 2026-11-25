import type { CanvasSurface } from "../../platform/IPlatformAdapter";

export type OffscreenCanvasSurface = CanvasSurface;

export type CreateOffscreenCanvas = (
  width: number,
  height: number,
) => OffscreenCanvasSurface;

export type WorldSpriteId =
  | "player"
  | "enemy-stalker"
  | "enemy-raider"
  | "enemy-ranger"
  | "enemy-charger"
  | "enemy-elite"
  | "enemy-boss"
  | "hit-flash"
  | "weapon-missile"
  | "weapon-orb"
  | "weapon-pulse"
  | "weapon-meteor"
  | "weapon-sword"
  | "weapon-beam"
  | "enemy-projectile"
  | "plant"
  | "experience"
  | "experience-magnet"
  | "healing-orb"
  | "treasure"
  | "crystal";

type SpriteShape =
  | "circle"
  | "diamond"
  | "triangle"
  | "square"
  | "hexagon"
  | "flower"
  | "star";

interface SpriteDefinition {
  readonly id: WorldSpriteId;
  readonly color: string;
  readonly shape: SpriteShape;
}

const SPRITE_SIDE_PX = 128;
const SPRITE_CENTER_PX = SPRITE_SIDE_PX / 2;
const SPRITE_CORE_RADIUS_PX = 34;
const SPRITE_GLOW_BLUR_PX = 24;

const SPRITES: readonly SpriteDefinition[] = [
  { id: "player", color: "#42f5ff", shape: "hexagon" },
  { id: "enemy-stalker", color: "#f0448a", shape: "triangle" },
  { id: "enemy-raider", color: "#ff8b55", shape: "diamond" },
  { id: "enemy-ranger", color: "#e2ba54", shape: "square" },
  { id: "enemy-charger", color: "#ff334d", shape: "hexagon" },
  { id: "enemy-elite", color: "#e946ff", shape: "star" },
  { id: "enemy-boss", color: "#ff345d", shape: "hexagon" },
  { id: "hit-flash", color: "#ffffff", shape: "circle" },
  { id: "weapon-missile", color: "#ff60cf", shape: "diamond" },
  { id: "weapon-orb", color: "#63e8ff", shape: "circle" },
  { id: "weapon-pulse", color: "#bb5dff", shape: "circle" },
  { id: "weapon-meteor", color: "#ff8954", shape: "star" },
  { id: "weapon-sword", color: "#a5e9ff", shape: "triangle" },
  { id: "weapon-beam", color: "#f0fbff", shape: "diamond" },
  { id: "enemy-projectile", color: "#ff5979", shape: "circle" },
  { id: "plant", color: "#a4ff58", shape: "flower" },
  { id: "experience", color: "#56f5c8", shape: "diamond" },
  { id: "experience-magnet", color: "#5be5ff", shape: "star" },
  { id: "healing-orb", color: "#6aff85", shape: "circle" },
  { id: "treasure", color: "#ffd05a", shape: "square" },
  { id: "crystal", color: "#7c9bff", shape: "diamond" },
];

export class SpriteCache {
  private readonly sprites = new Map<WorldSpriteId, OffscreenCanvasSurface>();
  constructor(createOffscreenCanvas: CreateOffscreenCanvas) {
    for (const definition of SPRITES) {
      this.sprites.set(definition.id, createSprite(createOffscreenCanvas, definition));
    }
  }

  get size(): number {
    return this.sprites.size;
  }

  get(spriteId: WorldSpriteId): OffscreenCanvasSurface {
    const sprite = this.sprites.get(spriteId);
    if (!sprite) {
      throw new RangeError(`Unknown world sprite: ${spriteId}`);
    }
    return sprite;
  }
}

function createSprite(
  createOffscreenCanvas: CreateOffscreenCanvas,
  definition: SpriteDefinition,
): OffscreenCanvasSurface {
  const canvas = createOffscreenCanvas(SPRITE_SIDE_PX, SPRITE_SIDE_PX);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error(`Could not create a 2D context for sprite ${definition.id}`);
  }

  context.save();
  context.translate(SPRITE_CENTER_PX, SPRITE_CENTER_PX);
  const gradient = context.createRadialGradient(
    0,
    0,
    SPRITE_CORE_RADIUS_PX / 5,
    0,
    0,
    SPRITE_CORE_RADIUS_PX * 1.8,
  );
  gradient.addColorStop(0, "#ffffff");
  gradient.addColorStop(0.22, definition.color);
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");

  context.shadowColor = definition.color;
  context.shadowBlur = SPRITE_GLOW_BLUR_PX;
  context.fillStyle = gradient;
  context.strokeStyle = definition.color;
  context.lineWidth = 5;
  drawShape(context, definition.shape);
  context.fill();
  context.globalAlpha = 0.82;
  context.stroke();
  context.restore();
  return canvas;
}

function drawShape(context: CanvasRenderingContext2D, shape: SpriteShape): void {
  switch (shape) {
    case "circle":
      context.beginPath();
      context.arc(0, 0, SPRITE_CORE_RADIUS_PX, 0, Math.PI * 2);
      return;
    case "diamond":
      drawPolygon(context, [
        [0, -SPRITE_CORE_RADIUS_PX * 1.2],
        [SPRITE_CORE_RADIUS_PX * 0.78, 0],
        [0, SPRITE_CORE_RADIUS_PX * 1.2],
        [-SPRITE_CORE_RADIUS_PX * 0.78, 0],
      ]);
      return;
    case "triangle":
      drawPolygon(context, [
        [0, -SPRITE_CORE_RADIUS_PX * 1.2],
        [SPRITE_CORE_RADIUS_PX, SPRITE_CORE_RADIUS_PX * 0.9],
        [-SPRITE_CORE_RADIUS_PX, SPRITE_CORE_RADIUS_PX * 0.9],
      ]);
      return;
    case "square":
      drawPolygon(context, [
        [-SPRITE_CORE_RADIUS_PX * 0.8, -SPRITE_CORE_RADIUS_PX * 0.8],
        [SPRITE_CORE_RADIUS_PX * 0.8, -SPRITE_CORE_RADIUS_PX * 0.8],
        [SPRITE_CORE_RADIUS_PX * 0.8, SPRITE_CORE_RADIUS_PX * 0.8],
        [-SPRITE_CORE_RADIUS_PX * 0.8, SPRITE_CORE_RADIUS_PX * 0.8],
      ]);
      return;
    case "hexagon":
      drawRegularPolygon(context, 6, SPRITE_CORE_RADIUS_PX, Math.PI / 6);
      return;
    case "flower":
      context.beginPath();
      for (let petal = 0; petal < 8; petal += 1) {
        const angle = (Math.PI * 2 * petal) / 8;
        const petalX = Math.cos(angle) * SPRITE_CORE_RADIUS_PX * 0.55;
        const petalY = Math.sin(angle) * SPRITE_CORE_RADIUS_PX * 0.55;
        const petalRadius = SPRITE_CORE_RADIUS_PX * 0.48;
        context.moveTo(petalX + petalRadius, petalY);
        context.arc(
          petalX,
          petalY,
          petalRadius,
          0,
          Math.PI * 2,
        );
      }
      context.moveTo(SPRITE_CORE_RADIUS_PX * 0.38, 0);
      context.arc(0, 0, SPRITE_CORE_RADIUS_PX * 0.38, 0, Math.PI * 2);
      return;
    case "star":
      drawStar(context);
  }
}

function drawRegularPolygon(
  context: CanvasRenderingContext2D,
  sideCount: number,
  radius: number,
  startAngle: number,
): void {
  const points = Array.from({ length: sideCount }, (_, index) => {
    const angle = startAngle + Math.PI * 2 * index / sideCount;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  });
  drawPolygon(context, points);
}

function drawStar(context: CanvasRenderingContext2D): void {
  const points = Array.from({ length: 10 }, (_, index) => {
    const angle = -Math.PI / 2 + Math.PI * index / 5;
    const radius = index % 2 === 0
      ? SPRITE_CORE_RADIUS_PX
      : SPRITE_CORE_RADIUS_PX * 0.48;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  });
  drawPolygon(context, points);
}

function drawPolygon(
  context: CanvasRenderingContext2D,
  points: readonly (readonly [number, number])[],
): void {
  context.beginPath();
  const firstPoint = points[0];
  if (!firstPoint) {
    return;
  }
  context.moveTo(firstPoint[0], firstPoint[1]);
  for (const point of points.slice(1)) {
    context.lineTo(point[0], point[1]);
  }
  context.closePath();
}
