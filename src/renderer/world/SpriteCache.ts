import type { CanvasSurface } from "../../platform/IPlatformAdapter";
import { waves } from "../../config";
import { SeededRng } from "../../core/engine";
import { RUIN } from "../theme/RuinTheme";

export type OffscreenCanvasSurface = CanvasSurface;

export type CreateOffscreenCanvas = (
  width: number,
  height: number,
) => OffscreenCanvasSurface;

type CharacterSprite =
  | "player"
  | "enemy-stalker"
  | "enemy-raider"
  | "enemy-bomber"
  | "enemy-ranger"
  | "enemy-charger"
  | "enemy-elite"
  | "enemy-boss"
  | "enemy-boss-awakened";

type MatteTerrainSprite = "ruined_wall" | "deadwood" | "rubble" | "tombstone" | "fissure";

export type SparkColor = "ember" | "curse" | "blood" | "soul" | "bone" | "rot" | "ash";

export type WorldSpriteId =
  | CharacterSprite
  | `${CharacterSprite}-left`
  | "hit-flash"
  | "shadow"
  | "weapon-missile"
  | "weapon-missile-awakened"
  | "weapon-fireball"
  | "weapon-fireball-awakened"
  | "weapon-meteor"
  | "weapon-meteor-awakened"
  | "weapon-pulse"
  | "weapon-sword"
  | "weapon-beam"
  | "enemy-projectile"
  | "boss-projectile"
  | "plant"
  | "experience"
  | "experience-magnet"
  | "healing-orb"
  | "treasure"
  | "crystal"
  | "nest-gate"
  | "altar-ring"
  | "light-vignette"
  | "light-warm"
  | `spark-${SparkColor}`
  | MatteTerrainSprite
  | "terrain";

const BASE = 128;
const CHARACTER_SPRITES: readonly CharacterSprite[] = [
  "player",
  "enemy-stalker",
  "enemy-raider",
  "enemy-bomber",
  "enemy-ranger",
  "enemy-charger",
  "enemy-elite",
  "enemy-boss",
  "enemy-boss-awakened",
];
const CHARACTER_SIZES: Partial<Record<CharacterSprite, number>> = {
  "enemy-elite": 160,
  "enemy-boss": 256,
  "enemy-boss-awakened": 256,
};
const SPARK_COLORS: Readonly<Record<SparkColor, string>> = {
  ember: RUIN.ember,
  curse: RUIN.curseBright,
  blood: RUIN.bloodBright,
  soul: RUIN.soul,
  bone: RUIN.bone,
  rot: RUIN.rotBright,
  ash: "#6A5E55",
};
const MATTE_TERRAIN_SPRITES: readonly MatteTerrainSprite[] = ["ruined_wall", "deadwood", "rubble", "tombstone", "fissure"];

type Painter = (context: CanvasRenderingContext2D) => void;
type Point = readonly [number, number];

/**
 * Pre-renders every world sprite once at start-up. Glow uses `shadowBlur` here, on offscreen
 * canvases only; the main loop just blits these images.
 */
export class SpriteCache {
  private readonly sprites = new Map<WorldSpriteId, OffscreenCanvasSurface>();

  constructor(createOffscreenCanvas: CreateOffscreenCanvas) {
    const make = (id: WorldSpriteId, size: number, painter: Painter): OffscreenCanvasSurface => {
      const canvas = paint(createOffscreenCanvas, size, size, painter);
      this.sprites.set(id, canvas);
      return canvas;
    };
    for (const id of CHARACTER_SPRITES) {
      const size = CHARACTER_SIZES[id] ?? BASE;
      const source = make(id, size, CHARACTER_PAINTERS[id]);
      this.sprites.set(`${id}-left`, mirror(createOffscreenCanvas, source, size));
    }
    make("hit-flash", BASE, paintHitFlash);
    make("shadow", 64, paintShadow);
    make("weapon-missile", BASE, (context) => paintShard(context, RUIN.curseBright, "#2A1F3D"));
    make("weapon-missile-awakened", BASE, (context) => paintShard(context, "#FFF3D0", RUIN.goldBright));
    make("weapon-fireball", BASE, (context) => paintFireball(context, false));
    make("weapon-fireball-awakened", BASE, (context) => paintFireball(context, true));
    make("weapon-meteor", BASE, (context) => paintMeteor(context, false));
    make("weapon-meteor-awakened", BASE, (context) => paintMeteor(context, true));
    make("weapon-pulse", BASE, (context) => paintGlow(context, RUIN.gold, 0.55));
    make("weapon-sword", BASE, (context) => paintGlow(context, RUIN.bone, 0.5));
    make("weapon-beam", BASE, (context) => paintGlow(context, RUIN.curseBright, 0.7));
    make("enemy-projectile", 64, (context) => paintOrb(context, RUIN.curseBright, "#1B1028"));
    make("boss-projectile", 64, (context) => paintOrb(context, RUIN.bloodBright, "#2A0808"));
    make("plant", BASE, paintPlant);
    make("experience", 64, paintSoulShard);
    make("experience-magnet", 64, paintRuneStone);
    make("healing-orb", 64, paintBloodVial);
    make("treasure", BASE, paintChest);
    make("crystal", BASE, paintCrystal);
    make("nest-gate", BASE, paintNestGate);
    make("altar-ring", 256, paintAltarRing);
    this.sprites.set("light-vignette", paint(createOffscreenCanvas, 256, 144, paintVignette));
    make("light-warm", BASE, paintWarmLight);
    for (const [color, value] of Object.entries(SPARK_COLORS) as [SparkColor, string][]) {
      make(`spark-${color}`, 32, (context) => paintSpark(context, value, color === "ash"));
    }
    for (const id of MATTE_TERRAIN_SPRITES) make(id, BASE, MATTE_PAINTERS[id]);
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

function paint(
  createOffscreenCanvas: CreateOffscreenCanvas,
  width: number,
  height: number,
  painter: Painter,
): OffscreenCanvasSurface {
  const canvas = createOffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create a 2D context for a world sprite");
  context.save();
  context.translate(width / 2, height / 2);
  context.scale(Math.min(width, height) / BASE, Math.min(width, height) / BASE);
  painter(context);
  context.restore();
  return canvas;
}

function mirror(
  createOffscreenCanvas: CreateOffscreenCanvas,
  source: OffscreenCanvasSurface,
  size: number,
): OffscreenCanvasSurface {
  const canvas = createOffscreenCanvas(size, size);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create a 2D context for a mirrored sprite");
  context.save();
  context.translate(size, 0);
  context.scale(-1, 1);
  context.drawImage(source as CanvasImageSource, 0, 0);
  context.restore();
  return canvas;
}

function polygon(context: CanvasRenderingContext2D, points: readonly Point[]): void {
  context.beginPath();
  points.forEach(([x, y], index) => {
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
}

function circle(context: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
}

function linear(
  context: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: readonly (readonly [number, string])[],
): CanvasGradient {
  const gradient = context.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function radial(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  inner: number,
  outer: number,
  stops: readonly (readonly [number, string])[],
): CanvasGradient {
  const gradient = context.createRadialGradient(x, y, inner, x, y, outer);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

/** Fills the current path with a soft colored halo, then the body without blur. */
function fillWithGlow(
  context: CanvasRenderingContext2D,
  fill: string | CanvasGradient,
  glow: string,
  blur: number,
): void {
  context.save();
  context.shadowColor = glow;
  context.shadowBlur = blur;
  context.fillStyle = fill;
  context.fill();
  context.restore();
  context.fillStyle = fill;
  context.fill();
}

function glowDot(context: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, blur = 8): void {
  context.save();
  context.shadowColor = color;
  context.shadowBlur = blur;
  context.fillStyle = color;
  circle(context, x, y, radius);
  context.fill();
  context.restore();
}

function outline(context: CanvasRenderingContext2D, color: string, width: number): void {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.lineJoin = "round";
  context.stroke();
}

// ——— Characters (facing right; mirrored copies are generated automatically) ———

function paintPlayer(context: CanvasRenderingContext2D): void {
  // Lantern light first so the figure sits inside it.
  context.fillStyle = radial(context, 30, 10, 2, 40, [
    [0, "rgba(255, 210, 122, 0.55)"],
    [0.45, "rgba(242, 169, 59, 0.18)"],
    [1, "rgba(242, 169, 59, 0)"],
  ]);
  circle(context, 30, 10, 40);
  context.fill();
  // Cloak with a tattered hem.
  polygon(context, [
    [0, -50], [12, -44], [19, -30], [21, -16], [27, 4], [31, 26], [34, 44],
    [24, 39], [17, 46], [8, 40], [-1, 47], [-10, 40], [-19, 46], [-26, 38], [-33, 43],
    [-28, 22], [-25, 2], [-21, -16], [-17, -32], [-10, -45],
  ]);
  context.fillStyle = linear(context, 0, -50, 0, 46, [[0, "#3A302A"], [0.55, "#221B17"], [1, "#120E0C"]]);
  context.fill();
  outline(context, RUIN.bone, 3);
  // Inner cloak fold lines.
  context.strokeStyle = "rgba(233, 220, 194, 0.35)";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(-4, -14);
  context.lineTo(-10, 38);
  context.moveTo(8, -12);
  context.lineTo(12, 36);
  context.stroke();
  // Hood opening and ember eyes.
  context.fillStyle = "#070505";
  context.beginPath();
  context.ellipse(6, -28, 10, 12, 0.15, 0, Math.PI * 2);
  context.fill();
  glowDot(context, 3, -29, 2.4, RUIN.emberHot, 6);
  glowDot(context, 11, -28, 2.4, RUIN.emberHot, 6);
  // Arm and lantern.
  context.strokeStyle = "#CDBFA4";
  context.lineWidth = 4;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(16, -10);
  context.lineTo(29, 2);
  context.stroke();
  context.strokeStyle = "#8A7B66";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(30, 2);
  context.lineTo(30, 7);
  context.stroke();
  context.fillStyle = "#2A2320";
  context.fillRect(25, 7, 10, 13);
  context.strokeStyle = RUIN.gold;
  context.lineWidth = 1.6;
  context.strokeRect(25, 7, 10, 13);
  glowDot(context, 30, 13.5, 3.6, RUIN.emberHot, 14);
}

function paintStalker(context: CanvasRenderingContext2D): void {
  polygon(context, [
    [-22, 42], [-16, 18], [-24, 0], [-18, -18], [-4, -30], [12, -32], [26, -22], [30, -8],
    [22, 0], [26, 16], [34, 30], [28, 34], [16, 18], [8, 22], [10, 42], [0, 42], [-2, 26], [-10, 26], [-10, 42],
  ]);
  context.fillStyle = linear(context, 0, -32, 0, 42, [[0, "#7A8A4A"], [0.5, RUIN.rot], [1, "#2E361C"]]);
  context.fill();
  outline(context, "#141808", 3);
  // Ribs.
  context.strokeStyle = "rgba(233, 220, 194, 0.45)";
  context.lineWidth = 2;
  context.beginPath();
  for (const y of [-10, -2, 6]) {
    context.moveTo(-12, y);
    context.quadraticCurveTo(0, y + 4, 10, y);
  }
  context.stroke();
  // Claws.
  context.strokeStyle = RUIN.bone;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(30, 30);
  context.lineTo(38, 36);
  context.moveTo(28, 33);
  context.lineTo(34, 40);
  context.stroke();
  glowDot(context, 16, -22, 3, RUIN.ember, 8);
  glowDot(context, 24, -20, 2.6, RUIN.ember, 8);
}

function paintRaider(context: CanvasRenderingContext2D): void {
  // Wing membranes.
  for (const side of [-1, 1]) {
    polygon(context, [
      [side * 6, -6], [side * 22, -30], [side * 40, -36], [side * 58, -22], [side * 50, -10],
      [side * 52, 4], [side * 40, 0], [side * 34, 12], [side * 22, 4], [side * 12, 12],
    ]);
    context.fillStyle = linear(context, 0, -36, 0, 12, [[0, RUIN.bloodBright], [1, "#4A0D0D"]]);
    context.fill();
    outline(context, "#1A0505", 2.5);
    context.strokeStyle = "rgba(233, 220, 194, 0.35)";
    context.lineWidth = 1.2;
    context.beginPath();
    context.moveTo(side * 8, -4);
    context.lineTo(side * 40, -34);
    context.moveTo(side * 10, 0);
    context.lineTo(side * 50, -10);
    context.stroke();
  }
  // Body.
  context.beginPath();
  context.ellipse(0, 4, 13, 18, 0, 0, Math.PI * 2);
  context.fillStyle = linear(context, 0, -14, 0, 22, [[0, "#5A1616"], [1, "#220707"]]);
  context.fill();
  outline(context, "#1A0505", 2.5);
  // Ears, fangs, eyes.
  polygon(context, [[-9, -10], [-6, -22], [-2, -12]]);
  context.fillStyle = "#3A0B0B";
  context.fill();
  polygon(context, [[9, -10], [6, -22], [2, -12]]);
  context.fill();
  context.fillStyle = RUIN.bone;
  polygon(context, [[-4, 10], [-2, 16], [0, 10]]);
  context.fill();
  polygon(context, [[2, 10], [4, 16], [6, 10]]);
  context.fill();
  glowDot(context, -4, -2, 2.6, RUIN.ember, 7);
  glowDot(context, 5, -2, 2.6, RUIN.ember, 7);
}

function paintRanger(context: CanvasRenderingContext2D): void {
  // Staff and rune orb.
  context.strokeStyle = "#3B2A22";
  context.lineWidth = 4;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(28, 44);
  context.lineTo(30, -26);
  context.stroke();
  glowDot(context, 30, -32, 7, RUIN.curseBright, 16);
  context.fillStyle = "#F4ECFF";
  circle(context, 30, -32, 3);
  context.fill();
  // Robe.
  polygon(context, [
    [0, -46], [11, -38], [16, -20], [20, 4], [26, 44], [12, 38], [2, 46], [-8, 38], [-22, 44],
    [-18, 6], [-14, -20], [-10, -38],
  ]);
  context.fillStyle = linear(context, 0, -46, 0, 46, [[0, "#A895D0"], [0.45, "#7A68A0"], [1, "#2E2540"]]);
  context.fill();
  outline(context, "#140F1E", 3);
  // Gold trim and hood shadow.
  context.strokeStyle = "rgba(201, 162, 74, 0.7)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(-18, 30);
  context.lineTo(22, 30);
  context.stroke();
  context.fillStyle = "#0A0710";
  context.beginPath();
  context.ellipse(3, -28, 8, 10, 0, 0, Math.PI * 2);
  context.fill();
  glowDot(context, 1, -29, 2, RUIN.curseBright, 6);
  glowDot(context, 7, -28, 2, RUIN.curseBright, 6);
  // Arm to staff.
  context.strokeStyle = "#5D4E7E";
  context.lineWidth = 5;
  context.beginPath();
  context.moveTo(10, -10);
  context.lineTo(28, -4);
  context.stroke();
}

function paintCharger(context: CanvasRenderingContext2D): void {
  // Legs.
  context.fillStyle = "#1E1916";
  context.fillRect(-20, 22, 14, 22);
  context.fillRect(6, 22, 14, 22);
  // Torso plate.
  polygon(context, [
    [-34, -14], [-24, -28], [24, -28], [36, -12], [32, 18], [18, 30], [-18, 30], [-32, 18],
  ]);
  context.fillStyle = linear(context, 0, -28, 0, 30, [[0, "#6A6058"], [0.45, "#433B35"], [1, "#221D1A"]]);
  context.fill();
  outline(context, "#0E0B0A", 3);
  context.strokeStyle = "rgba(201, 162, 74, 0.55)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(-24, -2);
  context.lineTo(26, -2);
  context.moveTo(0, -26);
  context.lineTo(0, 28);
  context.stroke();
  // Helm with horns.
  polygon(context, [[-14, -26], [-12, -44], [12, -44], [16, -26]]);
  context.fillStyle = "#3E3530";
  context.fill();
  outline(context, "#0E0B0A", 2.5);
  for (const side of [-1, 1]) {
    polygon(context, [[side * 12, -40], [side * 28, -52], [side * 34, -60], [side * 26, -44], [side * 14, -34]]);
    context.fillStyle = RUIN.bone;
    context.fill();
    outline(context, "#3A302A", 1.5);
  }
  context.fillStyle = "#080606";
  context.fillRect(-9, -38, 22, 5);
  glowDot(context, 6, -35.5, 2.4, RUIN.ember, 8);
  glowDot(context, 12, -35.5, 2, RUIN.ember, 8);
  // Rivets.
  for (const [x, y] of [[-26, -18], [26, -18], [-24, 18], [24, 18]] as const) {
    context.fillStyle = RUIN.gold;
    circle(context, x, y, 2);
    context.fill();
  }
}

function paintBomber(context: CanvasRenderingContext2D): void {
  context.fillStyle = "#2A2014";
  for (const x of [-16, -4, 8, 18]) context.fillRect(x, 32, 5, 12);
  circle(context, 0, 4, 38);
  context.fillStyle = radial(context, -8, -6, 4, 40, [[0, "#8C7444"], [0.6, "#5A4628"], [1, "#2E2214"]]);
  context.fill();
  outline(context, "#140E06", 3);
  // Glowing cracks.
  context.save();
  context.shadowColor = RUIN.ember;
  context.shadowBlur = 10;
  context.strokeStyle = RUIN.ember;
  context.lineWidth = 2.6;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(-22, -8);
  context.lineTo(-10, 2);
  context.lineTo(-14, 16);
  context.moveTo(6, -24);
  context.lineTo(10, -8);
  context.lineTo(24, -2);
  context.moveTo(2, 14);
  context.lineTo(14, 22);
  context.stroke();
  context.restore();
  // Pustules.
  for (const [x, y, radius] of [[-20, -18, 6], [18, 12, 5], [-4, 26, 4], [24, -16, 4]] as const) {
    context.fillStyle = "#9A8A4E";
    circle(context, x, y, radius);
    context.fill();
    context.fillStyle = "rgba(255, 240, 200, 0.4)";
    circle(context, x - radius * 0.3, y - radius * 0.3, radius * 0.35);
    context.fill();
  }
  glowDot(context, 4, -6, 3, RUIN.emberHot, 8);
  glowDot(context, 14, -8, 2.5, RUIN.emberHot, 8);
}

function paintElite(context: CanvasRenderingContext2D): void {
  // Cape.
  polygon(context, [[-14, -20], [16, -20], [30, 46], [14, 40], [0, 48], [-14, 40], [-32, 46]]);
  context.fillStyle = linear(context, 0, -20, 0, 48, [[0, "#5A4A7E"], [1, "#1A1426"]]);
  context.fill();
  outline(context, "#0E0A16", 2.5);
  // Armored body.
  polygon(context, [[-22, -16], [-16, -26], [18, -26], [24, -16], [20, 22], [10, 30], [-10, 30], [-20, 22]]);
  context.fillStyle = linear(context, 0, -26, 0, 30, [[0, "#57504A"], [1, "#24201D"]]);
  context.fill();
  outline(context, "#0E0B0A", 2.5);
  context.strokeStyle = "rgba(165, 139, 224, 0.75)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(0, -22);
  context.lineTo(0, 26);
  context.moveTo(-16, 2);
  context.lineTo(18, 2);
  context.stroke();
  // Bone mask and crown of horns.
  polygon(context, [[-11, -28], [-12, -44], [0, -50], [12, -44], [12, -28], [0, -22]]);
  context.fillStyle = RUIN.bone;
  context.fill();
  outline(context, "#3A302A", 2);
  for (const [x, height] of [[-12, 16], [-5, 22], [5, 22], [12, 16]] as const) {
    polygon(context, [[x - 3, -44], [x, -44 - height], [x + 3, -44]]);
    context.fillStyle = "#D9CBB0";
    context.fill();
    outline(context, "#3A302A", 1.2);
  }
  context.fillStyle = "#0A0710";
  context.fillRect(-8, -40, 6, 4);
  context.fillRect(3, -40, 6, 4);
  glowDot(context, -5, -38, 2.2, RUIN.curseBright, 8);
  glowDot(context, 6, -38, 2.2, RUIN.curseBright, 8);
  // Sword.
  context.strokeStyle = "#BFB3A0";
  context.lineWidth = 3.5;
  context.beginPath();
  context.moveTo(24, -6);
  context.lineTo(40, -40);
  context.stroke();
  context.strokeStyle = RUIN.gold;
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(18, -8);
  context.lineTo(30, -2);
  context.stroke();
}

function paintBoss(context: CanvasRenderingContext2D, awakened: boolean): void {
  // Shoulders and torso of a stone colossus.
  polygon(context, [
    [-50, -18], [-38, -34], [-16, -40], [16, -40], [38, -34], [50, -18], [46, 10], [32, 34],
    [18, 46], [-18, 46], [-32, 34], [-46, 10],
  ]);
  context.fillStyle = linear(context, 0, -40, 0, 46, awakened
    ? [[0, "#4A3A30"], [0.5, "#2A1E18"], [1, "#140C08"]]
    : [[0, "#5A4E44"], [0.5, "#3A302A"], [1, "#1A1411"]]);
  context.fill();
  outline(context, "#0A0706", 3);
  // Stone plates.
  context.strokeStyle = "rgba(14, 11, 10, 0.9)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(-40, -8);
  context.lineTo(-14, -4);
  context.lineTo(-18, 22);
  context.moveTo(40, -8);
  context.lineTo(14, -4);
  context.lineTo(18, 22);
  context.moveTo(-14, 30);
  context.lineTo(14, 30);
  context.stroke();
  // Molten core.
  const coreRadius = awakened ? 16 : 9;
  context.save();
  context.shadowColor = awakened ? RUIN.emberHot : RUIN.ember;
  context.shadowBlur = awakened ? 26 : 14;
  context.fillStyle = radial(context, 0, 8, 1, coreRadius, [
    [0, "#FFF6DA"],
    [0.4, awakened ? RUIN.emberHot : RUIN.ember],
    [1, awakened ? "rgba(210, 58, 42, 0.9)" : "rgba(142, 27, 27, 0.9)"],
  ]);
  circle(context, 0, 8, coreRadius);
  context.fill();
  context.restore();
  // Lava cracks.
  context.save();
  context.shadowColor = RUIN.ember;
  context.shadowBlur = awakened ? 14 : 8;
  context.strokeStyle = awakened ? RUIN.emberHot : RUIN.ember;
  context.lineWidth = awakened ? 3 : 2;
  context.lineCap = "round";
  context.beginPath();
  const cracks: readonly (readonly Point[])[] = awakened
    ? [
        [[-44, -14], [-30, -6], [-24, 8], [-12, 10]],
        [[44, -14], [30, -4], [26, 12], [12, 12]],
        [[-8, -36], [-4, -20], [0, -6]],
        [[10, -36], [6, -22], [2, -6]],
        [[-28, 30], [-14, 22], [-6, 24]],
        [[28, 30], [16, 22], [6, 24]],
      ]
    : [
        [[-40, -12], [-28, -4], [-22, 6]],
        [[38, -10], [28, -2], [24, 10]],
        [[-6, -34], [-2, -22]],
      ];
  for (const crack of cracks) {
    crack.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
  }
  context.stroke();
  context.restore();
  // Head.
  polygon(context, [[-14, -40], [-16, -56], [-8, -64], [8, -64], [16, -56], [14, -40]]);
  context.fillStyle = awakened ? "#3A2A22" : "#4A4038";
  context.fill();
  outline(context, "#0A0706", 2.5);
  if (awakened) {
    polygon(context, [[4, -64], [10, -58], [6, -50], [12, -44]]);
    context.strokeStyle = RUIN.emberHot;
    context.lineWidth = 1.5;
    context.stroke();
  }
  glowDot(context, -6, -52, 2.8, awakened ? RUIN.emberHot : RUIN.ember, 10);
  glowDot(context, 6, -52, 2.8, awakened ? RUIN.emberHot : RUIN.ember, 10);
  // Halo above the head.
  context.save();
  context.shadowColor = awakened ? RUIN.bloodBright : RUIN.gold;
  context.shadowBlur = 10;
  context.strokeStyle = awakened ? RUIN.bloodBright : RUIN.goldBright;
  context.lineWidth = 2.5;
  context.beginPath();
  context.ellipse(0, -66, 18, 5, 0, 0, Math.PI * 2);
  context.stroke();
  context.restore();
  // Fists.
  for (const side of [-1, 1]) {
    polygon(context, [[side * 44, 4], [side * 58, 8], [side * 60, 26], [side * 48, 32], [side * 40, 22]]);
    context.fillStyle = awakened ? "#3A2A22" : "#4A4038";
    context.fill();
    outline(context, "#0A0706", 2.5);
  }
}

const CHARACTER_PAINTERS: Readonly<Record<CharacterSprite, Painter>> = {
  player: paintPlayer,
  "enemy-stalker": paintStalker,
  "enemy-raider": paintRaider,
  "enemy-bomber": paintBomber,
  "enemy-ranger": paintRanger,
  "enemy-charger": paintCharger,
  "enemy-elite": paintElite,
  "enemy-boss": (context) => paintBoss(context, false),
  "enemy-boss-awakened": (context) => paintBoss(context, true),
};

// ——— Effects, projectiles, and pickups ———

function paintHitFlash(context: CanvasRenderingContext2D): void {
  context.fillStyle = radial(context, 0, 0, 4, 60, [
    [0, "rgba(255, 250, 235, 0.95)"],
    [0.4, "rgba(255, 236, 200, 0.55)"],
    [1, "rgba(255, 236, 200, 0)"],
  ]);
  circle(context, 0, 0, 60);
  context.fill();
}

function paintShadow(context: CanvasRenderingContext2D): void {
  context.fillStyle = radial(context, 0, 0, 4, 62, [
    [0, "rgba(0, 0, 0, 0.6)"],
    [0.6, "rgba(0, 0, 0, 0.35)"],
    [1, "rgba(0, 0, 0, 0)"],
  ]);
  circle(context, 0, 0, 62);
  context.fill();
}

function paintGlow(context: CanvasRenderingContext2D, color: string, alpha: number): void {
  context.globalAlpha = alpha;
  context.fillStyle = radial(context, 0, 0, 2, 60, [[0, "#FFFFFF"], [0.25, color], [1, "rgba(0, 0, 0, 0)"]]);
  circle(context, 0, 0, 60);
  context.fill();
  context.globalAlpha = 1;
}

/** Projectile shard pointing right (+x). */
function paintShard(context: CanvasRenderingContext2D, color: string, core: string): void {
  polygon(context, [[50, 0], [8, -14], [-34, -6], [-44, 0], [-34, 6], [8, 14]]);
  fillWithGlow(context, linear(context, -44, 0, 50, 0, [[0, core], [0.6, color], [1, "#FFFFFF"]]), color, 20);
  outline(context, "rgba(255, 255, 255, 0.7)", 2);
  context.strokeStyle = "rgba(20, 12, 30, 0.6)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(-30, 0);
  context.lineTo(40, 0);
  context.stroke();
}

/** Fireball travelling right with the flame tail on the left. */
function paintFireball(context: CanvasRenderingContext2D, awakened: boolean): void {
  polygon(context, [[30, 0], [20, -22], [0, -26], [-24, -18], [-58, -6], [-36, -2], [-60, 4], [-30, 10], [-50, 18], [0, 26], [20, 22]]);
  fillWithGlow(context, linear(context, -60, 0, 30, 0, awakened
    ? [[0, "rgba(242, 169, 59, 0)"], [0.4, RUIN.ember], [1, RUIN.emberHot]]
    : [[0, "rgba(142, 27, 27, 0)"], [0.4, RUIN.bloodBright], [1, RUIN.ember]]), RUIN.ember, 22);
  context.save();
  context.shadowColor = awakened ? "#BFE8FF" : RUIN.emberHot;
  context.shadowBlur = 16;
  context.fillStyle = radial(context, 10, 0, 1, 20, awakened
    ? [[0, "#FFFFFF"], [0.5, "#CFEFFF"], [1, "rgba(191, 232, 255, 0)"]]
    : [[0, "#FFF6DA"], [0.5, RUIN.emberHot], [1, "rgba(255, 210, 122, 0)"]]);
  circle(context, 10, 0, 20);
  context.fill();
  context.restore();
}

function paintMeteor(context: CanvasRenderingContext2D, awakened: boolean): void {
  polygon(context, [[-30, -18], [-10, -34], [18, -30], [34, -8], [28, 22], [4, 34], [-24, 26], [-36, 4]]);
  fillWithGlow(context, linear(context, 0, -34, 0, 34, awakened
    ? [[0, "#6A3A22"], [1, "#2A1008"]]
    : [[0, "#5A4E44"], [1, "#1E1916"]]), RUIN.ember, 26);
  outline(context, "#0A0706", 3);
  context.save();
  context.shadowColor = RUIN.ember;
  context.shadowBlur = 10;
  context.strokeStyle = awakened ? RUIN.emberHot : RUIN.ember;
  context.lineWidth = awakened ? 3.5 : 2.5;
  context.beginPath();
  context.moveTo(-20, -10);
  context.lineTo(-2, 0);
  context.lineTo(-8, 18);
  context.moveTo(-2, 0);
  context.lineTo(20, -12);
  context.moveTo(6, 10);
  context.lineTo(22, 16);
  context.stroke();
  context.restore();
  if (awakened) glowDot(context, -2, 2, 7, RUIN.emberHot, 18);
}

function paintOrb(context: CanvasRenderingContext2D, color: string, core: string): void {
  context.save();
  context.shadowColor = color;
  context.shadowBlur = 18;
  context.fillStyle = radial(context, 0, 0, 2, 34, [[0, core], [0.45, color], [0.8, color], [1, "rgba(0, 0, 0, 0)"]]);
  circle(context, 0, 0, 34);
  context.fill();
  context.restore();
  context.fillStyle = core;
  circle(context, 0, 0, 12);
  context.fill();
  context.fillStyle = "rgba(255, 255, 255, 0.6)";
  circle(context, -8, -8, 6);
  context.fill();
}

function paintPlant(context: CanvasRenderingContext2D): void {
  // Thorny leaves.
  for (let index = 0; index < 6; index += 1) {
    const angle = index * Math.PI / 3 + Math.PI / 6;
    context.save();
    context.rotate(angle);
    polygon(context, [[0, 10], [10, 30], [0, 52], [-10, 30]]);
    context.fillStyle = linear(context, 0, 10, 0, 52, [[0, RUIN.rot], [1, "#232A14"]]);
    context.fill();
    outline(context, "#10140A", 2);
    context.restore();
  }
  // Maw.
  circle(context, 0, 0, 22);
  context.fillStyle = radial(context, 0, 0, 2, 22, [[0, "#3A0808"], [0.7, "#8E1B1B"], [1, RUIN.rotBright]]);
  context.fill();
  outline(context, "#10140A", 2.5);
  context.fillStyle = RUIN.bone;
  for (let index = 0; index < 8; index += 1) {
    const angle = index * Math.PI / 4;
    context.save();
    context.rotate(angle);
    polygon(context, [[-3, -20], [0, -10], [3, -20]]);
    context.fill();
    context.restore();
  }
}

function paintSoulShard(context: CanvasRenderingContext2D): void {
  polygon(context, [[0, -48], [22, -8], [0, 48], [-22, -8]]);
  fillWithGlow(context, linear(context, 0, -48, 0, 48, [[0, "#FFFFFF"], [0.35, RUIN.soul], [1, "#2E6E64"]]), RUIN.soul, 20);
  outline(context, "rgba(255, 255, 255, 0.75)", 3);
}

function paintRuneStone(context: CanvasRenderingContext2D): void {
  polygon(context, [[-32, -40], [28, -44], [40, 30], [-36, 40]]);
  context.fillStyle = linear(context, 0, -44, 0, 40, [[0, "#5A4E44"], [1, "#221B17"]]);
  context.fill();
  outline(context, "#0E0B0A", 4);
  context.save();
  context.shadowColor = RUIN.gold;
  context.shadowBlur = 14;
  context.strokeStyle = RUIN.goldBright;
  context.lineWidth = 5;
  context.beginPath();
  context.moveTo(0, -26);
  context.lineTo(0, 26);
  context.moveTo(-16, -10);
  context.lineTo(0, 4);
  context.lineTo(16, -10);
  context.stroke();
  context.restore();
}

function paintBloodVial(context: CanvasRenderingContext2D): void {
  context.beginPath();
  context.moveTo(0, 44);
  context.bezierCurveTo(-60, 4, -30, -46, 0, -18);
  context.bezierCurveTo(30, -46, 60, 4, 0, 44);
  context.closePath();
  fillWithGlow(context, radial(context, -10, -10, 4, 50, [[0, "#FF8A7A"], [0.4, RUIN.bloodBright], [1, "#4A0D0D"]]), RUIN.bloodBright, 18);
  outline(context, RUIN.bone, 3);
}

function paintChest(context: CanvasRenderingContext2D): void {
  context.fillStyle = linear(context, 0, -26, 0, 30, [[0, "#5A3E28"], [1, "#2A1A10"]]);
  context.fillRect(-40, -10, 80, 40);
  context.beginPath();
  context.moveTo(-40, -10);
  context.quadraticCurveTo(0, -42, 40, -10);
  context.closePath();
  context.fill();
  context.strokeStyle = "#1A100A";
  context.lineWidth = 3;
  context.strokeRect(-40, -10, 80, 40);
  context.strokeStyle = RUIN.gold;
  context.lineWidth = 4;
  context.beginPath();
  context.moveTo(-40, -10);
  context.lineTo(40, -10);
  context.moveTo(-22, -26);
  context.lineTo(-22, 30);
  context.moveTo(22, -26);
  context.lineTo(22, 30);
  context.stroke();
  glowDot(context, 0, 4, 6, RUIN.goldBright, 14);
}

function paintCrystal(context: CanvasRenderingContext2D): void {
  // Stone base.
  polygon(context, [[-36, 30], [36, 30], [44, 46], [-44, 46]]);
  context.fillStyle = "#3A302A";
  context.fill();
  outline(context, "#0E0B0A", 2.5);
  for (const [x, height, width] of [[-16, 46, 10], [16, 52, 11], [0, 74, 15]] as const) {
    polygon(context, [[x, 30 - height], [x + width, 30 - height * 0.55], [x + width * 0.6, 30], [x - width * 0.6, 30], [x - width, 30 - height * 0.55]]);
    fillWithGlow(context, linear(context, x, 30 - height, x, 30, [[0, "#F4ECFF"], [0.35, RUIN.curseBright], [1, "#3A2C5A"]]), RUIN.curseBright, 18);
    outline(context, "rgba(244, 236, 255, 0.7)", 1.5);
  }
}

function paintNestGate(context: CanvasRenderingContext2D): void {
  context.fillStyle = radial(context, 0, 0, 4, 40, [[0, "#FF6A4A"], [0.35, "#8E1B1B"], [1, "rgba(40, 6, 6, 0.95)"]]);
  circle(context, 0, 0, 40);
  context.fill();
  for (let index = 0; index < 9; index += 1) {
    const start = index * Math.PI * 2 / 9 + 0.06;
    const end = start + Math.PI * 2 / 9 - 0.12;
    context.beginPath();
    context.arc(0, 0, 56, start, end);
    context.arc(0, 0, 42, end, start, true);
    context.closePath();
    context.fillStyle = index % 3 === 0 ? "#4A4038" : "#3A302A";
    context.fill();
    outline(context, "#0E0B0A", 2);
  }
  context.strokeStyle = "rgba(210, 58, 42, 0.75)";
  context.lineWidth = 2;
  context.beginPath();
  for (let index = 0; index < 6; index += 1) {
    const angle = index * Math.PI / 3;
    context.moveTo(Math.cos(angle) * 14, Math.sin(angle) * 14);
    context.lineTo(Math.cos(angle) * 30, Math.sin(angle) * 30);
  }
  context.stroke();
}

function paintAltarRing(context: CanvasRenderingContext2D): void {
  const color = RUIN.gold;
  context.strokeStyle = color;
  context.globalAlpha = 0.9;
  context.lineWidth = 2;
  for (const radius of [60, 52, 30]) {
    circle(context, 0, 0, radius);
    context.stroke();
  }
  context.lineWidth = 1.4;
  context.beginPath();
  for (let index = 0; index < 48; index += 1) {
    const angle = index * Math.PI * 2 / 48;
    const inner = index % 4 === 0 ? 44 : 49;
    context.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    context.lineTo(Math.cos(angle) * 52, Math.sin(angle) * 52);
  }
  context.stroke();
  context.fillStyle = color;
  for (let index = 0; index < 8; index += 1) {
    const angle = index * Math.PI / 4 + Math.PI / 8;
    const x = Math.cos(angle) * 56;
    const y = Math.sin(angle) * 56;
    polygon(context, [[x + Math.cos(angle) * 4, y + Math.sin(angle) * 4], [x + Math.cos(angle + 2.3) * 4, y + Math.sin(angle + 2.3) * 4], [x + Math.cos(angle - 2.3) * 4, y + Math.sin(angle - 2.3) * 4]]);
    context.fill();
  }
  // Inner pentagram connecting the five nests.
  context.lineWidth = 1.2;
  context.beginPath();
  for (let index = 0; index <= 5; index += 1) {
    const angle = -Math.PI / 2 + index * Math.PI * 4 / 5;
    const x = Math.cos(angle) * 30;
    const y = Math.sin(angle) * 30;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();
  context.globalAlpha = 1;
}

function paintVignette(context: CanvasRenderingContext2D): void {
  // Painted in a 256×144 canvas; the painter space is scaled to 144/128.
  context.save();
  context.scale(16 / 9, 1);
  context.fillStyle = radial(context, 0, 0, 34, 84, [
    [0, "rgba(14, 11, 10, 0)"],
    [0.6, "rgba(14, 11, 10, 0.16)"],
    [1, "rgba(8, 6, 5, 0.62)"],
  ]);
  context.fillRect(-72, -72, 144, 144);
  context.restore();
}

function paintWarmLight(context: CanvasRenderingContext2D): void {
  context.fillStyle = radial(context, 0, 0, 2, 64, [
    [0, "rgba(255, 196, 120, 0.22)"],
    [0.5, "rgba(242, 169, 59, 0.08)"],
    [1, "rgba(242, 169, 59, 0)"],
  ]);
  circle(context, 0, 0, 64);
  context.fill();
}

function paintSpark(context: CanvasRenderingContext2D, color: string, flake: boolean): void {
  if (flake) {
    context.fillStyle = color;
    polygon(context, [[-30, -10], [10, -30], [30, 8], [-6, 28]]);
    context.fill();
    return;
  }
  context.fillStyle = radial(context, 0, 0, 2, 60, [[0, "#FFFFFF"], [0.25, color], [1, "rgba(0, 0, 0, 0)"]]);
  circle(context, 0, 0, 60);
  context.fill();
}

// ——— Matte terrain ———

function paintRuinedWall(context: CanvasRenderingContext2D): void {
  const terrain = waves.simulation.arenaVisuals.terrain;
  polygon(context, [[-60, -14], [-48, -26], [-30, -22], [-18, -30], [2, -26], [16, -32], [34, -24], [50, -28], [62, -12], [60, 22], [-62, 22]]);
  context.fillStyle = terrain.wallTopColor;
  context.fill();
  outline(context, terrain.wallSeamColor, 3);
  context.fillStyle = terrain.wallFaceColor;
  context.fillRect(-62, 0, 122, 22);
  context.strokeStyle = terrain.wallSeamColor;
  context.lineWidth = 2;
  context.beginPath();
  for (const y of [-12, 0, 11]) {
    context.moveTo(-58, y);
    context.lineTo(58, y);
  }
  for (let x = -50; x < 60; x += 20) {
    const offset = (Math.round(x / 20) % 2) * 10;
    context.moveTo(x + offset, -12);
    context.lineTo(x + offset, 0);
    context.moveTo(x - offset + 10, 0);
    context.lineTo(x - offset + 10, 11);
  }
  context.stroke();
  context.strokeStyle = "rgba(110, 99, 88, 0.6)";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(-48, -24);
  context.lineTo(-30, -20);
  context.moveTo(2, -24);
  context.lineTo(16, -30);
  context.stroke();
  context.fillStyle = "rgba(70, 78, 44, 0.45)";
  for (const [x, y, radius] of [[-40, 18, 9], [24, 18, 7], [50, -6, 6]] as const) {
    circle(context, x, y, radius);
    context.fill();
  }
}

function paintDeadwood(context: CanvasRenderingContext2D): void {
  const terrain = waves.simulation.arenaVisuals.terrain;
  context.lineCap = "round";
  context.strokeStyle = terrain.rootShadowColor;
  context.lineWidth = 16;
  context.beginPath();
  context.moveTo(-48, 30);
  context.lineTo(-14, 6);
  context.lineTo(-20, -22);
  context.lineTo(-4, -50);
  context.moveTo(-16, 10);
  context.lineTo(-48, -12);
  context.moveTo(-18, -10);
  context.lineTo(14, -34);
  context.lineTo(40, -46);
  context.moveTo(-14, 16);
  context.lineTo(24, 4);
  context.lineTo(50, -14);
  context.stroke();
  context.strokeStyle = terrain.deadwoodColor;
  context.lineWidth = 9;
  context.stroke();
  context.strokeStyle = "rgba(168, 156, 134, 0.35)";
  context.lineWidth = 2;
  context.stroke();
}

function paintRubble(context: CanvasRenderingContext2D): void {
  const terrain = waves.simulation.arenaVisuals.terrain;
  for (const [x, y, scale] of [[-18, 8, 1], [16, 4, 0.8], [0, -14, 0.7]] as const) {
    context.save();
    context.translate(x, y);
    context.scale(scale, scale);
    polygon(context, [[-30, -10], [-14, -28], [10, -24], [30, -6], [24, 18], [-4, 26], [-26, 16]]);
    context.fillStyle = linear(context, 0, -28, 0, 26, [[0, terrain.rockHighlightColor], [1, terrain.rockColor]]);
    context.fill();
    outline(context, terrain.rootShadowColor, 3);
    context.restore();
  }
}

function paintTombstone(context: CanvasRenderingContext2D): void {
  const terrain = waves.simulation.arenaVisuals.terrain;
  context.beginPath();
  context.moveTo(-28, 44);
  context.lineTo(-28, -18);
  context.quadraticCurveTo(-28, -46, 0, -46);
  context.quadraticCurveTo(28, -46, 28, -18);
  context.lineTo(28, 44);
  context.closePath();
  context.fillStyle = linear(context, 0, -46, 0, 44, [[0, terrain.rockHighlightColor], [1, terrain.landmarkDetailColor]]);
  context.fill();
  outline(context, terrain.rootShadowColor, 3);
  context.strokeStyle = "rgba(201, 162, 74, 0.45)";
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(0, -30);
  context.lineTo(0, 10);
  context.moveTo(-12, -16);
  context.lineTo(12, -16);
  context.stroke();
  context.fillStyle = "rgba(70, 78, 44, 0.5)";
  circle(context, -16, 34, 10);
  context.fill();
}

function paintFissure(context: CanvasRenderingContext2D): void {
  context.save();
  context.shadowColor = "rgba(210, 58, 42, 0.8)";
  context.shadowBlur = 10;
  context.strokeStyle = "#0A0706";
  context.lineWidth = 9;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(-50, -16);
  context.lineTo(-10, -4);
  context.lineTo(4, 4);
  context.lineTo(48, -12);
  context.moveTo(0, 4);
  context.lineTo(-18, 38);
  context.moveTo(8, 4);
  context.lineTo(28, 28);
  context.stroke();
  context.restore();
  context.strokeStyle = "rgba(210, 58, 42, 0.5)";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(-40, -13);
  context.lineTo(-10, -4);
  context.lineTo(4, 4);
  context.stroke();
}

const MATTE_PAINTERS: Readonly<Record<MatteTerrainSprite, Painter>> = {
  ruined_wall: paintRuinedWall,
  deadwood: paintDeadwood,
  rubble: paintRubble,
  tombstone: paintTombstone,
  fissure: paintFissure,
};

/** Weathered stone slabs with seams, cracks, moss, dried blood, and scattered bones. */
function createTerrainTile(createOffscreenCanvas: CreateOffscreenCanvas): OffscreenCanvasSurface {
  const config = waves.simulation.arenaVisuals.terrain;
  const tileSize = config.tileSizePx;
  const tile = createOffscreenCanvas(tileSize, tileSize);
  const context = tile.getContext("2d");
  if (!context) throw new Error("Could not create a 2D context for the arena terrain");
  const random = new SeededRng(config.patternSeed);
  const slabSize = tileSize / config.slabsPerAxis;
  const stoneShades = [config.stoneColor, "#2E2622", "#262019", "#2B2420"];
  context.save();
  context.fillStyle = config.seamColor;
  context.fillRect(0, 0, tileSize, tileSize);
  for (let row = 0; row < config.slabsPerAxis; row += 1) {
    for (let column = 0; column < config.slabsPerAxis; column += 1) {
      // Each slab is split once more into two stones so the floor reads as masonry, not a grid.
      const splitVertical = random.nextFloat() < 0.5;
      const split = 0.35 + random.nextFloat() * 0.3;
      const left = column * slabSize;
      const top = row * slabSize;
      const parts = splitVertical
        ? [[left, top, slabSize * split, slabSize], [left + slabSize * split, top, slabSize * (1 - split), slabSize]]
        : [[left, top, slabSize, slabSize * split], [left, top + slabSize * split, slabSize, slabSize * (1 - split)]];
      for (const [x, y, width, height] of parts) {
        const inset = config.slabInsetPx;
        const variation = config.slabEdgeVariationPx;
        const x0 = x! + inset;
        const y0 = y! + inset;
        const x1 = x! + width! - inset;
        const y1 = y! + height! - inset;
        polygon(context, [
          [x0 + random.nextFloat() * variation, y0],
          [x1 - random.nextFloat() * variation, y0 + random.nextFloat() * variation * 0.5],
          [x1, y1 - random.nextFloat() * variation],
          [x0 + random.nextFloat() * variation * 0.5, y1],
        ]);
        context.fillStyle = stoneShades[random.nextInt(0, stoneShades.length)]!;
        context.fill();
        // Lit top-left edge and shaded bottom-right edge.
        context.strokeStyle = "rgba(86, 74, 65, 0.55)";
        context.lineWidth = 1.5;
        context.beginPath();
        context.moveTo(x0, y1 - 2);
        context.lineTo(x0, y0);
        context.lineTo(x1 - 2, y0);
        context.stroke();
        context.strokeStyle = "rgba(8, 6, 5, 0.6)";
        context.beginPath();
        context.moveTo(x1, y0 + 2);
        context.lineTo(x1, y1);
        context.lineTo(x0 + 2, y1);
        context.stroke();
      }
    }
  }
  context.globalAlpha = config.gravelAlphaPct / 100;
  context.fillStyle = config.gravelColor;
  for (let index = 0; index < config.gravelCount; index += 1) {
    const radius = random.nextInt(config.gravelRadiusPx.minimum, config.gravelRadiusPx.maximum + 1);
    circle(context, radius + random.nextFloat() * (tileSize - radius * 2), radius + random.nextFloat() * (tileSize - radius * 2), radius);
    context.fill();
  }
  context.globalAlpha = 1;
  context.strokeStyle = config.crackColor;
  context.lineWidth = config.crackWidthPx + 0.5;
  const margin = config.crackLengthPx.maximum;
  for (let index = 0; index < config.crackCount; index += 1) {
    const startX = margin + random.nextFloat() * (tileSize - margin * 2);
    const startY = margin + random.nextFloat() * (tileSize - margin * 2);
    const length = random.nextInt(config.crackLengthPx.minimum, config.crackLengthPx.maximum + 1);
    context.beginPath();
    context.moveTo(startX, startY);
    context.lineTo(startX + length * 0.45, startY + random.nextFloat() * length * 0.35);
    context.lineTo(startX + length, startY + random.nextFloat() * length * 0.55);
    context.stroke();
  }
  context.fillStyle = config.mossColor;
  for (let index = 0; index < config.mossPatchCount; index += 1) {
    const radius = random.nextInt(config.mossRadiusPx.minimum, config.mossRadiusPx.maximum + 1) * 0.45;
    const x = radius + random.nextFloat() * (tileSize - radius * 2);
    const y = radius + random.nextFloat() * (tileSize - radius * 2);
    for (let blob = 0; blob < 3; blob += 1) {
      circle(context, x + (random.nextFloat() - 0.5) * radius, y + (random.nextFloat() - 0.5) * radius, radius * (0.5 + random.nextFloat() * 0.5));
      context.fill();
    }
  }
  // Dried blood stains.
  context.fillStyle = "rgba(70, 20, 14, 0.13)";
  for (let index = 0; index < 2; index += 1) {
    const x = 30 + random.nextFloat() * (tileSize - 60);
    const y = 30 + random.nextFloat() * (tileSize - 60);
    for (let blob = 0; blob < 4; blob += 1) {
      circle(context, x + (random.nextFloat() - 0.5) * 18, y + (random.nextFloat() - 0.5) * 12, 4 + random.nextFloat() * 7);
      context.fill();
    }
  }
  // Scattered bones.
  context.strokeStyle = "rgba(233, 220, 194, 0.28)";
  context.fillStyle = "rgba(233, 220, 194, 0.28)";
  context.lineWidth = 2;
  for (let index = 0; index < 2; index += 1) {
    const x = 20 + random.nextFloat() * (tileSize - 40);
    const y = 20 + random.nextFloat() * (tileSize - 40);
    const angle = random.nextFloat() * Math.PI;
    const dx = Math.cos(angle) * 7;
    const dy = Math.sin(angle) * 7;
    context.beginPath();
    context.moveTo(x - dx, y - dy);
    context.lineTo(x + dx, y + dy);
    context.stroke();
    circle(context, x - dx, y - dy, 2);
    context.fill();
    circle(context, x + dx, y + dy, 2);
    context.fill();
  }
  context.restore();
  return tile;
}
