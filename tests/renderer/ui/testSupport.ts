import type { BattleResult, BattleSnapshot } from "../../../src/core/battle";
import { calculatePlayerStats } from "../../../src/core/stats";
import type { UiViewport } from "../../../src/renderer/ui/UiLayout";

export function createSnapshot(overrides: Partial<BattleSnapshot> = {}): BattleSnapshot {
  return {
    outcome: "running",
    elapsedSeconds: 62,
    waveId: "early_growth",
    arena: { widthPx: 2400, heightPx: 2400, obstacles: [] },
    spawnRifts: [],
    spawnPoints: [],
    player: {
      position: { x: 1200, y: 1200 },
      heading: { x: 1, y: 0 },
      currentHp: 72,
      maxHp: 100,
      level: 4,
      experience: 12,
      experienceToNextLevel: 40,
      stats: calculatePlayerStats({ playerLevel: 4 }),
      skills: [],
    },
    enemies: [],
    weapons: [],
    plants: [],
    attacks: [],
    experienceOrbs: [],
    eliteDrops: [],
    damageTexts: [],
    ...overrides,
  };
}

export function createViewport(): UiViewport {
  return {
    width: 667,
    height: 375,
    dpr: 2,
    safeAreaTop: 20,
    menuButtonRect: { x: 550, y: 8, width: 105, height: 32 },
  };
}

export function createResult(outcome: "victory" | "defeat"): BattleResult {
  return {
    outcome,
    survivalSeconds: 480,
    finalLevel: 24,
    killCount: 456,
    metaGoldEarned: 123,
    completedTaskCount: 3,
    timedOutTaskCount: 1,
    completedTaskIds: ["t_zone"],
    timedOutTaskIds: ["t_crystal"],
    damageBySource: { weapon: 1000, reflection: 250, plant: 500 },
    damageSharePct: { weapon: 57, reflection: 14, plant: 29 },
    damageTakenBySource: { collision: 0, projectile: 0, boss_red_area: 0, self_destruct: 0 },
    damageByWeapon: { w_missile: 400, w_beam: 600 },
    weaponDamageSharePct: { w_missile: 23, w_beam: 34 },
    peakVisibleEntityCount: 35,
    bossRedAreaAttackCount: 4,
    bossRedAreaHitCount: 0,
    bossRedAreaMitigatedHitCount: 0,
  };
}

export function createMockContext(
  onMethod?: (method: string, args: readonly unknown[]) => void,
): {
  readonly context: CanvasRenderingContext2D;
  readonly shadowBlurWrites: number;
} {
  let shadowBlurWrites = 0;
  const methods = new Set([
    "arc",
    "beginPath",
    "closePath",
    "drawImage",
    "fill",
    "fillRect",
    "fillText",
    "lineTo",
    "moveTo",
    "quadraticCurveTo",
    "restore",
    "save",
    "scale",
    "setLineDash",
    "setTransform",
    "stroke",
    "strokeRect",
    "strokeText",
    "translate",
    "rotate",
  ]);
  const gradient = { addColorStop: () => undefined };
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, property) {
      if (property === "createLinearGradient" || property === "createRadialGradient") return () => gradient;
      if (typeof property === "string" && methods.has(property)) {
        return (...args: unknown[]) => onMethod?.(property, args);
      }
      return undefined;
    },
    set(target, property, value) {
      if (property === "shadowBlur") shadowBlurWrites += 1;
      target[String(property)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return {
    context,
    get shadowBlurWrites() {
      return shadowBlurWrites;
    },
  };
}

export function rectanglesOverlap(
  first: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  second: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): boolean {
  return first.x < second.x + second.width && first.x + first.width > second.x &&
    first.y < second.y + second.height && first.y + first.height > second.y;
}
