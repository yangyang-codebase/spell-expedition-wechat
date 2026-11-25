import { describe, expect, it } from "vitest";
import type { BattleSnapshot } from "../../../src/core/battle";
import { calculatePlayerStats } from "../../../src/core/stats";
import {
  WorldRenderer,
  screenEdgePoint,
  worldToScreen,
  type CreateOffscreenCanvas,
} from "../../../src/renderer/world";

describe("world renderer", () => {
  it("initializes the offscreen sprite cache once and never writes main-loop shadowBlur", () => {
    const mainContext = createMockContext();
    let offscreenCanvasCount = 0;
    const renderer = new WorldRenderer(mainContext.context, {
      viewportWidthPx: 375,
      viewportHeightPx: 667,
      devicePixelRatio: 3,
      createOffscreenCanvas: createOffscreenCanvas(() => {
        offscreenCanvasCount += 1;
      }),
    });
    const initializedCanvasCount = offscreenCanvasCount;

    renderer.render(createSnapshot(), 1 / 60);
    renderer.render(createSnapshot({ elapsedSeconds: 1 }), 1 / 60);

    expect(renderer.devicePixelRatio).toBe(2);
    expect(initializedCanvasCount).toBeGreaterThan(0);
    expect(offscreenCanvasCount).toBe(initializedCanvasCount);
    expect(renderer.sprites.size).toBe(initializedCanvasCount);
    expect(mainContext.shadowBlurWrites).toBe(0);
  });

  it("maps world positions to logical screen coordinates around the camera", () => {
    expect(worldToScreen(110, 190, 100, 200, 375, 667)).toEqual({
      x: 197.5,
      y: 323.5,
    });
    expect(worldToScreen(100, 200, 100, 200, 375, 667, { x: 4, y: -3 })).toEqual({
      x: 191.5,
      y: 330.5,
    });
    expect(screenEdgePoint(1, 0, 375, 667)).toEqual({ x: 351, y: 333.5 });
    expect(screenEdgePoint(0, -1, 375, 667)).toEqual({ x: 187.5, y: 24 });
    expect(screenEdgePoint(0, -1, 375, 667, 72)).toEqual({ x: 187.5, y: 72 });
    expect(screenEdgePoint(0, 0, 375, 667)).toBeUndefined();

    let transform: readonly unknown[] = [];
    const translations: (readonly unknown[])[] = [];
    const mainContext = createMockContext((method, args) => {
      if (method === "setTransform") {
        transform = args;
      }
      if (method === "translate") {
        translations.push(args);
      }
    });
    const renderer = new WorldRenderer(mainContext.context, {
      viewportWidthPx: 300,
      viewportHeightPx: 600,
      devicePixelRatio: 3,
      createOffscreenCanvas: createOffscreenCanvas(),
    });
    renderer.render(createSnapshot(), 1 / 60);
    expect(transform).toEqual([1.6, 0, 0, 1.6, 0, 0]);
    renderer.render(createSnapshot({
      task: {
        id: "t_zone",
        name: "区域任务",
        position: { x: 900, y: 200 },
        radiusPx: 60,
        round: 1,
        directionFromPlayer: { x: 1, y: 0 },
        secondsRemaining: 30,
        progress: 0,
        requiredProgress: 1,
      },
    }), 1 / 60);
    expect(translations).toContainEqual([351, 375]);
    renderer.resize(375, 667, 1, 72);
    renderer.render(createSnapshot({
      task: {
        id: "t_zone",
        name: "区域任务",
        position: { x: 600, y: 200 },
        radiusPx: 60,
        round: 1,
        directionFromPlayer: { x: 0, y: -1 },
        secondsRemaining: 30,
        progress: 0,
        requiredProgress: 1,
      },
    }), 1 / 60);
    expect(transform).toEqual([1, 0, 0, 1, 0, 0]);
    expect(translations).toContainEqual([187.5, 72]);
  });

  it("shakes only for player damage and large enemy deaths, and resets visual history", () => {
    let playerY = 0;
    let flashes = 0;
    const main = createMockContext((method, args) => {
      if (method !== "drawImage") return;
      if (args[0] === renderer.sprites.get("player")) playerY = Number(args[2]);
      if (args[0] === renderer.sprites.get("hit-flash")) flashes += 1;
    });
    const renderer = new WorldRenderer(main.context, {
      viewportWidthPx: 375,
      viewportHeightPx: 667,
      devicePixelRatio: 1,
      createOffscreenCanvas: createOffscreenCanvas(),
    });
    const snapshot = createSnapshot();
    const normal = {
      id: "enemy-1", kind: "normal" as const, typeId: "stalker",
      position: { x: 620, y: 600 }, radiusPx: 12, currentHp: 100, maxHp: 100,
    };
    const elite = { ...normal, id: "enemy-2", kind: "elite" as const };
    renderer.render({ ...snapshot, enemies: [normal, elite] }, 0);
    const centeredY = playerY;
    renderer.render({ ...snapshot, enemies: [{ ...normal, currentHp: 50 }, elite] }, 0);
    expect(playerY).toBe(centeredY);
    expect(flashes).toBe(1);
    renderer.render({ ...snapshot, enemies: [elite] }, 0);
    expect(playerY).toBe(centeredY);
    renderer.render(snapshot, 0);
    expect(playerY - centeredY).toBeCloseTo(5 * 0.7 * 0.72);
    const hurtPlayer = { ...snapshot.player, currentHp: 75 };
    renderer.render({
      ...snapshot, player: hurtPlayer, enemies: [elite, normal],
      damageTexts: [{ id: "damage-1", position: normal.position, damage: 9,
        source: "weapon", critical: false, secondsRemaining: 0.5 }],
    }, 0);
    expect(playerY - centeredY).toBeCloseTo(5 * 0.72);
    renderer.render({ ...snapshot, player: hurtPlayer, enemies: [elite, { ...normal, currentHp: 70 }] }, 0);
    expect(flashes).toBe(2);
    renderer.reset();
    expect(renderer.getDamageTextPoolStatistics()).toEqual({ active: 0, available: 1, created: 1 });
    renderer.render({ ...snapshot, player: { ...hurtPlayer, currentHp: 20 },
      enemies: [{ ...normal, currentHp: 20 }] }, 0);
    expect(playerY).toBe(centeredY);
    expect(flashes).toBe(2);
  });

  it("renders a dense battle snapshot without throwing or exceeding the frame budget", () => {
    const mainContext = createMockContext();
    const renderer = new WorldRenderer(mainContext.context, {
      viewportWidthPx: 375,
      viewportHeightPx: 667,
      devicePixelRatio: 2,
      createOffscreenCanvas: createOffscreenCanvas(),
    });
    const snapshot = createSnapshot({
      enemies: Array.from({ length: 120 }, (_, index) => ({
        id: `enemy-${index}`,
        kind: index === 0 ? "boss" : index % 24 === 0 ? "elite" : "normal",
        typeId: ["stalker", "raider", "ranger", "charger"][index % 4]!,
        position: { x: 400 + index * 3, y: 400 + (index % 11) * 7 },
        radiusPx: 12,
        currentHp: 70,
        maxHp: 100,
        ...(index === 0
          ? {
              bossWarning: {
                position: { x: 450, y: 430 },
                radiusPx: 142,
                secondsRemaining: 0.5,
              },
            }
          : {}),
      })),
      plants: Array.from({ length: 8 }, (_, index) => ({
        id: `plant-${index}`,
        position: { x: 350 + index * 24, y: 500 },
        radiusMultiplier: 1.8,
        secondsRemaining: 12,
      })),
      weapons: [
        "w_missile",
        "w_orbs",
        "w_pulse",
        "w_meteor",
        "w_sword",
        "w_beam",
      ].map((weaponId) => ({
        weaponId,
        level: 4,
        position: { x: 600, y: 600 },
        sizePx: 240,
        damageMultiplier: 8,
        orbitingPositions: [{ x: 665, y: 600 }, { x: 535, y: 600 }],
      })),
      attacks: [
        "missile",
        "orb",
        "pulse",
        "meteor",
        "sword",
        "beam",
      ].map((attackKind, index) => ({
        id: `attack-${index}`,
        kind: "weapon" as const,
        position: { x: 600 + index, y: 600 + index },
        origin: { x: 600, y: 600 },
        targetPosition: { x: 700, y: 700 },
        targetId: `enemy-${index}`,
        sizePx: 240,
        secondsRemaining: 0.1,
        phase: "pending" as const,
        weaponId: [
          "w_missile",
          "w_orbs",
          "w_pulse",
          "w_meteor",
          "w_sword",
          "w_beam",
        ][index],
        attackKind: attackKind as
          | "missile"
          | "orb"
          | "pulse"
          | "meteor"
          | "sword"
          | "beam",
      })),
      experienceOrbs: Array.from({ length: 24 }, (_, index) => ({
        id: `xp-${index}`,
        position: { x: 300 + index, y: 300 },
        value: 10,
      })),
      eliteDrops: [
        {
          id: "magnet",
          kind: "experience_magnet" as const,
          position: { x: 500, y: 500 },
        },
        {
          id: "healing",
          kind: "healing_orb" as const,
          position: { x: 520, y: 500 },
        },
      ],
      damageTexts: Array.from({ length: 30 }, (_, index) => ({
        id: `damage-${index}`,
        position: { x: 420 + index, y: 450 },
        damage: 86,
        source: index % 2 === 0 ? "weapon" as const : "reflection" as const,
        critical: index % 7 === 0,
        secondsRemaining: 0.5,
      })),
      task: {
        id: "t_crystal",
        targetId: "crystal-1",
        name: "击碎魔力水晶",
        position: { x: 720, y: 620 },
        radiusPx: 22,
        round: 2,
        directionFromPlayer: { x: 1, y: 0 },
        secondsRemaining: 30,
        progress: 0,
        requiredProgress: 1,
        currentHealth: 500,
        maxHealth: 1000,
      },
      pendingModal: {
        type: "treasure_choice",
        cards: [],
      },
    });

    const start = performance.now();
    expect(() => renderer.render(snapshot, 1 / 60)).not.toThrow();
    const durationMs = performance.now() - start;

    expect(durationMs).toBeLessThan(1000 / 60);
    expect(mainContext.shadowBlurWrites).toBe(0);
  });

  it("reuses pooled damage text objects across snapshots", () => {
    const renderer = new WorldRenderer(createMockContext().context, {
      viewportWidthPx: 375,
      viewportHeightPx: 667,
      devicePixelRatio: 1,
      createOffscreenCanvas: createOffscreenCanvas(),
    });
    const withDamage = createSnapshot({
      damageTexts: [{
        id: "damage-1",
        position: { x: 100, y: 200 },
        damage: 28,
        source: "weapon",
        critical: false,
        secondsRemaining: 0.5,
      }],
    });

    renderer.render(withDamage, 1 / 60);
    expect(renderer.getDamageTextPoolStatistics()).toMatchObject({
      active: 1,
      available: 0,
      created: 1,
    });
    renderer.render(createSnapshot(), 1 / 60);
    expect(renderer.getDamageTextPoolStatistics()).toMatchObject({
      active: 0,
      available: 1,
      created: 1,
    });
    renderer.render(withDamage, 1 / 60);
    expect(renderer.getDamageTextPoolStatistics()).toMatchObject({
      active: 1,
      available: 0,
      created: 1,
    });
  });
});

function createSnapshot(
  overrides: Partial<BattleSnapshot> = {},
): BattleSnapshot {
  return {
    outcome: "running",
    elapsedSeconds: 0,
    waveId: "early_growth",
    player: {
      position: { x: 600, y: 600 },
      heading: { x: 1, y: 0 },
      currentHp: 100,
      maxHp: 100,
      level: 1,
      experience: 0,
      experienceToNextLevel: 20,
      stats: calculatePlayerStats({ playerLevel: 1 }),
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

function createOffscreenCanvas(onCreate: () => void = () => {}): CreateOffscreenCanvas {
  return (width, height) => {
    onCreate();
    const context = createMockContext().context;
    return {
      width,
      height,
      getContext: () => context,
    };
  };
}

function createMockContext(
  onMethod?: (method: string, args: readonly unknown[]) => void,
): {
  readonly context: CanvasRenderingContext2D;
  readonly shadowBlurWrites: number;
} {
  let shadowBlurWrites = 0;
  const methods = new Set([
    "arc",
    "beginPath",
    "clearRect",
    "closePath",
    "drawImage",
    "fill",
    "fillRect",
    "fillText",
    "lineTo",
    "moveTo",
    "restore",
    "rotate",
    "save",
    "setLineDash",
    "setTransform",
    "stroke",
    "translate",
  ]);
  const target: Record<string, unknown> = {};
  const gradient = { addColorStop: () => {} };
  const context = new Proxy(target, {
    get(_target, property) {
      if (property === "createRadialGradient") {
        return () => gradient;
      }
      if (typeof property === "string" && methods.has(property)) {
        return onMethod ? (...args: unknown[]) => onMethod(property, args) : () => {};
      }
      return undefined;
    },
    set(_target, property, value) {
      if (property === "shadowBlur") {
        shadowBlurWrites += 1;
      }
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
