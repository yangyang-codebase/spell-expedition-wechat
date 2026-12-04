import { buffs as buffsConfig, game, skills as skillsConfig, talents } from "../../config";

const PERCENT_DENOMINATOR = 100;

export type BuffRarity = keyof typeof buffsConfig.rarityBaseWeightsPct;

export interface BuffStack {
  readonly id: string;
  readonly rarity: BuffRarity;
  readonly stacks?: number;
}

export interface PlayerStatsInput {
  readonly playerLevel: number;
  readonly talentLevels?: Readonly<Record<string, number>>;
  readonly buffs?: readonly BuffStack[];
  readonly activeSkillIds?: readonly string[];
  readonly temporaryLuckBonus?: number;
}

export interface PlayerStatLayers {
  readonly base: {
    readonly maxHp: number;
    readonly moveSpeedPxPerSec: number;
    readonly critRatePct: number;
    readonly critDamagePct: number;
    readonly pickupRadiusPx: number;
    readonly luck: number;
  };
  readonly talents: {
    readonly maxHpBonusPct: number;
    readonly damageBonusPct: number;
    readonly moveSpeedBonusPct: number;
    readonly pickupRadiusBonusPct: number;
    readonly luckBonus: number;
    readonly lifestealPct: number;
  };
  readonly buffs: {
    readonly maxHpBonusPct: number;
    readonly attackSpeedBonusPct: number;
    readonly attackPowerBonusPct: number;
    readonly damageBonusPct: number;
    readonly critRateBonusPct: number;
    readonly critDamageBonusPct: number;
    readonly moveSpeedBonusPct: number;
    readonly pickupRadiusBonusPct: number;
    readonly luckBonus: number;
    readonly cooldownReductionPct: number;
    readonly regenerationHpPerSec: number;
  };
  readonly skills: {
    readonly maxHpBonusPct: number;
    readonly attackSpeedBonusPct: number;
    readonly damageBonusPct: number;
    readonly critRateBonusPct: number;
    readonly critDamageBonusPct: number;
    readonly moveSpeedBonusPct: number;
    readonly damageReductionPct: number;
    readonly lifestealPct: number;
    readonly experienceGainMultiplier: number;
  };
}

export interface PlayerStatsSnapshot {
  readonly layers: PlayerStatLayers;
  readonly maxHp: number;
  readonly moveSpeedPxPerSec: number;
  readonly permanentCritRatePct: number;
  readonly permanentMoveSpeedPct: number;
  readonly permanentLuck: number;
  readonly attackSpeedBonusPct: number;
  readonly attackSpeedOverflowPct: number;
  readonly attackSpeedMultiplier: number;
  readonly attackPowerMultiplier: number;
  readonly damageBonusPct: number;
  readonly finalDamageMultiplier: number;
  readonly critRatePct: number;
  readonly critDamagePct: number;
  readonly pickupRadiusPx: number;
  readonly luck: number;
  readonly cooldownReductionPct: number;
  readonly activeSkillCooldownSec: number;
  readonly incomingDamageMultiplier: number;
  readonly lifestealPct: number;
  readonly experienceGainMultiplier: number;
}

function percentToRatio(percent: number): number {
  return percent / PERCENT_DENOMINATOR;
}

function getTalentBonus(talentId: string, level: number): number {
  const talent = talents.talents.find((entry) => entry.id === talentId);
  return talent ? talent.bonusPerLevel * level : 0;
}

function validateInput(input: PlayerStatsInput): void {
  if (!Number.isSafeInteger(input.playerLevel) || input.playerLevel < 1) {
    throw new RangeError("playerLevel must be a positive integer");
  }
  if (input.temporaryLuckBonus !== undefined &&
    (!Number.isFinite(input.temporaryLuckBonus) || input.temporaryLuckBonus < 0)) {
    throw new RangeError("temporaryLuckBonus must be a non-negative finite number");
  }

  for (const [talentId, level] of Object.entries(input.talentLevels ?? {})) {
    const definition = talents.talents.find((talent) => talent.id === talentId);
    if (!definition) {
      throw new RangeError(`Unknown talent id: ${talentId}`);
    }
    const maximumLevel = definition.maxLevel ?? talents.levelCap;
    if (!Number.isSafeInteger(level) || level < 0 || level > maximumLevel) {
      throw new RangeError(`Talent level is outside the configured range: ${talentId}`);
    }
  }

  for (const buff of input.buffs ?? []) {
    if (!buffsConfig.buffs.some((entry) => entry.id === buff.id)) {
      throw new RangeError(`Unknown buff id: ${buff.id}`);
    }
    if (!Number.isSafeInteger(buff.stacks ?? 1) || (buff.stacks ?? 1) < 0) {
      throw new RangeError("Buff stacks must be a non-negative integer");
    }
  }

  for (const skillId of input.activeSkillIds ?? []) {
    if (!skillsConfig.skills.some((entry) => entry.id === skillId)) {
      throw new RangeError(`Unknown skill id: ${skillId}`);
    }
  }
  const activeSkillIds = input.activeSkillIds ?? [];
  if (
    activeSkillIds.length > skillsConfig.selection.maxSkillsPerRun ||
    new Set(activeSkillIds).size !== activeSkillIds.length
  ) {
    throw new RangeError("Active skills must be distinct and fit the configured skill slots");
  }
}

export function calculatePlayerStats(input: PlayerStatsInput): PlayerStatsSnapshot {
  validateInput(input);

  const level = input.playerLevel;
  const talentLevels = input.talentLevels ?? {};
  const baseStats = game.playerBaseStats;
  const talentLayer = {
    maxHpBonusPct: getTalentBonus("t_hp", talentLevels.t_hp ?? 0),
    damageBonusPct: getTalentBonus("t_atk", talentLevels.t_atk ?? 0),
    moveSpeedBonusPct: getTalentBonus("t_spd", talentLevels.t_spd ?? 0),
    pickupRadiusBonusPct: getTalentBonus("t_pickup", talentLevels.t_pickup ?? 0),
    luckBonus: getTalentBonus("t_luck", talentLevels.t_luck ?? 0),
    lifestealPct: getTalentBonus("t_lifesteal", talentLevels.t_lifesteal ?? 0),
  };

  const buffLayer = {
    maxHpBonusPct: 0,
    attackSpeedBonusPct: 0,
    attackPowerBonusPct: 0,
    damageBonusPct: 0,
    critRateBonusPct: 0,
    critDamageBonusPct: 0,
    moveSpeedBonusPct: 0,
    pickupRadiusBonusPct: 0,
    luckBonus: 0,
    cooldownReductionPct: 0,
    regenerationHpPerSec: 0,
  };

  for (const stack of input.buffs ?? []) {
    const definition = buffsConfig.buffs.find((entry) => entry.id === stack.id);
    if (!definition) {
      continue;
    }
    const value = definition.rarityValues[stack.rarity] * (stack.stacks ?? 1);
    switch (stack.id) {
      case "b_hp":
        buffLayer.maxHpBonusPct += value;
        break;
      case "b_aspd":
        buffLayer.attackSpeedBonusPct += value;
        break;
      case "b_atk":
        buffLayer.attackPowerBonusPct += value;
        break;
      case "b_dmg":
        buffLayer.damageBonusPct += value;
        break;
      case "b_crit":
        buffLayer.critRateBonusPct += value;
        break;
      case "b_cdmg":
        buffLayer.critDamageBonusPct += value;
        break;
      case "b_spd":
        buffLayer.moveSpeedBonusPct += value;
        break;
      case "b_pickup":
        buffLayer.pickupRadiusBonusPct += value;
        break;
      case "b_luck":
        buffLayer.luckBonus += value;
        break;
      case "b_cdr":
        buffLayer.cooldownReductionPct += Math.max(0, -value);
        break;
      case "b_regen":
        buffLayer.regenerationHpPerSec += value;
        break;
    }
  }

  const skillLayer = {
    maxHpBonusPct: 0,
    attackSpeedBonusPct: 0,
    damageBonusPct: 0,
    critRateBonusPct: 0,
    critDamageBonusPct: 0,
    moveSpeedBonusPct: 0,
    damageReductionPct: 0,
    lifestealPct: 0,
    experienceGainMultiplier: 1,
  };

  for (const skillId of input.activeSkillIds ?? []) {
    const definition = skillsConfig.skills.find((entry) => entry.id === skillId);
    if (!definition) {
      continue;
    }
    const perLevel = definition.effectsPerPlayerLevelPct;
    if (perLevel) {
      skillLayer.attackSpeedBonusPct += perLevel.attackSpeed * level;
      skillLayer.damageBonusPct += perLevel.damage * level;
      skillLayer.critRateBonusPct += perLevel.critRate * level;
      skillLayer.critDamageBonusPct += perLevel.critDamage * level;
      skillLayer.moveSpeedBonusPct += perLevel.moveSpeed * level;
    }
    if (definition.maxHpBonusPctPerPlayerLevel !== undefined) {
      skillLayer.maxHpBonusPct += definition.maxHpBonusPctPerPlayerLevel * level;
    }
    if (definition.maxHpBonusPct !== undefined) {
      skillLayer.maxHpBonusPct += definition.maxHpBonusPct;
    }
    if (definition.damageReductionPct !== undefined) {
      skillLayer.damageReductionPct += definition.damageReductionPct;
    }
    if (definition.lifestealPctPerPlayerLevel !== undefined) {
      skillLayer.lifestealPct += definition.lifestealPctPerPlayerLevel * level;
    }
    if (definition.lifestealPct !== undefined) {
      skillLayer.lifestealPct += definition.lifestealPct;
    }
    if (definition.experienceGainMultiplierPct !== undefined) {
      skillLayer.experienceGainMultiplier = percentToRatio(
        definition.experienceGainMultiplierPct,
      );
    }
  }

  const baseLayer = {
    maxHp: baseStats.maxHp + (level - 1) * baseStats.maxHpPerLevel,
    moveSpeedPxPerSec: baseStats.moveSpeedPxPerSec,
    critRatePct: baseStats.critRatePct,
    critDamagePct: baseStats.critDamagePct,
    pickupRadiusPx: baseStats.pickupRadiusPx,
    luck: baseStats.luck,
  };

  const layers: PlayerStatLayers = {
    base: baseLayer,
    talents: talentLayer,
    buffs: buffLayer,
    skills: skillLayer,
  };

  const maxHp =
    baseLayer.maxHp *
    (1 + percentToRatio(talentLayer.maxHpBonusPct)) *
    (1 + percentToRatio(buffLayer.maxHpBonusPct) + percentToRatio(skillLayer.maxHpBonusPct));
  const attackSpeedTotalPct = buffLayer.attackSpeedBonusPct + skillLayer.attackSpeedBonusPct;
  const attackSpeedBonusPct = Math.min(
    attackSpeedTotalPct,
    buffsConfig.limits.attackSpeedBonusCapPct,
  );
  const attackSpeedOverflowPct = Math.max(
    0,
    attackSpeedTotalPct - buffsConfig.limits.attackSpeedBonusCapPct,
  );
  const damageBonusPct =
    talentLayer.damageBonusPct + buffLayer.damageBonusPct + skillLayer.damageBonusPct;
  const rawMoveSpeedBonusPct =
    talentLayer.moveSpeedBonusPct +
    buffLayer.moveSpeedBonusPct +
    skillLayer.moveSpeedBonusPct;
  const moveSpeedBonusPct = Math.min(
    rawMoveSpeedBonusPct,
    buffsConfig.limits.moveSpeedBonusCapPct,
  );
  const rawCritRatePct =
    baseLayer.critRatePct + buffLayer.critRateBonusPct + skillLayer.critRateBonusPct;
  const critRatePct = Math.min(rawCritRatePct, buffsConfig.limits.critRateCapPct);
  const critRateOverflowPct = Math.max(
    0,
    rawCritRatePct - buffsConfig.limits.critRateCapPct,
  );
  const cooldownReductionPct = Math.min(
    buffLayer.cooldownReductionPct,
    buffsConfig.limits.cooldownReductionCapPct,
  );
  const activeSkillCooldownSec = Math.max(
    skillsConfig.cooldown.minimumSec,
    skillsConfig.cooldown.baseSec * (1 - percentToRatio(cooldownReductionPct)),
  );
  const permanentCritRatePct = baseLayer.critRatePct + buffLayer.critRateBonusPct;
  const permanentMoveSpeedPct = game.playerBaseStats.moveSpeedBasePct +
    talentLayer.moveSpeedBonusPct + buffLayer.moveSpeedBonusPct;
  const permanentLuck = Math.min(
    buffsConfig.limits.maxLuck,
    baseLayer.luck + talentLayer.luckBonus + buffLayer.luckBonus,
  );

  return {
    layers,
    maxHp,
    moveSpeedPxPerSec: Math.min(
      baseLayer.moveSpeedPxPerSec * (1 + percentToRatio(moveSpeedBonusPct)),
      baseStats.maxMoveSpeedPxPerSec,
    ),
    permanentCritRatePct,
    permanentMoveSpeedPct,
    permanentLuck,
    attackSpeedBonusPct,
    attackSpeedOverflowPct,
    attackSpeedMultiplier: 1 + percentToRatio(attackSpeedBonusPct),
    attackPowerMultiplier: 1 + percentToRatio(buffLayer.attackPowerBonusPct),
    damageBonusPct,
    finalDamageMultiplier:
      (1 + percentToRatio(damageBonusPct)) *
      (1 + percentToRatio(buffLayer.attackPowerBonusPct)) *
      (1 + percentToRatio(attackSpeedOverflowPct)),
    critRatePct,
    critDamagePct:
      baseLayer.critDamagePct +
      buffLayer.critDamageBonusPct +
      skillLayer.critDamageBonusPct +
      critRateOverflowPct,
    pickupRadiusPx:
      baseLayer.pickupRadiusPx *
      (1 +
        percentToRatio(
          talentLayer.pickupRadiusBonusPct + buffLayer.pickupRadiusBonusPct,
        )),
    luck: Math.min(
      buffsConfig.limits.maxLuck,
      permanentLuck + (input.temporaryLuckBonus ?? 0),
    ),
    cooldownReductionPct,
    activeSkillCooldownSec,
    incomingDamageMultiplier: 1 - percentToRatio(skillLayer.damageReductionPct),
    lifestealPct: talentLayer.lifestealPct + skillLayer.lifestealPct,
    experienceGainMultiplier: skillLayer.experienceGainMultiplier,
  };
}
