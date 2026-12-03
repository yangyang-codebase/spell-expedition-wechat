/**
 * "暗黑遗迹符文" design tokens. See docs/v1.1/4-视觉规范.md.
 * Warm colors belong to the player; blood, rot, and curse colors belong to enemies.
 */
export const RUIN = Object.freeze({
  abyss: "#0E0B0A",
  soot: "#17120F",
  stone: "#2A2320",
  stoneLight: "#3A302A",
  bone: "#E9DCC2",
  boneMuted: "#A89C86",
  ember: "#F2A93B",
  emberHot: "#FFD27A",
  blood: "#8E1B1B",
  bloodBright: "#D23A2A",
  rot: "#5C6B3A",
  rotBright: "#9AAE52",
  curse: "#6B5A8E",
  curseBright: "#A58BE0",
  gold: "#C9A24A",
  goldBright: "#E8C76A",
  soul: "#8FE3D0",
  iron: "#3B3430",
  ironEdge: "#6E6358",
});

export const RARITY_COLORS = Object.freeze({
  common: "#CFC3AC",
  rare: "#6FA8C9",
  epic: RUIN.curseBright,
  legendary: RUIN.goldBright,
});

export const SKILL_COLORS: Readonly<Record<string, string>> = Object.freeze({
  s_demon: RUIN.bloodBright,
  s_holy: RUIN.goldBright,
  s_life: RUIN.rotBright,
});

export const WEAPON_COLORS: Readonly<Record<string, string>> = Object.freeze({
  w_missile: RUIN.curseBright,
  w_fireball: RUIN.ember,
  w_pulse: RUIN.gold,
  w_meteor: "#E07A3A",
  w_sword: RUIN.bone,
  w_beam: "#B79CFF",
});

const SERIF_STACK = "\"Songti SC\", \"STSong\", \"SimSun\", \"Noto Serif CJK SC\", serif";
const SANS_STACK = "system-ui, \"PingFang SC\", \"Microsoft YaHei\", sans-serif";

/** Carved serif for titles, card names, and large result text (13px and up). */
export function titleFont(sizePx: number, weight = 700): string {
  return `${weight} ${sizePx}px ${SERIF_STACK}`;
}

/** System sans for body text and numbers. */
export function bodyFont(sizePx: number, weight = 400): string {
  return `${weight} ${sizePx}px ${SANS_STACK}`;
}

/** Converts a hex color to rgba() with the given alpha. */
export function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${Math.max(0, Math.min(1, alpha))})`;
}
