import { buffs as buffsConfig, game, tasks, weapons as weaponsConfig } from "../../config";
import { SeededRng } from "../engine";
import type { BuffRarity, BuffStack } from "../stats";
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

  createStandardOffer(playerLevel: number, luck: number): readonly UpgradeCard[] {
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
      shouldForceWeapon,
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

  createTreasureOffer(luck: number): readonly UpgradeCard[] {
    this.validateLuck(luck);
    const availableWeapons = this.inventory.getUpgradePool();
    const offer = this.buildWeightedOffer(
      tasks.rewards.chestChoiceCount,
      luck,
      availableWeapons,
      false,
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
    const guaranteedBuff = this.createBuffCard(luck, usedBuffIds, ["epic", "legendary"]);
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
    const luckFactor = luck / formula.luckDivisor;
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
    forceWeapon: boolean,
  ): readonly UpgradeCard[] {
    const maxWeaponCards = buffsConfig.cardSelection.maxWeaponCardsPerOffer;
    const availableBuffCount = buffsConfig.buffs.length;
    if (choiceCount > availableBuffCount + Math.min(maxWeaponCards, availableWeapons.length)) {
      throw new RangeError("Configured offer size exceeds the number of distinct available cards");
    }

    const offer: UpgradeCard[] = [];
    if (forceWeapon && maxWeaponCards > 0 && availableWeapons.length > 0) {
      offer.push(this.createWeaponCard(this.pick(availableWeapons)));
    }

    while (offer.length < choiceCount) {
      const currentWeaponCount = offer.filter((card) => card.type === "weapon").length;
      const canOfferWeapon =
        currentWeaponCount < maxWeaponCards && availableWeapons.length > 0;
      const category = canOfferWeapon
        ? this.rng.weightedChoice<CardCategory>([
            { value: "weapon", weight: buffsConfig.cardSelection.weaponWeightPct },
            { value: "buff", weight: buffsConfig.cardSelection.buffWeightPct },
          ])
        : "buff";

      if (category === "weapon") {
        const remainingWeaponIds = availableWeapons.filter(
          (weaponId) => !offer.some((card) => card.type === "weapon" && card.weaponId === weaponId),
        );
        offer.push(this.createWeaponCard(this.pick(remainingWeaponIds)));
      } else {
        const usedBuffIds = new Set(
          offer.flatMap((card) => (card.type === "buff" ? [card.buffId] : [])),
        );
        offer.push(this.createBuffCard(luck, usedBuffIds));
      }
    }

    return offer;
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
    allowedRarities?: readonly BuffRarity[],
  ): BuffUpgradeCard {
    const distribution = this.getRarityDistribution(luck);
    const rarityItems = (Object.entries(distribution) as [BuffRarity, number][])
      .filter(([rarity]) => !allowedRarities || allowedRarities.includes(rarity))
      .map(([rarity, weight]) => ({ value: rarity, weight }));
    const rarity = this.rng.weightedChoice(rarityItems);
    const availableBuffs = buffsConfig.buffs.filter(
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

  private pick<Value>(items: readonly Value[]): Value {
    if (items.length === 0) {
      throw new RangeError("Cannot select from an empty card pool");
    }
    return items[this.rng.nextInt(0, items.length)]!;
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
