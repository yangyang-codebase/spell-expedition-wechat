import { weapons as weaponsConfig } from "../../config";

export type WeaponId = string;

export interface WeaponInstance {
  readonly weaponId: WeaponId;
  readonly level: number;
}

export interface WeaponStats {
  readonly weaponId: WeaponId;
  readonly level: number;
  readonly damage: number;
  readonly damageMultiplier: number;
  readonly areaMultiplier: number;
  readonly radiusMultiplier: number;
  readonly sizePx: number;
  readonly orbitDistancePx?: number;
  readonly projectileSpeedPxPerSec?: number;
  readonly projectileRadiusPx?: number;
  readonly maxRangePx?: number;
  readonly explosionVisualDurationSec?: number;
  readonly attackIntervalSec?: number;
  readonly beamDurationSec?: number;
  readonly damageTickIntervalSec?: number;
  readonly initialOrbCount?: number;
}

export type WeaponUpgradeResult =
  | { readonly kind: "acquired"; readonly weaponId: WeaponId; readonly level: number }
  | { readonly kind: "levelled"; readonly weaponId: WeaponId; readonly level: number }
  | { readonly kind: "unavailable"; readonly weaponId: WeaponId };

export class WeaponInventory {
  private readonly levels = new Map<WeaponId, number>();

  constructor() {
    const initialWeapon = weaponsConfig.weapons.find(
      (weapon) => weapon.id === weaponsConfig.initialWeaponId,
    );
    if (!initialWeapon) {
      throw new Error(`Initial weapon is missing from configuration: ${weaponsConfig.initialWeaponId}`);
    }
    this.levels.set(initialWeapon.id, initialWeapon.startsAtLevel ?? 1);
  }

  get weapons(): readonly WeaponInstance[] {
    return [...this.levels].map(([weaponId, level]) => ({ weaponId, level }));
  }

  getOwnedLevel(weaponId: WeaponId): number | undefined {
    return this.levels.get(weaponId);
  }

  getUpgradePool(): readonly WeaponId[] {
    return weaponsConfig.upgradePoolWeaponIds.filter((weaponId) => {
      const level = this.levels.get(weaponId);
      return level === undefined || level < weaponsConfig.levelCap;
    });
  }

  getWeaponStats(weaponId: WeaponId): WeaponStats {
    const definition = weaponsConfig.weapons.find((weapon) => weapon.id === weaponId);
    const level = this.levels.get(weaponId);
    if (!definition || level === undefined) {
      throw new RangeError(`Weapon is not owned: ${weaponId}`);
    }

    const levelOffset = level - 1;
    const damageMultiplier = Math.pow(
      weaponsConfig.growth.damageMultiplierPerLevel,
      levelOffset,
    );
    const areaMultiplier = Math.pow(
      weaponsConfig.growth.areaMultiplierPerLevel,
      levelOffset,
    );
    const radiusMultiplier = Math.pow(
      weaponsConfig.growth.radiusMultiplierBase,
      weaponsConfig.growth.radiusExponentPerLevel * levelOffset,
    );

    return {
      weaponId,
      level,
      damage: definition.baseDamage * damageMultiplier,
      damageMultiplier,
      areaMultiplier,
      radiusMultiplier,
      sizePx: definition.size.basePx * radiusMultiplier,
      ...(definition.size.orbitDistancePx === undefined
        ? {}
        : { orbitDistancePx: definition.size.orbitDistancePx * radiusMultiplier }),
      ...(definition.attackIntervalSec === undefined
        ? {}
        : { attackIntervalSec: definition.attackIntervalSec }),
      ...(definition.projectileSpeedPxPerSec === undefined
        ? {}
        : { projectileSpeedPxPerSec: definition.projectileSpeedPxPerSec }),
      ...(definition.projectileRadiusPx === undefined
        ? {}
        : { projectileRadiusPx: definition.projectileRadiusPx * radiusMultiplier }),
      ...(definition.maxRangePx === undefined
        ? {}
        : { maxRangePx: definition.maxRangePx }),
      ...(definition.explosionVisualDurationSec === undefined
        ? {}
        : { explosionVisualDurationSec: definition.explosionVisualDurationSec }),
      ...(definition.beamDurationSec === undefined
        ? {}
        : { beamDurationSec: definition.beamDurationSec }),
      ...(definition.damageTickIntervalSec === undefined
        ? {}
        : { damageTickIntervalSec: definition.damageTickIntervalSec }),
      ...(definition.initialOrbCount === undefined
        ? {}
        : { initialOrbCount: definition.initialOrbCount }),
    };
  }

  applyUpgrade(weaponId: WeaponId): WeaponUpgradeResult {
    if (!weaponsConfig.upgradePoolWeaponIds.includes(weaponId)) {
      return { kind: "unavailable", weaponId };
    }

    const currentLevel = this.levels.get(weaponId);
    if (currentLevel === undefined) {
      if (
        this.levels.size >= weaponsConfig.weapons.length ||
        weaponsConfig.levelCap < 1
      ) {
        return { kind: "unavailable", weaponId };
      }
      const definition = weaponsConfig.weapons.find((weapon) => weapon.id === weaponId);
      const level = definition?.startsAtLevel ?? 1;
      this.levels.set(weaponId, level);
      return { kind: "acquired", weaponId, level };
    }

    if (currentLevel >= weaponsConfig.levelCap) {
      return { kind: "unavailable", weaponId };
    }
    const level = currentLevel + 1;
    this.levels.set(weaponId, level);
    return { kind: "levelled", weaponId, level };
  }
}
