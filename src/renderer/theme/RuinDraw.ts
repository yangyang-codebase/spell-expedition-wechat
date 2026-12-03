import { RUIN, bodyFont, titleFont, withAlpha } from "./RuinTheme";

export interface DrawRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Traces a rectangle with 45° cut corners. */
export function chamferPath(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  chamfer: number,
): void {
  const cut = Math.max(0, Math.min(chamfer, width / 2, height / 2));
  context.beginPath();
  context.moveTo(x + cut, y);
  context.lineTo(x + width - cut, y);
  context.lineTo(x + width, y + cut);
  context.lineTo(x + width, y + height - cut);
  context.lineTo(x + width - cut, y + height);
  context.lineTo(x + cut, y + height);
  context.lineTo(x, y + height - cut);
  context.lineTo(x, y + cut);
  context.closePath();
}

export function drawDiamond(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
): void {
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(x, y - radius);
  context.lineTo(x + radius, y);
  context.lineTo(x, y + radius);
  context.lineTo(x - radius, y);
  context.closePath();
  context.fill();
}

export interface PanelOptions {
  readonly chamfer?: number;
  readonly fill?: string;
  readonly edge?: string;
  readonly trim?: string | false;
  readonly studs?: boolean;
  readonly title?: string;
  readonly titleColor?: string;
}

/** Iron-framed soot plate with a gold hairline and corner studs. */
export function drawPanel(context: CanvasRenderingContext2D, rect: DrawRect, options: PanelOptions = {}): void {
  if (rect.width <= 0 || rect.height <= 0) return;
  const chamfer = options.chamfer ?? 6;
  context.save();
  chamferPath(context, rect.x, rect.y, rect.width, rect.height, chamfer);
  context.fillStyle = options.fill ?? withAlpha(RUIN.soot, 0.94);
  context.fill();
  context.strokeStyle = options.edge ?? RUIN.ironEdge;
  context.lineWidth = 1.5;
  context.stroke();
  if (options.trim !== false && rect.width > 12 && rect.height > 12) {
    chamferPath(context, rect.x + 3, rect.y + 3, rect.width - 6, rect.height - 6, Math.max(0, chamfer - 2));
    context.strokeStyle = options.trim ?? withAlpha(RUIN.gold, 0.35);
    context.lineWidth = 0.75;
    context.stroke();
  }
  if (options.studs !== false && rect.width > 20 && rect.height > 20) {
    const inset = chamfer + 3;
    for (const [x, y] of [
      [rect.x + inset, rect.y + 3.5],
      [rect.x + rect.width - inset, rect.y + 3.5],
      [rect.x + inset, rect.y + rect.height - 3.5],
      [rect.x + rect.width - inset, rect.y + rect.height - 3.5],
    ] as const) {
      drawDiamond(context, x, y, 2.5, RUIN.gold);
    }
  }
  if (options.title) {
    context.font = titleFont(13);
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillStyle = options.titleColor ?? RUIN.goldBright;
    context.fillText(options.title, rect.x + 12, rect.y + 16, Math.max(0, rect.width - 24));
  }
  context.restore();
}

export type ButtonStyle = "primary" | "secondary" | "disabled" | "danger";

export interface ButtonOptions {
  readonly style?: ButtonStyle;
  readonly fontSize?: number;
  readonly serif?: boolean;
}

export function drawButton(
  context: CanvasRenderingContext2D,
  rect: DrawRect,
  label: string,
  options: ButtonOptions = {},
): void {
  if (rect.width <= 0 || rect.height <= 0) return;
  const style = options.style ?? "secondary";
  const fontSize = options.fontSize ?? 13;
  context.save();
  chamferPath(context, rect.x, rect.y, rect.width, rect.height, 4);
  context.fillStyle = style === "primary"
    ? "#2E2016"
    : style === "danger" ? "#2A1210" : style === "disabled" ? withAlpha(RUIN.soot, 0.86) : "#211A16";
  context.fill();
  context.strokeStyle = style === "primary"
    ? RUIN.ember
    : style === "danger" ? RUIN.bloodBright : style === "disabled" ? withAlpha(RUIN.ironEdge, 0.5) : RUIN.ironEdge;
  context.lineWidth = style === "primary" ? 1.6 : 1.2;
  context.stroke();
  if (style === "primary" && rect.height > 10) {
    context.strokeStyle = withAlpha(RUIN.ember, 0.28);
    context.lineWidth = 0.8;
    chamferPath(context, rect.x + 2.5, rect.y + 2.5, rect.width - 5, rect.height - 5, 3);
    context.stroke();
  }
  context.font = options.serif === false || fontSize < 13 ? bodyFont(fontSize, 600) : titleFont(fontSize);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = style === "disabled" ? RUIN.boneMuted : style === "primary" ? RUIN.emberHot : RUIN.bone;
  context.fillText(label, rect.x + rect.width / 2, rect.y + rect.height / 2 + 0.5, Math.max(0, rect.width - 12));
  context.restore();
}

/** Full-width settings row: label on the left, state capsule on the right. */
export function drawToggleRow(
  context: CanvasRenderingContext2D,
  rect: DrawRect,
  label: string,
  value: string,
  active: boolean,
): void {
  if (rect.width <= 0 || rect.height <= 0) return;
  context.save();
  chamferPath(context, rect.x, rect.y, rect.width, rect.height, 3);
  context.fillStyle = withAlpha(RUIN.stone, 0.55);
  context.fill();
  context.font = bodyFont(12, 600);
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillStyle = RUIN.bone;
  context.fillText(label, rect.x + 10, rect.y + rect.height / 2, Math.max(0, rect.width * 0.55));
  const capsuleWidth = Math.min(54, rect.width * 0.38);
  const capsule = {
    x: rect.x + rect.width - capsuleWidth - 6,
    y: rect.y + 6,
    width: capsuleWidth,
    height: Math.max(0, rect.height - 12),
  };
  chamferPath(context, capsule.x, capsule.y, capsule.width, capsule.height, 3);
  context.fillStyle = active ? withAlpha(RUIN.ember, 0.9) : RUIN.iron;
  context.fill();
  context.strokeStyle = active ? RUIN.emberHot : RUIN.ironEdge;
  context.lineWidth = 1;
  context.stroke();
  context.font = bodyFont(11, 700);
  context.textAlign = "center";
  context.fillStyle = active ? "#2A1608" : RUIN.boneMuted;
  context.fillText(value, capsule.x + capsule.width / 2, capsule.y + capsule.height / 2 + 0.5, capsule.width - 4);
  context.restore();
}

export interface BarOptions {
  readonly trough?: string;
  readonly endColor?: string;
}

/** Iron trough with a flat fill; optional two-color gradient fill. */
export function drawBar(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  ratio: number,
  fill: string,
  options: BarOptions = {},
): void {
  if (width <= 0 || height <= 0) return;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  context.save();
  context.fillStyle = options.trough ?? "#120D0B";
  context.fillRect(x, y, width, height);
  if (clamped > 0) {
    if (options.endColor) {
      const gradient = context.createLinearGradient(x, y, x + width, y);
      gradient.addColorStop(0, options.endColor);
      gradient.addColorStop(1, fill);
      context.fillStyle = gradient;
    } else {
      context.fillStyle = fill;
    }
    context.fillRect(x, y, width * clamped, height);
    context.fillStyle = "rgba(255, 240, 210, 0.18)";
    context.fillRect(x, y, width * clamped, Math.max(1, height * 0.3));
  }
  context.strokeStyle = withAlpha(RUIN.ironEdge, 0.8);
  context.lineWidth = 0.8;
  context.beginPath();
  context.moveTo(x, y - 0.4);
  context.lineTo(x + width, y - 0.4);
  context.moveTo(x, y + height + 0.4);
  context.lineTo(x + width, y + height + 0.4);
  context.stroke();
  context.restore();
}

/** Horizontal gold rule with a center diamond and end ticks. */
export function drawRuneDivider(
  context: CanvasRenderingContext2D,
  centerX: number,
  y: number,
  width: number,
  color: string = RUIN.gold,
): void {
  if (width <= 0) return;
  context.save();
  context.strokeStyle = withAlpha(color, 0.7);
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(centerX - width / 2, y);
  context.lineTo(centerX - 8, y);
  context.moveTo(centerX + 8, y);
  context.lineTo(centerX + width / 2, y);
  context.moveTo(centerX - width / 2, y - 3);
  context.lineTo(centerX - width / 2, y + 3);
  context.moveTo(centerX + width / 2, y - 3);
  context.lineTo(centerX + width / 2, y + 3);
  context.stroke();
  drawDiamond(context, centerX, y, 4, color);
  context.restore();
}

export interface RuneRingOptions {
  readonly color: string;
  readonly alpha?: number;
  readonly lineWidth?: number;
  readonly ticks?: number;
  readonly glyphs?: number;
  readonly rotation?: number;
  readonly innerRatio?: number;
}

/** The shared rune-circle motif: two rings, radial ticks, and small triangular glyphs. */
export function drawRuneRing(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  radius: number,
  options: RuneRingOptions,
): void {
  if (radius <= 0) return;
  const ticks = options.ticks ?? 16;
  const glyphs = options.glyphs ?? 6;
  const rotation = options.rotation ?? 0;
  const inner = radius * (options.innerRatio ?? 0.82);
  context.save();
  context.globalAlpha *= options.alpha ?? 1;
  context.strokeStyle = options.color;
  context.lineWidth = options.lineWidth ?? 1.5;
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, Math.PI * 2);
  context.stroke();
  context.lineWidth = (options.lineWidth ?? 1.5) * 0.7;
  context.beginPath();
  context.arc(centerX, centerY, inner, 0, Math.PI * 2);
  context.stroke();
  context.beginPath();
  for (let index = 0; index < ticks; index += 1) {
    const angle = rotation + index * Math.PI * 2 / ticks;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const length = index % 2 === 0 ? 1 : 0.5;
    context.moveTo(centerX + cos * inner, centerY + sin * inner);
    context.lineTo(centerX + cos * (inner + (radius - inner) * length), centerY + sin * (inner + (radius - inner) * length));
  }
  context.stroke();
  context.fillStyle = options.color;
  const glyphRadius = (radius + inner) / 2;
  const glyphSize = Math.max(1.5, (radius - inner) * 0.7);
  for (let index = 0; index < glyphs; index += 1) {
    const angle = rotation + (index + 0.5) * Math.PI * 2 / glyphs;
    const x = centerX + Math.cos(angle) * glyphRadius;
    const y = centerY + Math.sin(angle) * glyphRadius;
    context.beginPath();
    context.moveTo(x + Math.cos(angle) * glyphSize, y + Math.sin(angle) * glyphSize);
    context.lineTo(x + Math.cos(angle + 2.4) * glyphSize, y + Math.sin(angle + 2.4) * glyphSize);
    context.lineTo(x + Math.cos(angle - 2.4) * glyphSize, y + Math.sin(angle - 2.4) * glyphSize);
    context.closePath();
    context.fill();
  }
  context.restore();
}

/** Draws text with extra spacing between characters (canvas letterSpacing is not available on WeChat). */
export function drawSpacedText(
  context: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  characterWidth: number,
  spacing: number,
): void {
  const characters = Array.from(text);
  const totalWidth = characters.length * characterWidth + (characters.length - 1) * spacing;
  context.textAlign = "center";
  characters.forEach((character, index) => {
    context.fillText(character, centerX - totalWidth / 2 + characterWidth / 2 + index * (characterWidth + spacing), y);
  });
}

const LINE_START_FORBIDDEN = new Set(["%", "，", "。", "、", "；", "：", "）", "”", "！", "？", ",", ".", ")"]);

/** Wraps text by character count (CJK-friendly, no measureText dependency). */
export function drawWrappedText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  maxLines: number,
  lineGap = 3,
): number {
  if (!text || maxWidth <= 0) return 0;
  const charactersPerLine = Math.max(1, Math.floor(maxWidth / fontSize));
  const characters = Array.from(text);
  let lines = 0;
  for (let line = 0; line < maxLines && characters.length > 0; line += 1) {
    let count = Math.min(charactersPerLine, characters.length);
    // Keep closing punctuation and percent signs on the line they belong to.
    while (count < characters.length && LINE_START_FORBIDDEN.has(characters[count]!)) count += 1;
    const value = characters.splice(0, count).join("");
    context.fillText(value, x, y + line * (fontSize + lineGap), maxWidth);
    lines += 1;
  }
  return lines;
}
