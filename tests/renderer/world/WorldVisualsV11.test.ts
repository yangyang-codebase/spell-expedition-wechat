import { describe, expect, it } from "vitest";
import { game, waves } from "../../../src/config";
import { BattleEngine, type BattleEnemySnapshot, type BattleSnapshot } from "../../../src/core/battle";
import { calculatePlayerStats } from "../../../src/core/stats";
import { WorldRenderer, type CreateOffscreenCanvas } from "../../../src/renderer/world";

describe("V1.1 world visuals", () => {
  it("never exceeds the configured particle budget during a dense late-game fight", () => {
    const engine = new BattleEngine({ seed: 20261125, autoPlay: true, skillLoadout: ["s_demon", "s_life"] });
    const stats = (engine as unknown as { playerStats: { maxHp: number; setCurrentHp(value: number): void } }).playerStats;
    (engine as unknown as { damagePlayer(...args: unknown[]): void }).damagePlayer = () => undefined;
    const { context } = createContext();
    const renderer = new WorldRenderer(context, viewport());
    renderer.setPresentation({ ...game.presentation.quality.low, screenShake: true, damageNumbers: true, particleBudget: game.presentation.quality.low.particleBudget });
    let peak = 0;
    const frameSeconds = 1 / 30;
    const targetDurationSec = 240;
    const maximumFrames = Math.ceil(targetDurationSec / frameSeconds) + 1;
    let frameCount = 0;
    while (engine.elapsed < targetDurationSec && frameCount < maximumFrames) {
      stats.setCurrentHp(stats.maxHp);
      engine.advance(frameSeconds);
      renderer.render(engine.getSnapshot({ interpolate: true }), frameSeconds);
      peak = Math.max(peak, renderer.particleCount);
      frameCount += 1;
    }
    expect(engine.elapsed).toBeGreaterThanOrEqual(targetDurationSec);
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(game.presentation.quality.low.particleBudget);
  });

  it("skips damage numbers and camera shake when they are switched off", () => {
    const texts: string[] = [];
    let playerY: number | undefined;
    let renderer: WorldRenderer;
    const { context } = createContext((method, args) => {
      if (method === "fillText") texts.push(String(args[0]));
      if (method === "drawImage" && args[0] === renderer.sprites.get("player")) playerY = Number(args[2]);
    });
    renderer = new WorldRenderer(context, viewport());
    renderer.setPresentation({ screenShake: false, damageNumbers: false, particleBudget: 60, ambientParticles: false });
    const base = createSnapshot();
    renderer.render(base, 0);
    const restingY = playerY;
    renderer.render({
      ...base,
      player: { ...base.player, currentHp: 40 },
      damageTexts: [{ id: "d1", position: { x: 1210, y: 1200 }, damage: 123, source: "weapon", critical: true, secondsRemaining: 0.5 }],
    }, 0);
    expect(texts).not.toContain("123");
    expect(playerY).toBe(restingY);
  });

  it("does not draw enemies far outside the camera", () => {
    let renderer: WorldRenderer;
    let stalkerDraws = 0;
    const { context } = createContext((method, args) => {
      if (method !== "drawImage") return;
      if (args[0] === renderer.sprites.get("enemy-stalker") || args[0] === renderer.sprites.get("enemy-stalker-left")) stalkerDraws += 1;
    });
    renderer = new WorldRenderer(context, viewport());
    const near = enemy("near", 1300, 1200);
    const far = enemy("far", 2200, 300);
    renderer.render(createSnapshot({ enemies: [near, far] }), 1 / 60);
    expect(stalkerDraws).toBe(1);
  });

  it("draws the awakened Boss, its locked charge lane, and the transition shockwave", () => {
    let renderer: WorldRenderer;
    let awakenedDraws = 0;
    let laneFills = 0;
    const { context } = createContext((method, args) => {
      if (method === "drawImage" && (args[0] === renderer.sprites.get("enemy-boss-awakened") ||
        args[0] === renderer.sprites.get("enemy-boss-awakened-left"))) awakenedDraws += 1;
      if (method === "fillRect" && Number(args[0]) === 0 && Number(args[3]) === 88) laneFills += 1;
    });
    renderer = new WorldRenderer(context, viewport());
    const boss: BattleEnemySnapshot = {
      ...enemy("boss", 1400, 1200),
      kind: "boss",
      typeId: waves.boss.id,
      radiusPx: waves.boss.radiusPx,
      currentHp: 40000,
      maxHp: waves.boss.health,
      boss: {
        phase: 2,
        transitionSecondsRemaining: 1,
        transitionDurationSeconds: waves.boss.phaseTwo.transitionSec,
        charge: {
          state: "windup",
          from: { x: 1400, y: 1200 },
          to: { x: 900, y: 1200 },
          secondsRemaining: 0.5,
          windupSeconds: waves.boss.phaseTwo.charge.windupSec,
          widthPx: waves.boss.radiusPx * 2,
        },
      },
    };
    expect(() => renderer.render(createSnapshot({ enemies: [boss] }), 1 / 60)).not.toThrow();
    expect(awakenedDraws).toBe(1);
    expect(laneFills).toBe(1);
  });

  it("draws each new Boss hazard with Canvas geometry and never enables shadowBlur", () => {
    let geometryCalls = 0;
    let shadowBlurWrites = 0;
    const gradient = { addColorStop: () => undefined };
    const target: Record<string, unknown> = {};
    const context = new Proxy(target, {
      get(current, property) {
        if (property === "createLinearGradient" || property === "createRadialGradient") return () => gradient;
        if (typeof property !== "string") return undefined;
        if (property in current) return current[property];
        return (..._args: unknown[]) => {
          if (["lineTo", "arc", "fill", "stroke"].includes(property)) geometryCalls += 1;
        };
      },
      set(current, property, value) {
        if (property === "shadowBlur") shadowBlurWrites += 1;
        current[String(property)] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const renderer = new WorldRenderer(context, viewport());
    const boss = {
      ...enemy("boss-hazards", 1300, 1200), kind: "boss" as const,
      typeId: waves.boss.id, radiusPx: waves.boss.radiusPx,
      boss: { phase: 2 as const, transitionSecondsRemaining: 0, transitionDurationSeconds: waves.boss.phaseTwo.transitionSec },
    };
    const hazards = (["fissure", "meteor", "lava_pool", "collapse"] as const).map((kind) => ({
      id: `hazard-${kind}`, sourceId: boss.id, kind,
      phase: kind === "lava_pool" ? "impact" as const : "warning" as const,
      position: { x: 1300, y: 1200 },
      radiusPx: kind === "fissure" ? waves.boss.skills.fissure.lengthPx :
        kind === "collapse" ? waves.boss.skills.collapse.radiusPx : waves.boss.skills.meteor.radiusPx,
      rotationDeg: kind === "fissure" ? waves.boss.skills.fissure.followupRotationDeg : 0,
      secondsRemaining: 0.5,
      durationSeconds: kind === "fissure" ? waves.boss.skills.fissure.warningSec :
        kind === "collapse" ? waves.boss.skills.collapse.warningSec : waves.boss.skills.meteor.warningSec,
    }));
    expect(() => renderer.render(createSnapshot({ enemies: [boss], bossHazards: hazards }), 1 / 60)).not.toThrow();
    expect(geometryCalls).toBeGreaterThan(20);
    expect(shadowBlurWrites).toBe(0);
  });
});

function enemy(id: string, x: number, y: number): BattleEnemySnapshot {
  return {
    id, kind: "normal", typeId: "stalker", position: { x, y }, radiusPx: 14,
    currentHp: 100, maxHp: 100, healthMultiplier: 1,
  };
}

function viewport(): { viewportWidthPx: number; viewportHeightPx: number; devicePixelRatio: number; createOffscreenCanvas: CreateOffscreenCanvas } {
  return {
    viewportWidthPx: 667,
    viewportHeightPx: 375,
    devicePixelRatio: 1,
    createOffscreenCanvas: (width, height) => ({ width, height, getContext: () => createContext().context }),
  };
}

function createSnapshot(overrides: Partial<BattleSnapshot> = {}): BattleSnapshot {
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

function createContext(onMethod?: (method: string, args: readonly unknown[]) => void): { context: CanvasRenderingContext2D } {
  const gradient = { addColorStop: () => undefined };
  const target: Record<string, unknown> = {};
  const context = new Proxy(target, {
    get(current, property) {
      if (property === "createLinearGradient" || property === "createRadialGradient") return () => gradient;
      if (typeof property !== "string") return undefined;
      if (property in current) return current[property];
      return (...args: unknown[]) => onMethod?.(property, args);
    },
    set(current, property, value) {
      current[String(property)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { context };
}
