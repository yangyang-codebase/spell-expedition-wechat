import { describe, expect, it } from "vitest";
import { PlayerStatsState, calculatePlayerStats } from "../../../src/core/stats";

describe("layered player stats", () => {
  it("combines base growth, talents, buffs, and skill bonuses in separate layers", () => {
    const stats = calculatePlayerStats({
      playerLevel: 4,
      talentLevels: { t_hp: 2, t_atk: 1, t_spd: 1, t_pickup: 1, t_luck: 1 },
      buffs: [
        { id: "b_hp", rarity: "rare" },
        { id: "b_dmg", rarity: "common" },
        { id: "b_cdr", rarity: "legendary", stacks: 2 },
      ],
      activeSkillIds: ["s_demon"],
    });

    expect(stats.layers.base.maxHp).toBe(145);
    expect(stats.layers.talents.maxHpBonusPct).toBe(30);
    expect(stats.layers.buffs.maxHpBonusPct).toBe(35);
    expect(stats.layers.skills.maxHpBonusPct).toBe(0);
    expect(stats.layers.skills.attackSpeedBonusPct).toBe(80);
    expect(stats.layers.skills.damageBonusPct).toBe(80);
    expect(stats.layers.skills.critRateBonusPct).toBe(8);
    expect(stats.layers.skills.critDamageBonusPct).toBe(60);
    expect(stats.maxHp).toBe(145 * 1.3 * 1.35);
    expect(stats.damageBonusPct).toBe(102);
    expect(stats.cooldownReductionPct).toBe(40);
    expect(stats.activeSkillCooldownSec).toBe(27);
  });

  it("converts level-30 attack-speed overflow to final damage and caps movement speed", () => {
    const stats = calculatePlayerStats({
      playerLevel: 30,
      activeSkillIds: ["s_demon"],
    });

    expect(stats.attackSpeedBonusPct).toBe(250);
    expect(stats.attackSpeedOverflowPct).toBe(350);
    expect(stats.attackSpeedMultiplier).toBe(3.5);
    expect(stats.finalDamageMultiplier).toBe(31.5);
    expect(stats.moveSpeedPxPerSec).toBe(360);
  });

  it("converts critical-rate overflow one-to-one into critical damage", () => {
    const stats = calculatePlayerStats({
      playerLevel: 30,
      activeSkillIds: ["s_demon"],
      buffs: [{ id: "b_crit", rarity: "legendary", stacks: 5 }],
    });

    expect(stats.critRatePct).toBe(100);
    expect(stats.critDamagePct).toBe(150 + 450 + 75);
  });

  it("preserves living health proportion as skill health multipliers start and end", () => {
    const player = new PlayerStatsState({ playerLevel: 12 }, 132.5);
    const baseMaxHp = player.maxHp;

    player.setActiveSkills(["s_holy"]);
    expect(player.maxHp).toBe(baseMaxHp * (1 + 2.4));
    expect(player.currentHp).toBe(Math.ceil((132.5 / baseMaxHp) * player.maxHp));

    const currentHpBeforeLife = player.currentHp;
    player.setActiveSkills(["s_holy", "s_life"]);
    expect(player.maxHp).toBe(baseMaxHp * (1 + 2.4 + 2));
    expect(player.currentHp).toBe(
      Math.ceil((currentHpBeforeLife / (baseMaxHp * (1 + 2.4))) * player.maxHp),
    );

    player.setActiveSkills(["s_life"]);
    player.setActiveSkills([]);
    expect(player.maxHp).toBe(baseMaxHp);
    expect(player.currentHp).toBeGreaterThanOrEqual(1);

    for (let index = 0; index < 20; index += 1) {
      player.setActiveSkills(["s_life"]);
      player.setActiveSkills([]);
    }
    expect(player.maxHp).toBe(baseMaxHp);
  });

  it("does not revive a defeated player when maximum health changes", () => {
    const player = new PlayerStatsState({ playerLevel: 1 }, 1);
    player.applyDamage(1);
    player.setActiveSkills(["s_life"]);
    expect(player.currentHp).toBe(0);
    expect(player.heal(10)).toBe(0);
  });

  it("keeps fractional health unchanged when a state does not change maximum health", () => {
    const player = new PlayerStatsState({ playerLevel: 4 }, 100.25);

    player.setActiveSkills(["s_demon"]);
    expect(player.currentHp).toBe(100.25);

    player.updateInput({
      playerLevel: 4,
      buffs: [{ id: "b_dmg", rarity: "common" }],
      activeSkillIds: ["s_demon"],
    });
    expect(player.currentHp).toBe(100.25);
  });

  it("rejects duplicate equipped skills", () => {
    expect(() =>
      calculatePlayerStats({
        playerLevel: 4,
        activeSkillIds: ["s_demon", "s_demon"],
      }),
    ).toThrow("Active skills must be distinct");
  });
});
