import type { CanvasSurface } from "../../platform/IPlatformAdapter";
import { waves, weapons as weaponsConfig } from "../../config";
import { SeededRng } from "../../core/engine";

export type OffscreenCanvasSurface = CanvasSurface;

export type CreateOffscreenCanvas = (
  width: number,
  height: number,
) => OffscreenCanvasSurface;

export type WorldSpriteId =
  | "player"
  | "enemy-stalker"
  | "enemy-raider"
  | "enemy-bomber"
  | "enemy-ranger"
  | "enemy-charger"
  | "enemy-elite"
  | "enemy-boss"
  | "hit-flash"
  | "weapon-missile"
  | "weapon-fireball"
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
  | "crystal"
  | MatteTerrainSprite
  | "terrain";
type MatteTerrainSprite = "ruined_wall" | "deadwood" | "rubble" | "tombstone" | "fissure";
const MATTE_TERRAIN_SPRITES: readonly MatteTerrainSprite[] = ["ruined_wall", "deadwood", "rubble", "tombstone", "fissure"];

type SpriteShape =
  | "circle"
  | "diamond"
  | "triangle"
  | "square"
  | "hexagon"
  | "flower"
  | "star"
  | "wizard"
  | "imp"
  | "bat"
  | "eye"
  | "brute"
  | "bomber"
  | "ghost"
  | "demon"
  | "missile"
  | "fireball"
  | "orb"
  | "pulse"
  | "meteor"
  | "sword"
  | "beam"
  | "plant"
  | "crystal"
  | "magnet"
  | "heart"
  | "chest"
  | "rune";

interface SpriteDefinition {
  readonly id: WorldSpriteId;
  readonly color: string;
  readonly shape: SpriteShape;
  readonly detailColor?: string;
}

const SPRITE_SIDE_PX = 128;
const SPRITE_CENTER_PX = SPRITE_SIDE_PX / 2;
const SPRITE_CORE_RADIUS_PX = 34;
const SPRITE_GLOW_BLUR_PX = 24;
const FIREBALL_VISUAL = weaponsConfig.weapons.find(({ id }) => id === "w_fireball")!.fireballVisual!;

const SPRITES: readonly SpriteDefinition[] = [
  { id: "player", color: "#42f5ff", shape: "wizard" },
  { id: "enemy-stalker", color: "#f0448a", shape: "imp" },
  { id: "enemy-raider", color: "#ff8b55", shape: "bat" },
  { id: "enemy-ranger", color: "#e2ba54", shape: "eye" },
  { id: "enemy-bomber", color: "#ff673b", shape: "bomber" },
  { id: "enemy-charger", color: "#ff334d", shape: "brute" },
  { id: "enemy-elite", color: "#e946ff", shape: "ghost" },
  { id: "enemy-boss", color: "#ff345d", shape: "demon" },
  { id: "hit-flash", color: "#ffffff", shape: "circle" },
  { id: "weapon-missile", color: "#ff60cf", shape: "missile" },
  {
    id: "weapon-fireball",
    color: FIREBALL_VISUAL.spriteColor,
    shape: "fireball",
    detailColor: FIREBALL_VISUAL.spriteDetailColor,
  },
  { id: "weapon-pulse", color: "#bb5dff", shape: "pulse" },
  { id: "weapon-meteor", color: "#ff8954", shape: "meteor" },
  { id: "weapon-sword", color: "#a5e9ff", shape: "sword" },
  { id: "weapon-beam", color: "#f0fbff", shape: "beam" },
  { id: "enemy-projectile", color: "#ff5979", shape: "orb" },
  { id: "plant", color: "#a4ff58", shape: "plant" },
  { id: "experience", color: "#56f5c8", shape: "crystal" },
  { id: "experience-magnet", color: "#5be5ff", shape: "magnet" },
  { id: "healing-orb", color: "#6aff85", shape: "heart" },
  { id: "treasure", color: "#ffd05a", shape: "chest" },
  { id: "crystal", color: "#7c9bff", shape: "rune" },
];

export class SpriteCache {
  private readonly sprites = new Map<WorldSpriteId, OffscreenCanvasSurface>();
  constructor(createOffscreenCanvas: CreateOffscreenCanvas) {
    for (const definition of SPRITES) {
      this.sprites.set(definition.id, createSprite(createOffscreenCanvas, definition));
    }
    for (const id of MATTE_TERRAIN_SPRITES) this.sprites.set(id, createMatteTerrainSprite(createOffscreenCanvas, id));
    this.sprites.set("terrain", createTerrainTile(createOffscreenCanvas));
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
  {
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
  }
  context.strokeStyle = definition.color;
  context.lineWidth = 5;
  drawShape(context, definition.shape);
  context.fill();
  context.globalAlpha = 0.82;
  context.stroke();
  context.shadowBlur = 0;
  drawSpriteDetails(context, definition.shape, definition.color, definition.detailColor);
  context.restore();
  return canvas;
}

function createMatteTerrainSprite(createOffscreenCanvas: CreateOffscreenCanvas, id: MatteTerrainSprite): OffscreenCanvasSurface {
  const canvas = createOffscreenCanvas(SPRITE_SIDE_PX, SPRITE_SIDE_PX);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create a 2D context for terrain " + id);
  context.save(); context.translate(SPRITE_CENTER_PX, SPRITE_CENTER_PX);
  context.fillStyle = id === "ruined_wall" ? "#29252a" : "#201e23"; context.strokeStyle = "#100f13"; context.lineWidth = 5;
  if (id === "ruined_wall") {
    drawPolygon(context, [[-54, -24], [-38, -48], [-9, -43], [5, -51], [37, -42], [53, -19], [46, 23], [25, 36], [8, 26], [-11, 43], [-38, 31], [-52, 7]]); context.fill(); context.stroke();
    context.strokeStyle = "#40393d"; context.lineWidth = 2;
    for (const y of [-20, 4, 25]) { context.beginPath(); context.moveTo(-43, y); context.lineTo(41, y - 2); context.stroke(); }
  } else if (id === "deadwood") {
    context.strokeStyle = "#171519"; context.lineWidth = 12; context.beginPath();
    context.moveTo(-48, 48); context.lineTo(-15, 10); context.lineTo(-22, -24); context.lineTo(-5, -52);
    context.moveTo(-18, 14); context.lineTo(-47, -12); context.moveTo(-20, -10); context.lineTo(12, -36); context.lineTo(36, -48);
    context.moveTo(-16, 20); context.lineTo(23, 7); context.lineTo(48, -12); context.stroke();
  } else if (id === "tombstone") {
    drawPolygon(context, [[-29, 43], [-29, -14], [-21, -34], [-5, -44], [13, -41], [28, -23], [28, 43]]); context.fill(); context.stroke();
    context.strokeStyle = "#564e50"; context.lineWidth = 3; context.beginPath(); context.moveTo(0, -25); context.lineTo(0, 20); context.moveTo(-13, -9); context.lineTo(13, -9); context.stroke();
  } else if (id === "fissure") {
    context.strokeStyle = "#131116"; context.lineWidth = 9; context.beginPath(); context.moveTo(-49, -17); context.lineTo(-10, -5); context.lineTo(3, 4); context.lineTo(48, -13); context.moveTo(-1, 3); context.lineTo(-19, 39); context.moveTo(7, 3); context.lineTo(29, 29); context.stroke();
  } else {
    drawPolygon(context, [[-39, -23], [-21, -42], [1, -30], [35, -37], [48, -8], [27, 1], [39, 28], [6, 37], [-8, 14], [-33, 29], [-49, 2]]); context.fill(); context.stroke();
  }
  context.restore(); return canvas;
}
function createTerrainTile(
  createOffscreenCanvas: CreateOffscreenCanvas,
): OffscreenCanvasSurface {
  const config = waves.simulation.arenaVisuals.terrain;
  const tile = createOffscreenCanvas(config.tileSizePx, config.tileSizePx);
  const context = tile.getContext("2d");
  if (!context) throw new Error("Could not create a 2D context for the arena terrain");

  context.save();
  const random = new SeededRng(config.patternSeed);
  const tileSize = config.tileSizePx;
  const slabSize = tileSize / config.slabsPerAxis;
  context.fillStyle = config.baseColor;
  context.fillRect(0, 0, tileSize, tileSize);
  for (let row = 0; row < config.slabsPerAxis; row += 1) {
    for (let column = 0; column < config.slabsPerAxis; column += 1) {
      const left = column * slabSize + config.slabInsetPx;
      const top = row * slabSize + config.slabInsetPx;
      const right = (column + 1) * slabSize - config.slabInsetPx;
      const bottom = (row + 1) * slabSize - config.slabInsetPx;
      const variation = config.slabEdgeVariationPx;
      context.beginPath();
      context.moveTo(left + random.nextFloat() * variation, top);
      context.lineTo(right - random.nextFloat() * variation, top + random.nextFloat() * variation);
      context.lineTo(right, bottom - random.nextFloat() * variation);
      context.lineTo(left + random.nextFloat() * variation, bottom);
      context.closePath();
      context.fillStyle = config.stoneColor;
      context.fill();
      context.globalAlpha = config.slabShadeAlphaPct / 100;
      context.fillStyle = config.seamColor;
      context.fillRect(left, top, right - left, config.seamWidthPx);
      context.globalAlpha = 1;
    }
  }

  for (let index = 0; index < config.gravelCount; index += 1) {
    const radius = random.nextInt(config.gravelRadiusPx.minimum, config.gravelRadiusPx.maximum + 1);
    const x = radius + random.nextFloat() * (tileSize - radius * 2);
    const y = radius + random.nextFloat() * (tileSize - radius * 2);
    context.globalAlpha = config.gravelAlphaPct / 100;
    context.fillStyle = config.gravelColor;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }

  context.globalAlpha = 1;
  context.strokeStyle = config.crackColor;
  context.lineWidth = config.crackWidthPx;
  const crackMargin = config.crackLengthPx.maximum;
  for (let index = 0; index < config.crackCount; index += 1) {
    const startX = crackMargin + random.nextFloat() * (tileSize - crackMargin * 2);
    const startY = crackMargin + random.nextFloat() * (tileSize - crackMargin * 2);
    const length = random.nextInt(config.crackLengthPx.minimum, config.crackLengthPx.maximum + 1);
    context.beginPath();
    context.moveTo(startX, startY);
    context.lineTo(startX + length * 0.45, startY + random.nextFloat() * length * 0.35);
    context.lineTo(startX + length, startY + random.nextFloat() * length * 0.55);
    context.stroke();
  }

  context.fillStyle = config.mossColor;
  for (let index = 0; index < config.mossPatchCount; index += 1) {
    const radius = random.nextInt(config.mossRadiusPx.minimum, config.mossRadiusPx.maximum + 1);
    const x = radius + random.nextFloat() * (tileSize - radius * 2);
    const y = radius + random.nextFloat() * (tileSize - radius * 2);
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
  return tile;
}

function drawShape(context: CanvasRenderingContext2D, shape: SpriteShape): void {
  switch (shape) {
    case "wizard":
      drawPolygon(context, [[-32, -8], [-24, -31], [-9, -22], [0, -55], [11, -23], [27, -8], [23, 30], [0, 43], [-24, 27]]);
      return;
    case "imp":
      drawPolygon(context, [[-34, -13], [-48, -48], [-14, -31], [0, -26], [15, -33], [48, -48], [34, -10], [28, 22], [0, 39], [-28, 22]]);
      return;
    case "bat":
      drawPolygon(context, [[-42, -5], [-59, -36], [-32, -22], [-16, -43], [-7, -18], [0, -10], [9, -20], [24, -43], [33, -20], [58, -36], [43, 8], [18, 28], [0, 15], [-19, 29]]);
      return;
    case "eye":
      drawPolygon(context, [[-43, 0], [-24, -22], [0, -31], [25, -20], [43, 0], [24, 21], [0, 30], [-25, 21]]);
      return;
    case "brute":
      drawPolygon(context, [[-32, -17], [-52, -43], [-18, -34], [0, -32], [21, -39], [51, -46], [35, -14], [39, 26], [0, 42], [-39, 26]]);
      return;
    case "ghost":
      drawPolygon(context, [[-31, 25], [-35, -9], [-26, -34], [-4, -45], [18, -38], [34, -15], [29, 22], [14, 34], [2, 23], [-10, 37], [-22, 25]]);
      return;
    case "demon":
      drawRegularPolygon(context, 10, 49, -Math.PI / 2);
      return;
    case "missile":
      drawPolygon(context, [[0, -49], [15, -8], [8, 33], [0, 43], [-8, 33], [-15, -8]]);
      return;
    case "fireball":
      drawPolygon(context, [[0, -51], [20, -28], [35, -12], [30, 12], [18, 34], [0, 45], [-18, 34], [-31, 13], [-36, -8], [-19, -5], [-20, -27]]);
      return;
    case "orb":
      drawRegularPolygon(context, 8, 35, Math.PI / 8);
      return;
    case "pulse":
      drawRegularPolygon(context, 8, 36, Math.PI / 8);
      return;
    case "meteor":
      drawPolygon(context, [[0, -48], [13, -23], [35, -18], [20, 0], [27, 27], [2, 19], [-20, 38], [-22, 10], [-40, -8], [-17, -20]]);
      return;
    case "sword":
      drawPolygon(context, [[0, -52], [12, -13], [9, 18], [0, 43], [-9, 18], [-12, -13]]);
      return;
    case "beam":
      drawPolygon(context, [[-7, -50], [7, -50], [11, 33], [0, 47], [-11, 33]]);
      return;
    case "plant":
      drawFlowerSilhouette(context);
      return;
    case "crystal":
    case "rune":
      drawPolygon(context, [[0, -48], [32, -12], [23, 34], [0, 45], [-24, 30], [-34, -12]]);
      return;
    case "magnet":
      drawPolygon(context, [[-32, -35], [-15, -35], [-15, 12], [-9, 24], [9, 24], [15, 12], [15, -35], [32, -35], [32, 15], [21, 38], [-19, 38], [-32, 15]]);
      return;
    case "heart":
      drawPolygon(context, [[0, 37], [-42, 0], [-39, -22], [-20, -34], [0, -20], [20, -34], [39, -22], [42, 0]]);
      return;
    case "chest":
      drawPolygon(context, [[-39, -24], [39, -24], [36, 28], [-36, 28]]);
      return;
    case "bomber":
      drawPolygon(context, [[-36, 36], [-45, 8], [-33, -20], [-30, -45], [-10, -27], [8, -35], [29, -48], [29, -19], [43, 4], [33, 34], [14, 23], [0, 42], [-15, 24]]);
      return;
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

function drawFlowerSilhouette(context: CanvasRenderingContext2D): void {
  context.beginPath();
  context.moveTo(0, 36);
  context.lineTo(-13, 5);
  context.lineTo(-7, -13);
  context.lineTo(0, -31);
  context.lineTo(7, -13);
  context.lineTo(13, 5);
  context.closePath();
}

function drawSpriteDetails(
  context: CanvasRenderingContext2D,
  shape: SpriteShape,
  color: string,
  detailColor?: string,
): void {
  context.save();
  context.lineWidth = 3;
  context.strokeStyle = "#d6f8ff";
  context.fillStyle = "#101322";
  switch (shape) {
    case "wizard":
      drawPolygon(context, [[-36, -15], [-21, -16], [0, -54], [22, -16], [37, -15], [26, -7], [-28, -7]]);
      context.fill();
      context.stroke();
      context.beginPath();
      context.moveTo(-26, 9);
      context.lineTo(24, 9);
      context.lineTo(19, 30);
      context.lineTo(0, 40);
      context.lineTo(-21, 28);
      context.closePath();
      context.fill();
      context.stroke();
      context.fillStyle = "#8bf7ff";
      context.beginPath();
      context.arc(-11, 1, 4, 0, Math.PI * 2);
      context.arc(11, 1, 4, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = "#eaffff";
      context.beginPath();
      context.arc(0, 20, 7, 0, Math.PI * 2);
      context.stroke();
      break;
    case "fireball":
      context.fillStyle = FIREBALL_VISUAL.spriteCoreColor;
      drawPolygon(context, [[0, -33], [12, -10], [18, 7], [10, 26], [0, 32], [-10, 23], [-16, 5], [-8, -9]]);
      context.fill();
      context.strokeStyle = detailColor ?? color;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(-25, 10);
      context.lineTo(-39, 28);
      context.moveTo(25, 10);
      context.lineTo(38, 27);
      context.stroke();
      break;
    case "imp":
      drawHorns(context);
      drawEyes(context, color);
      break;
    case "bat":
      drawPolygon(context, [[-29, -3], [-15, -22], [-7, -7], [0, 5], [9, -8], [17, -22], [29, -2], [16, 22], [0, 13], [-17, 22]]);
      context.stroke();
      break;
    case "eye":
      context.beginPath();
      context.arc(0, 0, 17, 0, Math.PI * 2);
      context.fillStyle = "#ec476f";
      context.fill();
      context.stroke();
      context.beginPath();
      context.arc(0, 0, 6, 0, Math.PI * 2);
      context.fillStyle = "#fff2a8";
      context.fill();
      context.beginPath();
      context.arc(0, 0, 2, 0, Math.PI * 2);
      context.fillStyle = "#190f25";
      context.fill();
      context.strokeStyle = color;
      for (let rune = 0; rune < 4; rune += 1) {
        const y = -23 + rune * 15;
        context.beginPath();
        context.moveTo(-31, y);
        context.lineTo(-24, y);
        context.moveTo(24, y);
        context.lineTo(31, y);
        context.stroke();
      }
      break;
    case "brute":
      drawHorns(context);
      drawPolygon(context, [[-23, -9], [-2, -16], [22, -8], [22, 22], [-22, 22]]);
      context.fill();
      context.stroke();
      break;
    case "ghost":
      drawRegularPolygon(context, 6, 16, 0);
      context.strokeStyle = "#fff0ff";
      context.beginPath();
      context.arc(0, -39, 9, 0, Math.PI * 2);
      context.stroke();
      drawEyes(context, color);
      break;
    case "demon":
      drawHorns(context);
      context.strokeStyle = "#ff8595";
      context.lineWidth = 6;
      context.beginPath();
      context.moveTo(-18, -10);
      context.lineTo(-8, -13);
      context.moveTo(8, -13);
      context.lineTo(18, -10);
      context.stroke();
      context.fillStyle = "#fff1d6";
      context.beginPath();
      context.arc(-13, -11, 4, 0, Math.PI * 2);
      context.arc(13, -11, 4, 0, Math.PI * 2);
      context.fill();
      break;
    case "plant":
      context.strokeStyle = "#73e84b";
      context.lineWidth = 5;
      context.beginPath();
      context.moveTo(0, 33);
      context.lineTo(0, -2);
      context.moveTo(0, 18);
      context.lineTo(-25, -7);
      context.moveTo(0, 18);
      context.lineTo(25, -7);
      context.stroke();
      context.strokeStyle = "#10251a";
      context.lineWidth = 5;
      context.beginPath();
      context.moveTo(-15, 2);
      context.lineTo(-7, -7);
      context.lineTo(0, 3);
      context.lineTo(7, -7);
      context.lineTo(15, 2);
      context.stroke();
      break;
    case "crystal":
    case "rune":
      context.strokeStyle = "#f0fbff";
      context.beginPath();
      context.moveTo(0, -35);
      context.lineTo(8, -4);
      context.lineTo(-8, 5);
      context.lineTo(0, 35);
      context.stroke();
      context.beginPath();
      context.moveTo(-23, -10);
      context.lineTo(0, -2);
      context.lineTo(23, -10);
      context.stroke();
      break;
    case "magnet":
      context.strokeStyle = "#f3feff";
      context.beginPath();
      context.moveTo(-22, -24);
      context.lineTo(-22, 12);
      context.lineTo(-12, 29);
      context.lineTo(12, 29);
      context.lineTo(22, 12);
      context.lineTo(22, -24);
      context.stroke();
      context.strokeStyle = "#ff6d8d";
      context.lineWidth = 6;
      context.beginPath();
      context.moveTo(-22, -24);
      context.lineTo(-22, -6);
      context.moveTo(22, -24);
      context.lineTo(22, -6);
      context.stroke();
      break;
    case "heart":
      context.fillStyle = "#fff4f4";
      context.fillRect(-5, -18, 10, 35);
      context.fillRect(-18, -5, 36, 10);
      break;
    case "bomber":
      drawPolygon(context, [[-30, -11], [-13, -24], [0, -14], [14, -25], [30, -10], [23, 20], [0, 34], [-22, 21]]);
      context.fillStyle = "#20273c";
      context.fill();
      context.strokeStyle = "#ff9460";
      context.lineWidth = 4;
      context.stroke();
      context.strokeStyle = "#ffe19c";
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(0, -6);
      context.lineTo(0, 28);
      context.moveTo(-13, 4);
      context.lineTo(13, 17);
      context.moveTo(13, 4);
      context.lineTo(-13, 17);
      context.stroke();
      context.fillStyle = "#562032";
      drawPolygon(context, [[-30, -24], [0, -7], [0, 32], [-30, 14]]);
      context.fill();
      context.strokeStyle = "#ff5644";
      context.stroke();
      context.fillStyle = "#74283a";
      drawPolygon(context, [[30, -24], [0, -7], [0, 32], [30, 14]]);
      context.fill();
      context.strokeStyle = "#ff9c38";
      context.stroke();
      break;
    case "chest":
      context.strokeStyle = "#fff0a3";
      context.lineWidth = 5;
      context.beginPath();
      context.moveTo(-37, -3);
      context.lineTo(37, -3);
      context.stroke();
      context.fillStyle = "#fff1a8";
      context.fillRect(-5, -21, 10, 24);
      break;
    case "pulse":
      context.strokeStyle = "#edc8ff";
      context.beginPath();
      context.arc(0, 0, 23, 0, Math.PI * 2);
      context.stroke();
      break;
    case "orb":
      context.strokeStyle = "#d6fbff";
      context.beginPath();
      context.arc(0, 0, 24, 0, Math.PI * 2);
      context.stroke();
      break;
    default:
      context.strokeStyle = "#f4fbff";
      context.beginPath();
      context.moveTo(-20, -18);
      context.lineTo(20, 18);
      context.moveTo(20, -18);
      context.lineTo(-20, 18);
      context.stroke();
  }
  context.restore();
}

function drawHorns(context: CanvasRenderingContext2D): void {
  drawPolygon(context, [[-23, -23], [-39, -43], [-12, -32], [12, -32], [39, -43], [23, -21]]);
  context.stroke();
}

function drawEyes(context: CanvasRenderingContext2D, color: string): void {
  context.fillStyle = "#fff0a6";
  context.beginPath();
  context.arc(-12, -4, 5, 0, Math.PI * 2);
  context.arc(12, -4, 5, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = color;
  context.beginPath();
  context.arc(-12, -4, 2, 0, Math.PI * 2);
  context.arc(12, -4, 2, 0, Math.PI * 2);
  context.fill();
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
