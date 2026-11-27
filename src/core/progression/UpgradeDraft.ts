import { buffs as buffsConfig, game, tasks, weapons as weaponsConfig } from "../../config";
import { SeededRng } from "../engine";
import type { BuffRarity, BuffStack, PlayerStatsSnapshot } from "../stats";
import {
  WeaponInventory,
  type WeaponId,
  type WeaponUpgradeResult,
} from "../weapons";

export interface WeaponUpgradeCard {
  readonly cardId: string;
  readonly type: "weapon";
  readonly weaponId: WeaponId;
  readonly name: string;
}

export interface BuffUpgradeCard {
  readonly cardId: string;
  readonly type: "buff";
  readonly buffId: string;
  readonly name: string;
  readonly rarity: BuffRarity;
}

export type UpgradeCard = WeaponUpgradeCard | BuffUpgradeCard;

export type UpgradeSelectionResult =
  | { readonly kind: "weapon"; readonly result: WeaponUpgradeResult }
  | { readonly kind: "buff"; readonly buff: BuffStack }
  | { readonly kind: "unavailable" };

export interface BuffRarityDistribution {
  readonly common: number;
  readonly rare: number;
  readonly epic: number;
  readonly legendary: number;
}

type CardCategory = "weapon" | "buff";
type PermanentOfferStats = Pick<
  PlayerStatsSnapshot,
  "permanentCritRatePct" | "permanentMoveSpeedPct" | "permanentLuck"
>;

export class UpgradeDraft {
  private readonly buffStacks = new Map<string, BuffStack>();
  private currentOffer: readonly UpgradeCard[] = [];
  private hasOfferedWeapon = false;
  private consecutiveWeaponMisses = 0;

  constructor(
    private readonly inventory: WeaponInventory,
    private readonly rng: SeededRng,
  ) {}

  get collectedBuffs(): readonly BuffStack[] {
    return [...this.buffStacks.values()].map((buff) => ({ ...buff }));
  }

  get missedWeaponOffers(): number {
    return this.consecutiveWeaponMisses;
  }

  createStandardOffer(
    playerLevel: number,
    luck: number,
    permanentStats: PermanentOfferStats = defaultPermanentOfferStats(),
  ): readonly UpgradeCard[] {
    this.validateOfferInputs(playerLevel, luck);
    const selection = buffsConfig.cardSelection;
    const availableWeapons = this.inventory.getUpgradePool();
    if (
      availableWeapons.length === 0 &&
      selection.whenAllWeaponsAreMaxed !== "offer_only_buffs"
    ) {
      throw new Error(`Unsupported maxed-weapon behavior: ${selection.whenAllWeaponsAreMaxed}`);
    }
    const guaranteedByLevel =
      !this.hasOfferedWeapon && playerLevel <= selection.weaponGuaranteedByPlayerLevel;
    const forcedByPity =
      selection.pityForcesWeaponOnNextOffer &&
      this.consecutiveWeaponMisses >= selection.pityAfterConsecutiveMisses;
    const shouldForceWeapon =
      availableWeapons.length > 0 && (guaranteedByLevel || forcedByPity);
    const offer = this.buildWeightedOffer(
      selection.offerChoiceCount,
      luck,
      availableWeapons,
      this.getEligibleBuffs(permanentStats),
      shouldForceWeapon || this.rollWeaponAppearance(availableWeapons, luck),
    );

    const containsWeapon = offer.some((card) => card.type === "weapon");
    if (containsWeapon) {
      this.hasOfferedWeapon = true;
      this.consecutiveWeaponMisses = 0;
    } else {
      this.consecutiveWeaponMisses = Math.min(
        this.consecutiveWeaponMisses + 1,
        selection.pityAfterConsecutiveMisses,
      );
    }
    this.currentOffer = offer;
    return offer;
  }

  createTreasureOffer(
    luck: number,
    permanentStats: PermanentOfferStats = defaultPermanentOfferStats(),
  ): readonly UpgradeCard[] {
    this.validateLuck(luck);
    const availableWeapons = this.inventory.getUpgradePool();
    const offer = this.buildWeightedOffer(
      tasks.rewards.chestChoiceCount,
      luck,
      availableWeapons,
      this.getEligibleBuffs(permanentStats),
      this.rollTreasureWeaponAppearance(availableWeapons, luck),
    );
    const alreadyContainsGuaranteedCard = offer.some(
      (card) =>
        card.type === "weapon" || card.rarity === "epic" || card.rarity === "legendary",
    );
    if (alreadyContainsGuaranteedCard) {
      this.currentOffer = offer;
      return offer;
    }

    const retainedCards = offer.slice(0, -1);
    const usedBuffIds = new Set(
      retainedCards.flatMap((card) => (card.type === "buff" ? [card.buffId] : [])),
    );
    const guaranteedBuff = this.createBuffCard(
      luck,
      usedBuffIds,
      this.getEligibleBuffs(permanentStats),
      ["epic", "legendary"],
    );
    const guaranteedOffer = [...retainedCards, guaranteedBuff];
    this.currentOffer = guaranteedOffer;
    return guaranteedOffer;
  }

  selectCard(cardId: string): UpgradeSelectionResult {
    const card = this.currentOffer.find((candidate) => candidate.cardId === cardId);
    if (!card) {
      return { kind: "unavailable" };
    }

    if (card.type === "weapon") {
      const result = this.inventory.applyUpgrade(card.weaponId);
      if (result.kind === "unavailable") {
        return { kind: "unavailable" };
      }
      this.currentOffer = [];
      return { kind: "weapon", result };
    }

    const stackKey = `${card.buffId}:${card.rarity}`;
    const previousStacks = this.buffStacks.get(stackKey)?.stacks ?? 0;
    const buff: BuffStack = {
      id: card.buffId,
      rarity: card.rarity,
      stacks: previousStacks + 1,
    };
    this.buffStacks.set(stackKey, buff);
    this.currentOffer = [];
    return { kind: "buff", buff: { ...buff } };
  }

  getRarityDistribution(luck: number): BuffRarityDistribution {
    this.validateLuck(luck);
    const formula = buffsConfig.luckRarityFormula;
    const cappedLuck = Math.min(luck, buffsConfig.limits.maxLuck);
    const luckFactor = cappedLuck / formula.luckDivisor;
    const rawWeights: BuffRarityDistribution = {
      common: Math.max(
        formula.common.minimum,
        formula.common.base + formula.common.luckCoefficient * luckFactor,
      ),
      rare: formula.rare.base + formula.rare.luckCoefficient * luckFactor,
      epic: formula.epic.base + formula.epic.luckCoefficient * luckFactor,
      legendary:
        formula.legendary.base + formula.legendary.luckCoefficient * luckFactor,
    };
    const totalWeight = Object.values(rawWeights).reduce((sum, weight) => sum + weight, 0);
    if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
      throw new RangeError("Luck produced an invalid rarity weight total");
    }
    return {
      common: rawWeights.common / totalWeight,
      rare: rawWeights.rare / totalWeight,
      epic: rawWeights.epic / totalWeight,
      legendary: rawWeights.legendary / totalWeight,
    };
  }

  private buildWeightedOffer(
    choiceCount: number,
    luck: number,
    availableWeapons: readonly WeaponId[],
    availableBuffs: readonly (typeof buffsConfig.buffs)[number][],
    includeWeapon: boolean,
  ): readonly UpgradeCard[] {
    const maxWeaponCards = buffsConfig.cardSelection.maxWeaponCardsPerOffer;
    const availableBuffCount = availableBuffs.length;
    if (choiceCount > availableBuffCount + Math.min(maxWeaponCards, availableWeapons.length)) {
      throw new RangeError("Configured offer size exceeds the number of distinct available cards");
    }

    const offer: UpgradeCard[] = [];
    if (includeWeapon && maxWeaponCards > 0 && availableWeapons.length > 0) {
       offer.push(this.createWeaponCard(this.pickWeightedWeapon(availableWeapons)));
    }

    const usedBuffIds = new Set<string>();
    while (offer.length < choiceCount) {
      const card = this.createBuffCard(luck, usedBuffIds, availableBuffs);
      offer.push(card);
      usedBuffIds.add(card.buffId);
    }

    return offer;
  }

  private rollWeaponAppearance(availableWeapons: readonly WeaponId[], luck = 0): boolean {
    const selection = buffsConfig.cardSelection;
    const luckRatio = Math.min(luck, buffsConfig.limits.maxLuck) /
      buffsConfig.limits.maxLuck;
    const weaponWeightPct = selection.weaponWeightPct +
      selection.weaponWeightBonusAtMaxLuckPct * luckRatio;
    const buffWeightPct = selection.buffWeightPct -
      selection.weaponWeightBonusAtMaxLuckPct * luckRatio;
    return availableWeapons.length > 0 && selection.maxWeaponCardsPerOffer > 0 &&
      this.rng.weightedChoice<CardCategory>([
        { value: "weapon", weight: weaponWeightPct },
        { value: "buff", weight: buffWeightPct },
      ]) === "weapon";
  }

  private rollTreasureWeaponAppearance(availableWeapons: readonly WeaponId[], luck: number): boolean {
    for (let slot = 0; slot < tasks.rewards.chestChoiceCount; slot += 1) {
      if (this.rollWeaponAppearance(availableWeapons, luck)) return true;
    }
    return false;
  }

  private createWeaponCard(weaponId: WeaponId): WeaponUpgradeCard {
    const definition = weaponsConfig.weapons.find((weapon) => weapon.id === weaponId);
    if (!definition) {
      throw new RangeError(`Unknown weapon id: ${weaponId}`);
    }
    return {
      cardId: `weapon:${weaponId}`,
      type: "weapon",
      weaponId,
      name: definition.name,
    };
  }

  private createBuffCard(
    luck: number,
    excludedBuffIds: ReadonlySet<string>,
    eligibleBuffs: readonly (typeof buffsConfig.buffs)[number][],
    allowedRarities?: readonly BuffRarity[],
  ): BuffUpgradeCard {
    const distribution = this.getRarityDistribution(luck);
    const rarityItems = (Object.entries(distribution) as [BuffRarity, number][])
      .filter(([rarity]) => !allowedRarities || allowedRarities.includes(rarity))
      .map(([rarity, weight]) => ({ value: rarity, weight }));
    const rarity = this.rng.weightedChoice(rarityItems);
    const availableBuffs = eligibleBuffs.filter(
      (buff) => !excludedBuffIds.has(buff.id),
    );
    if (availableBuffs.length === 0) {
      throw new RangeError("No distinct Buff cards remain for this offer");
    }
    const definition = this.pick(availableBuffs);
    return {
      cardId: `buff:${definition.id}`,
      type: "buff",
      buffId: definition.id,
      name: definition.name,
      rarity,
    };
  }

  private getEligibleBuffs(
    permanentStats: PermanentOfferStats,
  ): readonly (typeof buffsConfig.buffs)[number][] {
    const thresholds = buffsConfig.limits.cardStopThresholds;
    return buffsConfig.buffs.filter((buff) => {
      if (buff.id === "b_crit") {
        return permanentStats.permanentCritRatePct <=
          thresholds.b_crit - buff.rarityValues.legendary;
      }
      if (buff.id === "b_spd") {
        return permanentStats.permanentMoveSpeedPct <=
          thresholds.b_spd - buff.rarityValues.legendary;
      }
      if (buff.id === "b_luck") {
        return permanentStats.permanentLuck <=
          thresholds.b_luck - buff.rarityValues.legendary;
      }
      return true;
    });
  }

  private pick<Value>(items: readonly Value[]): Value {
    if (items.length === 0) {
      throw new RangeError("Cannot select from an empty card pool");
    }
    return items[this.rng.nextInt(0, items.length)]!;
  }

  private pickWeightedWeapon(weaponIds: readonly WeaponId[]): WeaponId {
    const ownedWeight = buffsConfig.cardSelection.ownedWeaponWeightMultiplier;
    return this.rng.weightedChoice(weaponIds.map((weaponId) => ({
      value: weaponId,
      weight: this.inventory.getOwnedLevel(weaponId) ? ownedWeight : 1,
    })));
  }

  private validateOfferInputs(playerLevel: number, luck: number): void {
    if (!Number.isSafeInteger(playerLevel) || playerLevel < 1) {
      throw new RangeError("playerLevel must be a positive integer");
    }
    this.validateLuck(luck);
  }

  private validateLuck(luck: number): void {
    if (!Number.isFinite(luck) || luck < game.playerBaseStats.luck) {
      throw new RangeError("luck must be finite and at least the configured base luck");
    }
  }
}

function defaultPermanentOfferStats(): PermanentOfferStats {
  return {
    permanentCritRatePct: game.playerBaseStats.critRatePct,
    permanentMoveSpeedPct: game.playerBaseStats.moveSpeedBasePct,
    permanentLuck: game.playerBaseStats.luck,
  };
}
