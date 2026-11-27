import { describe, expect, it } from "vitest";
import { buffs as buffsConfig, tasks, weapons as weaponsConfig } from "../../../src/config";
import { SeededRng } from "../../../src/core/engine";
import { UpgradeDraft } from "../../../src/core/progression";
import { calculatePlayerStats } from "../../../src/core/stats";
import { WeaponInventory } from "../../../src/core/weapons";

function createDraft(seed: number) {
  const inventory = new WeaponInventory();
  return { inventory, draft: new UpgradeDraft(inventory, new SeededRng(seed)) };
}

function countCards<T extends { readonly type: string }>(
  cards: readonly T[],
  predicate: (card: T) => boolean,
): number {
  return cards.filter(predicate).length;
}

function rarityCounts(): Record<"common" | "rare" | "epic" | "legendary", number> {
  return { common: 0, rare: 0, epic: 0, legendary: 0 };
}

describe("weapon and Buff upgrade drafts", () => {
  it("guarantees a weapon by level 3 and creates three distinct cards", () => {
    const { draft } = createDraft(8);
    const offer = draft.createStandardOffer(3, 0);

    expect(offer).toHaveLength(buffsConfig.cardSelection.offerChoiceCount);
    expect(new Set(offer.map(({ cardId }) => cardId)).size).toBe(offer.length);
    expect(countCards(offer, (card) => card.type === "weapon")).toBe(1);
    expect(draft.missedWeaponOffers).toBe(0);
  });

  it("forces a weapon after six consecutive offers without one", () => {
    let matchingDraft: UpgradeDraft | undefined;
    for (let seed = 1; seed <= 400; seed += 1) {
      const { draft } = createDraft(seed);
      const firstSix = Array.from({ length: 6 }, () => draft.createStandardOffer(4, 0));
      if (firstSix.every((offer) => !offer.some((card) => card.type === "weapon"))) {
        matchingDraft = draft;
        break;
      }
    }

    expect(matchingDraft).toBeDefined();
    expect(matchingDraft?.missedWeaponOffers).toBe(6);
    const seventhOffer = matchingDraft!.createStandardOffer(4, 0);
    expect(countCards(seventhOffer, (card) => card.type === "weapon")).toBe(1);
    expect(matchingDraft?.missedWeaponOffers).toBe(0);
  });

  it("weights owned unmaxed weapons more heavily than unowned weapons", () => {
    const { inventory, draft } = createDraft(20261130);
    const ownedWeaponId = weaponsConfig.initialWeaponId;
    const picker = draft as unknown as {
      pickWeightedWeapon(weaponIds: readonly string[]): string;
    };
    const availableWeapons = inventory.getUpgradePool();
    let ownedPicks = 0;
    const sampleCount = 10_000;

    for (let sample = 0; sample < sampleCount; sample += 1) {
      ownedPicks += Number(picker.pickWeightedWeapon(availableWeapons) === ownedWeaponId);
    }

    const expectedRate = buffsConfig.cardSelection.ownedWeaponWeightMultiplier /
      (buffsConfig.cardSelection.ownedWeaponWeightMultiplier + availableWeapons.length - 1);
    const observedRate = ownedPicks / sampleCount;
    const tolerance = 6 * Math.sqrt(expectedRate * (1 - expectedRate) / sampleCount);
    expect(Math.abs(observedRate - expectedRate)).toBeLessThanOrEqual(tolerance);
  });

  it("offers only Buffs after all weapons reach level 4", () => {
    const { inventory, draft } = createDraft(24);
    for (const weaponId of ["w_missile", "w_fireball", "w_pulse", "w_meteor", "w_sword", "w_beam"]) {
      while ((inventory.getOwnedLevel(weaponId) ?? 0) < 4) {
        inventory.applyUpgrade(weaponId);
      }
    }

    const offer = draft.createStandardOffer(20, 0);
    expect(offer).toHaveLength(buffsConfig.cardSelection.offerChoiceCount);
    expect(offer.every((card) => card.type === "buff")).toBe(true);
    expect(new Set(offer.map(({ cardId }) => cardId)).size).toBe(offer.length);
  });

  it("guarantees an unmaxed weapon or an epic/legendary Buff in treasure offers", () => {
    const { draft } = createDraft(43);
    for (const luck of [0, 30]) {
      const offer = draft.createTreasureOffer(luck);
      expect(offer).toHaveLength(tasks.rewards.chestChoiceCount);
      expect(new Set(offer.map(({ cardId }) => cardId)).size).toBe(offer.length);
      expect(
        offer.some(
          (card) =>
            card.type === "weapon" || card.rarity === "epic" || card.rarity === "legendary",
        ),
      ).toBe(true);
    }
  });

  it("applies selected weapon and Buff cards to their respective inventories", () => {
    const { inventory, draft } = createDraft(67);
    const weaponOffer = draft.createStandardOffer(3, 0);
    const weaponCard = weaponOffer.find((card) => card.type === "weapon");
    expect(weaponCard?.type).toBe("weapon");
    if (weaponCard?.type !== "weapon") {
      throw new Error("Guaranteed weapon card was not generated");
    }

    const weaponResult = draft.selectCard(weaponCard.cardId);
    expect(weaponResult.kind).toBe("weapon");
    expect(inventory.getOwnedLevel(weaponCard.weaponId)).toBe(
      weaponCard.weaponId === "w_missile" ? 2 : 1,
    );

    const buffOffer = draft.createStandardOffer(4, 0);
    const buffCard = buffOffer.find((card) => card.type === "buff");
    expect(buffCard?.type).toBe("buff");
    if (buffCard?.type !== "buff") {
      throw new Error("Expected a Buff card in the offer");
    }
    const buffResult = draft.selectCard(buffCard.cardId);
    expect(buffResult.kind).toBe("buff");
    expect(draft.collectedBuffs).toContainEqual({
      id: buffCard.buffId,
      rarity: buffCard.rarity,
      stacks: 1,
    });
    expect(draft.selectCard(buffCard.cardId).kind).toBe("unavailable");
  });

  it("stops offering capped critical, movement, and luck Buffs using permanent stats", () => {
    const { draft } = createDraft(20261127);
    const permanentStats = calculatePlayerStats({
      playerLevel: 1,
      talentLevels: { t_spd: 5, t_luck: 5 },
      buffs: [
        { id: "b_crit", rarity: "legendary", stacks: 3 },
        { id: "b_spd", rarity: "legendary", stacks: 9 },
        { id: "b_luck", rarity: "legendary", stacks: 3 },
      ],
    });
    const offer = draft.createStandardOffer(4, permanentStats.luck, permanentStats);
    const offeredBuffIds = offer.flatMap((card) => card.type === "buff" ? [card.buffId] : []);

    expect(offeredBuffIds).not.toContain("b_crit");
    expect(offeredBuffIds).not.toContain("b_spd");
    expect(offeredBuffIds).not.toContain("b_luck");
  });

  it("uses the configured maximum luck for rarity weighting", () => {
    const { draft } = createDraft(20261128);

    expect(draft.getRarityDistribution(0)).toEqual({
      common: 0.6,
      rare: 0.25,
      epic: 0.12,
      legendary: 0.03,
    });
    expect(draft.getRarityDistribution(30)).toEqual({
      common: 0.3,
      rare: 0.3,
      epic: 0.27,
      legendary: 0.13,
    });
  });

  it("matches weapon and rarity rates over 10,000 fixed-seed offers", () => {
    const offerCount = 10_000;
    const measuredRates: {
      luck: number;
      weaponOffers: number;
      weaponRatePct: number;
      rarityRatesPct: Record<string, number>;
    }[] = [];

    for (const luck of [0, 30]) {
      const { draft } = createDraft(luck === 0 ? 20261125 : 20261126);
      const stats = calculatePlayerStats({ playerLevel: 4, temporaryLuckBonus: luck });
      let offersWithWeapon = 0;
      let totalBuffCards = 0;
      const counts = rarityCounts();
      for (let offerIndex = 0; offerIndex < offerCount; offerIndex += 1) {
        const offer = draft.createStandardOffer(4, stats.luck, stats);
        offersWithWeapon += Number(offer.some((card) => card.type === "weapon"));
        for (const card of offer) {
          if (card.type === "buff") {
            counts[card.rarity] += 1;
            totalBuffCards += 1;
          }
        }
      }

      const weaponRate = offersWithWeapon / offerCount;
      measuredRates.push({
        luck,
        weaponOffers: offersWithWeapon,
        weaponRatePct: weaponRate * 100,
        rarityRatesPct: Object.fromEntries(
          Object.entries(counts).map(([rarity, count]) => [rarity, count / totalBuffCards * 100]),
        ),
      });
      const expectedDistribution = draft.getRarityDistribution(luck);
      const selection = buffsConfig.cardSelection;
      const luckRatio = luck / buffsConfig.limits.maxLuck;
      const noWeaponProbability =
        (selection.buffWeightPct - selection.weaponWeightBonusAtMaxLuckPct * luckRatio) /
        (selection.weaponWeightPct + selection.buffWeightPct);
      const pityCycleLength = Array.from(
        { length: selection.pityAfterConsecutiveMisses + 1 },
        (_, missCount) => Math.pow(noWeaponProbability, missCount),
      ).reduce((sum, probability) => sum + probability, 0);
      const expectedWeaponRate = 1 / pityCycleLength;
      const weaponTolerance =
        6 * Math.sqrt((expectedWeaponRate * (1 - expectedWeaponRate)) / offerCount);
      expect(Math.abs(weaponRate - expectedWeaponRate)).toBeLessThanOrEqual(weaponTolerance);

      for (const rarity of Object.keys(counts) as (keyof typeof counts)[]) {
        const observedRate = counts[rarity] / totalBuffCards;
        const expectedRate = expectedDistribution[rarity];
        const rarityTolerance =
          6 * Math.sqrt((expectedRate * (1 - expectedRate)) / totalBuffCards);
        expect(Math.abs(observedRate - expectedRate)).toBeLessThanOrEqual(rarityTolerance);
      }

    }
    console.warn("Weapon and rarity rate over 10,000 offers", JSON.stringify(measuredRates));
  });
});
