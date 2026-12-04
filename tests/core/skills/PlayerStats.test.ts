import { describe, expect, it } from "vitest";
import {
  buffs as buffsConfig,
  game as gameConfig,
  skills as skillsConfig,
  talents as talentsConfig,
} from "../../../src/config";
import { PlayerStatsState, calculatePlayerStats } from "../../../src/core/stats";

describe("layered player stats", () => {
  const demon = skillsConfig.skills.find(({ id }) => id === "s_demon")!;
  const holy = skillsConfig.skills.find(({ id }) => id === "s_holy")!;
  const buffValue = (id: string, rarity: "common" | "rare" | "epic" | "legendary") =>
    buffsConfig.buffs.find((buff) => buff.id === id)!.rarityValues[rarity];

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

    expect(stats.layers.base.maxHp).toBe(
      gameConfig.playerBaseStats.maxHp + gameConfig.playerBaseStats.maxHpPerLevel * 3,
    );
    const hpTalent = talentsConfig.talents.find(({ id }) => id === "t_hp")!;
    expect(stats.layers.talents.maxHpBonusPct).toBe(hpTalent.bonusPerLevel * 2);
    expect(stats.layers.buffs.maxHpBonusPct).toBe(buffValue("b_hp", "rare"));
    expect(stats.layers.skills.maxHpBonusPct).toBe(0);
    expect(stats.layers.skills.attackSpeedBonusPct).toBe(demon.effectsPerPlayerLevelPct!.attackSpeed * 4);
    expect(stats.layers.skills.damageBonusPct).toBe(demon.effectsPerPlayerLevelPct!.damage * 4);
    expect(stats.layers.skills.critRateBonusPct).toBe(demon.effectsPerPlayerLevelPct!.critRate * 4);
    expect(stats.layers.skills.critDamageBonusPct).toBe(demon.effectsPerPlayerLevelPct!.critDamage * 4);
    expect(stats.layers.skills.lifestealPct).toBe(demon.lifestealPct);
    expect(stats.maxHp).toBe(
      stats.layers.base.maxHp *
        (1 + hpTalent.bonusPerLevel * 2 / 100) *
        (1 + stats.layers.buffs.maxHpBonusPct / 100),
    );
    expect(stats.damageBonusPct).toBe(
      talentsConfig.talents.find(({ id }) => id === "t_atk")!.bonusPerLevel +
        buffValue("b_dmg", "common") + demon.effectsPerPlayerLevelPct!.damage * 4,
    );
    expect(stats.cooldownReductionPct).toBe(buffsConfig.limits.cooldownReductionCapPct);
    expect(stats.activeSkillCooldownSec).toBe(skillsConfig.cooldown.minimumSec);
  });

  it("converts level-30 attack-speed overflow to final damage and caps movement speed", () => {
    const stats = calculatePlayerStats({
      playerLevel: 30,
      activeSkillIds: ["s_demon"],
      buffs: [{ id: "b_aspd", rarity: "legendary", stacks: 4 }],
    });
    const attackSpeedCap = buffsConfig.limits.attackSpeedBonusCapPct;
    const rawAttackSpeed = demon.effectsPerPlayerLevelPct!.attackSpeed * 30 +
      buffValue("b_aspd", "legendary") * 4;
    const overflow = rawAttackSpeed - attackSpeedCap;

    expect(stats.attackSpeedBonusPct).toBe(attackSpeedCap);
    expect(stats.attackSpeedOverflowPct).toBe(overflow);
    expect(stats.attackSpeedMultiplier).toBe(1 + attackSpeedCap / 100);
    expect(stats.finalDamageMultiplier).toBeCloseTo(
      (1 + demon.effectsPerPlayerLevelPct!.damage * 30 / 100) *
      (1 + overflow / 100),
    );
    expect(stats.moveSpeedPxPerSec).toBe(
      gameConfig.playerBaseStats.moveSpeedPxPerSec *
        (1 + demon.effectsPerPlayerLevelPct!.moveSpeed * 30 / 100),
    );
  });

  it("combines configured flat and per-level skill lifesteal", () => {
    const stats = calculatePlayerStats({
      playerLevel: 12,
      activeSkillIds: ["s_demon", "s_holy"],
    });

    expect(stats.layers.skills.lifestealPct).toBeCloseTo(
      demon.lifestealPct! + holy.lifestealPctPerPlayerLevel! * 12,
    );
  });

  it("adds configured permanent lifesteal talent to the final lifesteal total", () => {
    const lifestealTalent = talentsConfig.talents.find(({ id }) => id === "t_lifesteal")!;
    const talentOnly = calculatePlayerStats({
      playerLevel: 1,
      talentLevels: { t_lifesteal: 5 },
    });
    const talentAndSkills = calculatePlayerStats({
      playerLevel: 12,
      talentLevels: { t_lifesteal: 5 },
      activeSkillIds: ["s_demon", "s_holy"],
    });

    expect(talentOnly.layers.talents.lifestealPct).toBeCloseTo(lifestealTalent.bonusPerLevel * 5);
    expect(talentOnly.layers.skills.lifestealPct).toBe(0);
    expect(talentOnly.lifestealPct).toBeCloseTo(0.8);
    expect(talentAndSkills.layers.talents.lifestealPct).toBeCloseTo(0.8);
    expect(talentAndSkills.lifestealPct).toBeCloseTo(
      0.8 + demon.lifestealPct! + holy.lifestealPctPerPlayerLevel! * 12,
    );
  });

  it("multiplies attack power and global damage as independent damage layers", () => {
    const stats = calculatePlayerStats({
      playerLevel: 1,
      buffs: [
        { id: "b_atk", rarity: "common" },
        { id: "b_dmg", rarity: "rare" },
      ],
    });

    expect(stats.attackPowerMultiplier).toBeCloseTo(1.2);
    expect(stats.finalDamageMultiplier).toBeCloseTo(1.2 * 1.32);
  });

  it("converts critical-rate overflow one-to-one into critical damage", () => {
    const stats = calculatePlayerStats({
      playerLevel: 30,
      activeSkillIds: ["s_demon"],
      buffs: [{ id: "b_crit", rarity: "legendary", stacks: 5 }],
    });

    expect(stats.critRatePct).toBe(100);
    const rawCritRate = gameConfig.playerBaseStats.critRatePct +
      buffValue("b_crit", "legendary") * 5 +
      demon.effectsPerPlayerLevelPct!.critRate * 30;
    const critRateOverflow = Math.max(0, rawCritRate - buffsConfig.limits.critRateCapPct);
    expect(stats.critDamagePct).toBe(
      gameConfig.playerBaseStats.critDamagePct +
        demon.effectsPerPlayerLevelPct!.critDamage * 30 +
        critRateOverflow,
    );
  });

  it("applies the configured move-speed cap and clamps permanent and temporary luck", () => {
    const stats = calculatePlayerStats({
      playerLevel: 1,
      talentLevels: { t_spd: 5, t_luck: 5 },
      buffs: [
        { id: "b_spd", rarity: "legendary", stacks: 10 },
        { id: "b_luck", rarity: "legendary", stacks: 5 },
      ],
      temporaryLuckBonus: 3,
    });

    const speedTalent = talentsConfig.talents.find(({ id }) => id === "t_spd")!;
    expect(stats.permanentMoveSpeedPct).toBe(
      gameConfig.playerBaseStats.moveSpeedBasePct +
        speedTalent.bonusPerLevel * 5 + buffValue("b_spd", "legendary") * 10,
    );
    expect(stats.moveSpeedPxPerSec).toBe(720);
    expect(stats.permanentLuck).toBe(buffsConfig.limits.maxLuck);
    expect(stats.luck).toBe(buffsConfig.limits.maxLuck);
  });

  it("adds temporary task luck without turning it into a permanent Buff stack", () => {
    const stats = calculatePlayerStats({ playerLevel: 1, temporaryLuckBonus: 3 });

    expect(stats.permanentLuck).toBe(0);
    expect(stats.luck).toBe(3);
    expect(stats.layers.buffs.luckBonus).toBe(0);
  });

  it("preserves living health proportion as skill health multipliers start and end", () => {
    const player = new PlayerStatsState({ playerLevel: 12 }, 132.5);
    const baseMaxHp = player.maxHp;
    const holyBonusRatio = holy.maxHpBonusPctPerPlayerLevel! * 12 / 100;
    const life = skillsConfig.skills.find(({ id }) => id === "s_life")!;
    const lifeBonusRatio = life.maxHpBonusPct! / 100;

    player.setActiveSkills(["s_holy"]);
    expect(player.maxHp).toBeCloseTo(baseMaxHp * (1 + holyBonusRatio));
    expect(player.currentHp).toBe(Math.ceil((132.5 / baseMaxHp) * player.maxHp));

    const currentHpBeforeLife = player.currentHp;
    player.setActiveSkills(["s_holy", "s_life"]);
    expect(player.maxHp).toBeCloseTo(baseMaxHp * (1 + holyBonusRatio + lifeBonusRatio));
    expect(player.currentHp).toBe(
      Math.ceil((currentHpBeforeLife / (baseMaxHp * (1 + holyBonusRatio))) * player.maxHp),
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
