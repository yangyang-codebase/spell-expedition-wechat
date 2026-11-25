import { describe, expect, it } from "vitest";
import { weapons as weaponsConfig } from "../../../src/config";
import { SeededRng } from "../../../src/core/engine";
import {
  DEFAULT_WEAPON_KINEMATICS,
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

function createFrame(targets: readonly CombatTarget[]): WeaponFrameContext {
  return {
    playerPosition: { x: 100, y: 100 },
    movementDirection: { x: 1, y: 0 },
    arenaBounds: { left: 0, top: 0, right: 400, bottom: 400 },
    targets,
  };
}

function acquireAllWeapons(inventory: WeaponInventory): void {
  for (const weaponId of ["w_orbs", "w_pulse", "w_meteor", "w_sword", "w_beam"]) {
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

    expect(missile.level).toBe(4);
    expect(missile.damage).toBe(18 * 8);
    expect(missile.areaMultiplier).toBe(8);
    expect(missile.radiusMultiplier).toBeCloseTo(Math.pow(2, 1.5));
    expect(missile.sizePx).toBeCloseTo(8 * Math.pow(2, 1.5));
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

      expect(stats.damage).toBe(definition.baseDamage * 8);
      expect(stats.areaMultiplier).toBe(8);
      expect(stats.radiusMultiplier).toBeCloseTo(Math.pow(2, 1.5));
      expect(stats.sizePx).toBeCloseTo(definition.size.basePx * Math.pow(2, 1.5));
      expect(inventory.getUpgradePool()).not.toContain(definition.id);
    }
  });

  it("runs the six configured attack shapes and settles damage with stats", () => {
    const inventory = new WeaponInventory();
    acquireAllWeapons(inventory);
    const orbAngle = DEFAULT_WEAPON_KINEMATICS.orbAngularSpeedRadPerSec * 0.1;
    const orbTarget: CombatTarget = {
      id: "orb-target",
      position: {
        x: 100 + Math.cos(orbAngle) * 65,
        y: 100 + Math.sin(orbAngle) * 65,
      },
      radiusPx: 6,
    };
    const targets: CombatTarget[] = [
      { id: "near", position: { x: 120, y: 100 }, radiusPx: 4 },
      { id: "side", position: { x: 100, y: 120 }, radiusPx: 4 },
      orbTarget,
      { id: "far", position: { x: 320, y: 330 }, radiusPx: 4 },
    ];
    const combat = new WeaponCombatSystem(inventory, new SeededRng(31));

    const hits = combat.advance(0.1, baseStats, createFrame(targets));
    expect(new Set(hits.map(({ attackKind }) => attackKind))).toEqual(
      new Set(["missile", "orb", "pulse", "meteor", "sword", "beam"]),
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
      damage: 18 * 1.5 * 2,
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
    expect(beamHits.every(({ damage }) => damage === 16 * 2)).toBe(true);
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

  it("limits repeated orb hits on one target using the exposed motion setting", () => {
    const inventory = new WeaponInventory();
    inventory.applyUpgrade("w_orbs");
    const combat = new WeaponCombatSystem(inventory, new SeededRng(3));
    const context = createFrame([
      { id: "large-target", position: { x: 100, y: 100 }, radiusPx: 100 },
    ]);

    expect(combat.advance(0.1, baseStats, context).filter(({ attackKind }) => attackKind === "orb"))
      .toHaveLength(1);
    expect(combat.advance(0.49, baseStats, context).filter(({ attackKind }) => attackKind === "orb"))
      .toHaveLength(0);
    expect(combat.advance(0.02, baseStats, context).filter(({ attackKind }) => attackKind === "orb"))
      .toHaveLength(1);
  });
});
