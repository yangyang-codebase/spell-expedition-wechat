import { describe, expect, it } from "vitest";
import { waves, weapons as weaponsConfig } from "../../../src/config";
import type { BattleAttackSnapshot, BattleSnapshot } from "../../../src/core/battle";
import { calculatePlayerStats } from "../../../src/core/stats";
import {
  WorldRenderer,
  screenEdgePoint,
  worldToScreen,
  type CreateOffscreenCanvas,
} from "../../../src/renderer/world";

describe("world renderer", () => {
  it("orients the north ancient road toward the north spawn nest", () => {
    const rotations: number[] = [];
    const mainContext = createMockContext((method, args) => {
      if (method === "rotate") rotations.push(Number(args[0]));
    });
    const renderer = new WorldRenderer(mainContext.context, {
      viewportWidthPx: 667,
      viewportHeightPx: 375,
      devicePixelRatio: 1,
      createOffscreenCanvas: createOffscreenCanvas(),
    });

    renderer.render(createSnapshot({
      player: {
        ...createSnapshot().player,
        position: { x: 1200, y: 1200 },
      },
    }), 1 / 60);

    expect(rotations[0]).toBeCloseTo(-Math.PI);
    expect(rotations[0]).not.toBeCloseTo(0);
  });

  it("initializes the offscreen sprite cache once and never writes main-loop shadowBlur", () => {
    const mainContext = createMockContext();
    let offscreenCanvasCount = 0;
    const renderer = new WorldRenderer(mainContext.context, {
      viewportWidthPx: 667,
      viewportHeightPx: 375,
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

  it("draws the arena edge, configured pillars, and a warning rift without shadowBlur", () => {
    const arcCenters: { x: number; y: number }[] = [];
    let terrainGroupDraws = 0;
    let terrainTileDraws = 0;
    const countdownLabels: string[] = [];
    let renderer: WorldRenderer;
    const mainContext = createMockContext((method, args) => {
      if (method === "arc") {
        arcCenters.push({ x: Number(args[0]), y: Number(args[1]) });
      }
      if (method === "drawImage" && (args[0] === renderer.sprites.get("ruined_wall") || args[0] === renderer.sprites.get("deadwood"))) {
        terrainGroupDraws += 1;
      }
      if (method === "drawImage" && args[0] === renderer.sprites.get("terrain")) {
        terrainTileDraws += 1;
      }
      if (method === "fillText") countdownLabels.push(String(args[0]));
    });
    renderer = new WorldRenderer(mainContext.context, {
      viewportWidthPx: 667,
      viewportHeightPx: 375,
      devicePixelRatio: 1,
      createOffscreenCanvas: createOffscreenCanvas(),
    });
    const snapshot = createSnapshot({
      player: {
        ...createSnapshot().player,
        position: { x: 1200, y: 1200 },
      },
      arena: {
        widthPx: 2400,
        heightPx: 2400,
        obstacles: waves.simulation.arenaObstacles,
      },
      spawnRifts: [{
        id: "rift-1",
        position: { x: 1220, y: 1200 },
        radiusPx: waves.simulation.spawnRifts.normalRadiusPx,
        type: "normal",
        secondsRemaining: waves.simulation.spawnRifts.normalWarningSec / 2,
        durationSeconds: waves.simulation.spawnRifts.normalWarningSec,
      }],
      spawnPoints: waves.simulation.arenaSpawnPoints.map((spawnPoint, index) => ({
        id: spawnPoint.id,
        position: { x: spawnPoint.x, y: spawnPoint.y },
        active: index === 0,
      })),
      enemies: [{
        id: "bomber-armed", kind: "normal", typeId: "bomber",
        position: { x: 1200, y: 1200 }, radiusPx: 16, currentHp: 95, maxHp: 95, healthMultiplier: 1,
        selfDestruct: {
          state: "primed",
          secondsRemaining: waves.simulation.selfDestruct.fuseSeconds / 2,
          durationSeconds: waves.simulation.selfDestruct.fuseSeconds,
          blastRadiusPx: waves.simulation.selfDestruct.blastRadiusPx,
        },
      }],
    });

    renderer.render(snapshot, 1 / 60);

    // Terrain groups outside the camera (plus a cull margin) are skipped.
    const visibleGroups = waves.simulation.arenaTerrainGroups.filter((group) => {
      const size = group.kind === "ruined_wall"
        ? waves.simulation.arenaVisuals.wallSpriteSizePx
        : waves.simulation.arenaVisuals.deadwoodSpriteSizePx;
      return Math.abs(group.x - 1200) <= 667 / 2 + 96 + size && Math.abs(group.y - 1200) <= 375 / 2 + 96 + size;
    });
    expect(terrainGroupDraws).toBe(visibleGroups.length);
    expect(terrainTileDraws).toBeGreaterThan(0);
    expect(countdownLabels).toContain("1.0");
    expect(arcCenters).toContainEqual({ x: 333.5, y: 187.5 });
    expect(mainContext.shadowBlurWrites).toBe(0);
  });

  it("draws the opening sword sweep and sword-body paths without shadowBlur", () => {
    const calls: { method: string; args: readonly unknown[] }[] = [];
    const mainContext = createMockContext((method, args) => calls.push({ method, args }));
    const renderer = new WorldRenderer(mainContext.context, {
      viewportWidthPx: 667,
      viewportHeightPx: 375,
      devicePixelRatio: 1,
      createOffscreenCanvas: createOffscreenCanvas(),
    });
    const sword = weaponsConfig.weapons.find(({ id }) => id === "w_sword")!;
    const snapshot = createSnapshot({
      attacks: [{
        id: "sword-sector",
        kind: "weapon",
        position: { x: 1300, y: 1200 },
        origin: { x: 1200, y: 1200 },
        targetPosition: { x: 1300, y: 1200 },
        targetId: "",
        sizePx: sword.size.basePx,
        secondsRemaining: waves.simulation.swordVisualLifetimeSec,
        phase: "pending",
        weaponId: "w_sword",
        attackKind: "sword",
      }],
    });

    renderer.render(snapshot, 1 / 60);

    const origin = { x: 333.5, y: 187.5 };
    const halfArc = sword.slashArcDeg! * Math.PI / 360;
    const sectorArc = calls.find(({ method, args }) =>
      method === "arc" && args[0] === origin.x && args[1] === origin.y &&
      args[2] === sword.size.basePx &&
      Math.abs(Number(args[3]) + halfArc) < Number.EPSILON * 16 &&
      Math.abs(Number(args[4]) + halfArc) < Number.EPSILON * 16,
    );
    const sectorStartIndex = calls.findIndex(({ method, args }) =>
      method === "moveTo" && args[0] === origin.x && args[1] === origin.y,
    );
    const sectorTail = calls.slice(sectorStartIndex, sectorStartIndex + 4).map(({ method }) => method);

    expect(sectorArc).toBeDefined();
    expect(sectorTail).toEqual(["moveTo", "arc", "closePath", "fill"]);
    expect(calls).toContainEqual({ method: "lineTo", args: [sword.size.basePx, 0] });
    expect(calls.some(({ method }) => method === "rotate")).toBe(true);
    expect(calls.some(({ method }) => method === "fillRect")).toBe(true);
    expect(mainContext.shadowBlurWrites).toBe(0);
  });

  it("maps world positions to logical screen coordinates around the camera", () => {
    expect(worldToScreen(110, 190, 100, 200, 667, 375)).toEqual({
      x: 343.5,
      y: 177.5,
    });
    expect(worldToScreen(100, 200, 100, 200, 667, 375, { x: 4, y: -3 })).toEqual({
      x: 337.5,
      y: 184.5,
    });
    expect(screenEdgePoint(1, 0, 667, 375)).toEqual({ x: 643, y: 187.5 });
    expect(screenEdgePoint(0, -1, 667, 375)).toEqual({ x: 333.5, y: 24 });
    expect(screenEdgePoint(0, -1, 667, 375, 72)).toEqual({ x: 333.5, y: 72 });
    expect(screenEdgePoint(0, 0, 667, 375)).toBeUndefined();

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
    expect(transform).toEqual([3.2, 0, 0, 3.2, 0, 0]);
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
    expect(translations).toContainEqual([163.5, 187.5]);
    renderer.resize(667, 375, 1, 72);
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
    expect(translations).toContainEqual([333.5, 72]);
  });

  it("keeps a 375px logical height while widening the camera on an 844×390 screen", () => {
    let backgroundRect: readonly unknown[] | undefined;
    let transform: readonly unknown[] | undefined;
    const mainContext = createMockContext((method, args) => {
      if (method === "setTransform") transform = args;
      if (method === "fillRect" && backgroundRect === undefined) backgroundRect = args;
    });
    const renderer = new WorldRenderer(mainContext.context, {
      viewportWidthPx: 844,
      viewportHeightPx: 390,
      devicePixelRatio: 2,
      createOffscreenCanvas: createOffscreenCanvas(),
    });

    renderer.render(createSnapshot(), 1 / 60);

    expect(transform).toEqual([2.08, 0, 0, 2.08, 0, 0]);
    expect(backgroundRect?.[0]).toBe(0);
    expect(backgroundRect?.[1]).toBe(0);
    expect(backgroundRect?.[2]).toBeCloseTo(844 / (390 / 375));
    expect(backgroundRect?.[3]).toBe(375);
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
      viewportWidthPx: 667,
      viewportHeightPx: 375,
      devicePixelRatio: 1,
      createOffscreenCanvas: createOffscreenCanvas(),
    });
    const snapshot = createSnapshot();
    const normal = {
      id: "enemy-1", kind: "normal" as const, typeId: "stalker",
      position: { x: 1220, y: 1200 }, radiusPx: 12, currentHp: 100, maxHp: 100,
      healthMultiplier: 1,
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
      viewportWidthPx: 667,
      viewportHeightPx: 375,
      devicePixelRatio: 2,
      createOffscreenCanvas: createOffscreenCanvas(),
    });
    const snapshot = createSnapshot({
      enemies: Array.from({ length: 120 }, (_, index) => ({
        id: `enemy-${index}`,
        kind: index === 0 ? "boss" : index % 24 === 0 ? "elite" : "normal",
        typeId: ["stalker", "raider", "ranger", "charger"][index % 4]!,
        position: { x: 1000 + index * 3, y: 1000 + (index % 11) * 7 },
        radiusPx: 12,
        currentHp: 70,
        maxHp: 100,
        healthMultiplier: 1,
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
        "w_fireball",
        "w_pulse",
        "w_meteor",
        "w_sword",
        "w_beam",
      ].map((weaponId) => ({
        weaponId,
        level: 4,
        position: { x: 1200, y: 1200 },
        sizePx: 240,
        damageMultiplier: 8,
      })),
      attacks: [
        "missile",
        "fireball",
        "pulse",
        "meteor",
        "sword",
        "beam",
      ].map((attackKind, index): BattleAttackSnapshot => ({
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
          "w_fireball",
          "w_pulse",
          "w_meteor",
          "w_sword",
          "w_beam",
        ][index],
        attackKind: attackKind as
          | "missile"
          | "fireball"
          | "pulse"
          | "meteor"
          | "sword"
          | "beam",
      })).concat([{
        id: "fireball-impact",
        kind: "weapon" as const,
        position: { x: 610, y: 610 },
        origin: { x: 600, y: 600 },
        targetPosition: { x: 610, y: 610 },
        targetId: "",
        sizePx: weaponsConfig.weapons.find(({ id }) => id === "w_fireball")!.size.basePx,
        projectileRadiusPx: weaponsConfig.weapons.find(({ id }) => id === "w_fireball")!.projectileRadiusPx,
        secondsRemaining: 0.1,
        lifetimeSeconds: weaponsConfig.weapons.find(({ id }) => id === "w_fireball")!.explosionVisualDurationSec,
        phase: "impact" as const,
        weaponId: "w_fireball",
        attackKind: "fireball" as const,
      }]),
      experienceOrbs: Array.from({ length: 24 }, (_, index) => ({
        id: `xp-${index}`,
        position: { x: 300 + index, y: 300 },
        value: 10,
        visualRadiusPx: waves.simulation.experienceOrbMerge.visualRadiusBasePx,
        visualAlphaPct: waves.simulation.experienceOrbMerge.visualAlphaBasePct,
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
      viewportWidthPx: 667,
      viewportHeightPx: 375,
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
    arena: { widthPx: 2400, heightPx: 2400, obstacles: [] },
    spawnRifts: [],
    spawnPoints: [],
    player: {
      position: { x: 1200, y: 1200 },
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
    "bezierCurveTo",
    "clearRect",
    "closePath",
    "drawImage",
    "ellipse",
    "fill",
    "fillRect",
    "fillText",
    "lineTo",
    "moveTo",
    "quadraticCurveTo",
    "restore",
    "rotate",
    "save",
    "scale",
    "setLineDash",
    "setTransform",
    "stroke",
    "strokeRect",
    "strokeText",
    "translate",
  ]);
  const target: Record<string, unknown> = {};
  const gradient = { addColorStop: () => {} };
  const context = new Proxy(target, {
    get(_target, property) {
      if (property === "createRadialGradient" || property === "createLinearGradient") {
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
