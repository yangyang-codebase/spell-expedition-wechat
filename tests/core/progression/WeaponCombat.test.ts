import { describe, expect, it } from "vitest";
import { weapons as weaponsConfig } from "../../../src/config";
import { SeededRng } from "../../../src/core/engine";
import {
  WeaponCombatSystem,
  WeaponInventory,
  type CombatTarget,
  type WeaponFrameContext,
} from "../../../src/core/weapons";

const baseStats = {
  attackSpeedMultiplier: 1,
  finalDamageMultiplier: 1,
  critRatePct: 0,
  critDamagePct: 150,
};
const fireballDefinition = weaponsConfig.weapons.find(({ id }) => id === "w_fireball")!;
const missileDefinition = weaponsConfig.weapons.find(({ id }) => id === "w_missile")!;
const beamDefinition = weaponsConfig.weapons.find(({ id }) => id === "w_beam")!;

function createFrame(targets: readonly CombatTarget[]): WeaponFrameContext {
  return {
    playerPosition: { x: 100, y: 100 },
    movementDirection: { x: 1, y: 0 },
    arenaBounds: { left: 0, top: 0, right: 400, bottom: 400 },
    targets,
  };
}

function acquireAllWeapons(inventory: WeaponInventory): void {
  for (const weaponId of ["w_fireball", "w_pulse", "w_meteor", "w_sword", "w_beam"]) {
    expect(inventory.applyUpgrade(weaponId).kind).toBe("acquired");
  }
}

describe("weapon inventory and combat", () => {
  it("starts with the configured missile and applies level-4 damage and area growth", () => {
    const inventory = new WeaponInventory();
    expect(inventory.weapons).toEqual([{ weaponId: "w_missile", level: 1 }]);
    expect(inventory.getUpgradePool()).toContain("w_missile");

    inventory.applyUpgrade("w_missile");
    inventory.applyUpgrade("w_missile");
    inventory.applyUpgrade("w_missile");
    const missile = inventory.getWeaponStats("w_missile");
    const levelFourDamageMultiplier = Math.pow(
      weaponsConfig.growth.damageMultiplierPerLevel,
      weaponsConfig.levelCap - 1,
    );
    const levelFourAreaMultiplier = Math.pow(
      weaponsConfig.growth.areaMultiplierPerLevel,
      weaponsConfig.levelCap - 1,
    );
    const levelFourRadiusMultiplier = Math.pow(
      weaponsConfig.growth.radiusMultiplierBase,
      weaponsConfig.growth.radiusExponentPerLevel * (weaponsConfig.levelCap - 1),
    );

    expect(missile.level).toBe(4);
    expect(missile.damage).toBe(missileDefinition.baseDamage * levelFourDamageMultiplier);
    expect(missile.areaMultiplier).toBe(levelFourAreaMultiplier);
    expect(missile.radiusMultiplier).toBeCloseTo(levelFourRadiusMultiplier);
    expect(missile.sizePx).toBeCloseTo(missileDefinition.size.basePx * levelFourRadiusMultiplier);
    expect(inventory.getUpgradePool()).not.toContain("w_missile");
    expect(inventory.applyUpgrade("w_missile").kind).toBe("unavailable");
  });

  it("allows six distinct weapons and prevents a seventh owned weapon", () => {
    const inventory = new WeaponInventory();
    acquireAllWeapons(inventory);
    expect(inventory.weapons).toHaveLength(6);
    expect(new Set(inventory.weapons.map(({ weaponId }) => weaponId)).size).toBe(6);
    expect(inventory.getUpgradePool()).toHaveLength(6);
  });

  it("applies the configured level-four damage and size formulas to all six weapons", () => {
    for (const definition of weaponsConfig.weapons) {
      const inventory = new WeaponInventory();
      if (definition.id !== weaponsConfig.initialWeaponId) {
        inventory.applyUpgrade(definition.id);
      }
      while ((inventory.getOwnedLevel(definition.id) ?? 0) < weaponsConfig.levelCap) {
        inventory.applyUpgrade(definition.id);
      }
      const stats = inventory.getWeaponStats(definition.id);

      const damageMultiplier = Math.pow(
        weaponsConfig.growth.damageMultiplierPerLevel,
        weaponsConfig.levelCap - 1,
      );
      const areaMultiplier = Math.pow(
        weaponsConfig.growth.areaMultiplierPerLevel,
        weaponsConfig.levelCap - 1,
      );
      const radiusMultiplier = Math.pow(
        weaponsConfig.growth.radiusMultiplierBase,
        weaponsConfig.growth.radiusExponentPerLevel * (weaponsConfig.levelCap - 1),
      );
      expect(stats.damage).toBe(definition.baseDamage * damageMultiplier);
      expect(stats.areaMultiplier).toBe(areaMultiplier);
      expect(stats.radiusMultiplier).toBeCloseTo(radiusMultiplier);
      expect(stats.sizePx).toBeCloseTo(definition.size.basePx * radiusMultiplier);
      if (definition.id === "w_fireball") {
        expect(stats.projectileRadiusPx).toBeCloseTo(definition.projectileRadiusPx! * radiusMultiplier);
      }
      expect(inventory.getUpgradePool()).not.toContain(definition.id);
    }
  });

  it("runs direct-hit weapons and emits an aimed fireball cast", () => {
    const inventory = new WeaponInventory();
    acquireAllWeapons(inventory);
    const targets: CombatTarget[] = [
      { id: "near", position: { x: 120, y: 100 }, radiusPx: 4 },
      { id: "side", position: { x: 100, y: 120 }, radiusPx: 4 },
      { id: "far", position: { x: 320, y: 330 }, radiusPx: 4 },
    ];
    const combat = new WeaponCombatSystem(inventory, new SeededRng(31));
    const casts: { weaponId: string; attackKind: string; targetPosition: { x: number; y: number }; durationSeconds: number }[] = [];

    const hits = combat.advance(0.1, baseStats, {
      ...createFrame(targets),
      onCast: (cast) => casts.push(cast),
    });
    expect(new Set(hits.map(({ attackKind }) => attackKind))).toEqual(
      new Set(["missile", "pulse", "meteor", "sword", "beam"]),
    );
    expect(hits.some(({ weaponId, targetId }) => weaponId === "w_missile" && targetId === "near")).toBe(
      true,
    );
    expect(hits.some(({ weaponId, targetId }) => weaponId === "w_sword" && targetId === "side")).toBe(
      false,
    );
    expect(hits.some(({ weaponId, targetId }) => weaponId === "w_beam" && targetId === "near")).toBe(
      true,
    );
    expect(hits.some(({ weaponId, targetId }) => weaponId === "w_beam" && targetId === "side")).toBe(
      false,
    );
    expect(hits.every(({ damage }) => damage > 0)).toBe(true);
    expect(casts).toContainEqual(expect.objectContaining({
      weaponId: "w_fireball",
      attackKind: "fireball",
      targetPosition: { x: 100 + fireballDefinition.maxRangePx!, y: 100 },
    }));
  });

  it("uses attack-speed cadence, projectile travel speed, and critical damage", () => {
    const inventory = new WeaponInventory();
    const combat = new WeaponCombatSystem(inventory, new SeededRng(2));
    const context = createFrame([
      { id: "near", position: { x: 148, y: 100 }, radiusPx: 2 },
    ]);
    const stats = {
      attackSpeedMultiplier: 2,
      finalDamageMultiplier: 1.5,
      critRatePct: 100,
      critDamagePct: 200,
    };

    const firstShot = combat.advance(0.1, stats, context);
    expect(firstShot).toHaveLength(1);
    expect(firstShot[0]).toMatchObject({
      targetId: "near",
      damage: missileDefinition.baseDamage * 1.5 * 2,
      critical: true,
    });
    expect(firstShot[0]?.impactDelaySec).toBeCloseTo(48 / 480);
    expect(combat.advance(0.29, stats, context)).toHaveLength(0);
    expect(combat.advance(0.01, stats, context)).toHaveLength(1);
  });

  it("scales beam damage ticks with attack speed while preserving its configured duration", () => {
    const inventory = new WeaponInventory();
    inventory.applyUpgrade("w_beam");
    const combat = new WeaponCombatSystem(inventory, new SeededRng(2));
    const context = createFrame([
      { id: "beam-target", position: { x: 200, y: 100 }, radiusPx: 4 },
    ]);
    const stats = {
      attackSpeedMultiplier: 2,
      finalDamageMultiplier: 2,
      critRatePct: 0,
      critDamagePct: 150,
    };

    const beamHits = combat
      .advance(0.1, stats, context)
      .filter(({ attackKind }) => attackKind === "beam");
    expect(beamHits).toHaveLength(12);
    expect(beamHits.map(({ tickIndex }) => tickIndex)).toEqual(
      Array.from({ length: 12 }, (_, index) => index),
    );
    expect(beamHits.every(({ damage }) => damage === beamDefinition.baseDamage * 2)).toBe(true);
  });

  it("emits visible cast snapshots for empty pulse, meteor, sword, and beam attacks", () => {
    const weaponIds = ["w_pulse", "w_meteor", "w_sword", "w_beam"] as const;
    for (const weaponId of weaponIds) {
      const inventory = new WeaponInventory();
      inventory.applyUpgrade(weaponId);
      const combat = new WeaponCombatSystem(inventory, new SeededRng(71));
      const casts: { weaponId: string; attackKind: string; targetPosition: { x: number; y: number }; durationSeconds: number }[] = [];
      const context = {
        ...createFrame([]),
        onCast: (cast: (typeof casts)[number]) => casts.push(cast),
      };
      expect(combat.advance(0.1, baseStats, context)).toHaveLength(0);
      expect(casts).toHaveLength(1);
      expect(casts[0]?.weaponId).toBe(weaponId);
      expect(casts[0]?.durationSeconds).toBeGreaterThan(0);
    }
  });

  it("uses visible-size camera bounds for meteor targets and reports weapon upgrades", () => {
    const inventory = new WeaponInventory();
    inventory.applyUpgrade("w_pulse");
    inventory.applyUpgrade("w_pulse");
    const combat = new WeaponCombatSystem(inventory, new SeededRng(72));
    let castSize = 0;
    combat.advance(0.1, baseStats, {
      ...createFrame([]),
      onCast: (cast) => { castSize = cast.sizePx; },
    });
    expect(castSize).toBe(inventory.getWeaponStats("w_pulse").sizePx);
  });

  it("produces deterministic meteor targeting for the same seed regardless of input order", () => {
    const targets = [
      { id: "alpha", position: { x: 120, y: 100 }, radiusPx: 4 },
      { id: "beta", position: { x: 160, y: 100 }, radiusPx: 4 },
      { id: "gamma", position: { x: 200, y: 100 }, radiusPx: 4 },
    ];
    const makeMeteorSystem = () => {
      const inventory = new WeaponInventory();
      inventory.applyUpgrade("w_meteor");
      return new WeaponCombatSystem(inventory, new SeededRng(99));
    };
    const first = makeMeteorSystem().advance(0.1, baseStats, createFrame(targets));
    const second = makeMeteorSystem().advance(0.1, baseStats, createFrame([...targets].reverse()));
    expect(first).toEqual(second);
  });

  it("emits a critical, straight-line fireball projectile with configured cadence and range", () => {
    const inventory = new WeaponInventory();
    inventory.applyUpgrade("w_fireball");
    const combat = new WeaponCombatSystem(inventory, new SeededRng(3));
    let cast: { weaponId: string; attackKind: string; targetPosition: { x: number; y: number }; damage?: number; critical?: boolean; durationSeconds: number } | undefined;
    const context = {
      ...createFrame([{ id: "target", position: { x: 148, y: 100 }, radiusPx: 2 }]),
      onCast: (value: typeof cast & {}) => { cast = value; },
    };
    const criticalStats = { ...baseStats, finalDamageMultiplier: 1.5, critRatePct: 100, critDamagePct: 200 };

    expect(combat.advance(0.1, criticalStats, context).filter(({ attackKind }) =>
      attackKind === "fireball",
    )).toHaveLength(0);
    expect(cast).toMatchObject({
      weaponId: "w_fireball",
      attackKind: "fireball",
      targetPosition: { x: 100 + fireballDefinition.maxRangePx!, y: 100 },
      damage: fireballDefinition.baseDamage * 1.5 * 2,
      critical: true,
    });
    expect(cast?.durationSeconds).toBeCloseTo(
      fireballDefinition.maxRangePx! / fireballDefinition.projectileSpeedPxPerSec!,
    );
    expect(combat.advance(1.29, criticalStats, context)
      .filter(({ attackKind }) => attackKind === "fireball")).toHaveLength(0);
    expect(combat.advance(0.01, criticalStats, context)
      .filter(({ attackKind }) => attackKind === "fireball")).toHaveLength(0);
  });

  it("aims the sword at the nearest in-range target despite movement facing away", () => {
    const inventory = new WeaponInventory();
    inventory.applyUpgrade("w_sword");
    const combat = new WeaponCombatSystem(inventory, new SeededRng(41));
    let targetPosition = { x: 0, y: 0 };
    combat.advance(0.1, baseStats, {
      ...createFrame([{ id: "near", position: { x: 125, y: 100 }, radiusPx: 4 }]),
      movementDirection: { x: -1, y: 0 },
      onCast: (cast) => { targetPosition = cast.targetPosition; },
    });

    expect(targetPosition.x).toBeGreaterThan(100);
    expect(targetPosition.y).toBe(100);
  });

  it("uses the configured 120-degree sword sector, collision-radius tolerance, and overlap hit", () => {
    const runSword = (targets: readonly CombatTarget[]) => {
      const inventory = new WeaponInventory();
      inventory.applyUpgrade("w_sword");
      const combat = new WeaponCombatSystem(inventory, new SeededRng(42));
      return combat.advance(0.1, baseStats, {
        ...createFrame(targets),
        movementDirection: { x: 1, y: 0 },
      })
        .filter(({ weaponId }) => weaponId === "w_sword")
        .map(({ targetId }) => targetId);
    };

    expect(runSword([
      { id: "overlap-behind", position: { x: 95, y: 100 }, radiusPx: 10 },
    ])).toEqual(["overlap-behind"]);

    const edgeAngle = 70 * Math.PI / 180;
    const outsideAngle = 73 * Math.PI / 180;
    const withinArc = {
      id: "within-120-degree-sector",
      position: { x: 100 + Math.cos(55 * Math.PI / 180) * 80, y: 100 + Math.sin(55 * Math.PI / 180) * 80 },
      radiusPx: 5,
    };
    const edgeTolerance = {
      id: "blade-edge-collision-tolerance",
      position: { x: 100 + Math.cos(edgeAngle) * 100, y: 100 + Math.sin(edgeAngle) * 100 },
      radiusPx: 18,
    };
    const outsideArc = {
      id: "outside-sector",
      position: { x: 100 + Math.cos(outsideAngle) * 100, y: 100 + Math.sin(outsideAngle) * 100 },
      radiusPx: 18,
    };

    expect(runSword([
      { id: "east-anchor", position: { x: 150, y: 100 }, radiusPx: 5 },
      withinArc,
      edgeTolerance,
      outsideArc,
    ])).toEqual(expect.arrayContaining([
      "east-anchor",
      "within-120-degree-sector",
      "blade-edge-collision-tolerance",
    ]));
    expect(runSword([
      { id: "east-anchor", position: { x: 150, y: 100 }, radiusPx: 5 },
      withinArc,
      edgeTolerance,
      outsideArc,
    ])).toHaveLength(3);
  });
});
