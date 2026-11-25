import { skills as skillsConfig } from "../../config";
import { PlayerStatsState } from "../stats";

const PERCENT_DENOMINATOR = 100;
const SECONDS_PER_HEALING_WINDOW = 1;

export type SkillId = string;
export type SkillPhase = "ready" | "active" | "cooldown";
export type TargetKind = "normal" | "elite" | "boss";

export interface SkillSelectionPrompt {
  readonly availableSkillIds: readonly SkillId[];
  readonly choiceCount: number;
}

export interface SkillStatus {
  readonly skillId: SkillId;
  readonly phase: SkillPhase;
  readonly durationRemainingSec: number;
  readonly cooldownRemainingSec: number;
  readonly reflectionLayers: number;
}

export interface PlantEntityData {
  readonly index: number;
  readonly damagePerHit: number;
  readonly damageMultiplier: number;
  readonly radiusMultiplier: number;
  readonly lifetimeSec: number;
  readonly invincible: boolean;
  readonly attackRangePx: number;
  readonly attackIntervalSec: number;
}

export type SkillEvent =
  | { readonly type: "experience_magnet"; readonly skillId: SkillId }
  | {
      readonly type: "plants_spawned";
      readonly skillId: SkillId;
      readonly playerLevel: number;
      readonly plants: readonly PlantEntityData[];
    };

export interface DirectWeaponHitResult {
  readonly healingApplied: number;
  readonly reflectionLayerAdded: boolean;
}

export interface PlantHitResult {
  readonly damage: number;
  readonly healingApplied: number;
}

interface MutableSkillStatus {
  skillId: SkillId;
  phase: SkillPhase;
  durationRemainingSec: number;
  cooldownRemainingSec: number;
  reflectionLayers: number;
  reflectionCooldownRemainingSec: number;
}

export class SkillController {
  private readonly skillStatuses = new Map<SkillId, MutableSkillStatus>();
  private readonly events: SkillEvent[] = [];
  private readonly plantConfig = skillsConfig.skills.find(
    (skill) => skill.id === "s_life",
  )?.carnivorousPlant;
  private plantHealingWindowElapsedSec = 0;
  private plantHealingUsedInWindow = 0;

  constructor(private readonly statsState: PlayerStatsState) {
    if (!this.plantConfig) {
      throw new Error("Life skill plant configuration is missing");
    }
  }

  getSelectionPrompt(): SkillSelectionPrompt | undefined {
    const skillIds = skillsConfig.skills.map(({ id }) => id);
    const selectedIds = [...this.skillStatuses.keys()];
    const { unlockLevels, firstSelectionChoices, secondSelectionChoices, maxSkillsPerRun } =
      skillsConfig.selection;

    if (selectedIds.length >= maxSkillsPerRun) {
      return undefined;
    }
    if (selectedIds.length === 0 && this.statsState.playerLevel >= unlockLevels[0]!) {
      return { availableSkillIds: skillIds, choiceCount: firstSelectionChoices };
    }
    if (selectedIds.length === 1 && this.statsState.playerLevel >= unlockLevels[1]!) {
      const remainingSkillIds = skillIds.filter((id) => !selectedIds.includes(id));
      return { availableSkillIds: remainingSkillIds, choiceCount: secondSelectionChoices };
    }
    return undefined;
  }

  selectSkill(skillId: SkillId): boolean {
    const prompt = this.getSelectionPrompt();
    if (!prompt || !prompt.availableSkillIds.includes(skillId)) {
      return false;
    }

    this.skillStatuses.set(skillId, {
      skillId,
      phase: "ready",
      durationRemainingSec: 0,
      cooldownRemainingSec: 0,
      reflectionLayers: 0,
      reflectionCooldownRemainingSec: 0,
    });
    return true;
  }

  activate(skillId: SkillId): boolean {
    const status = this.skillStatuses.get(skillId);
    const definition = skillsConfig.skills.find((skill) => skill.id === skillId);
    if (
      !status ||
      !definition ||
      status.phase !== "ready" ||
      skillsConfig.selection.activationMode !== "manual_button"
    ) {
      return false;
    }

    status.phase = "active";
    status.durationRemainingSec = definition.durationSec;
    status.cooldownRemainingSec = 0;
    status.reflectionLayers = 0;
    status.reflectionCooldownRemainingSec = 0;
    this.syncActiveSkills();

    if (definition.experienceMagnetOnActivation) {
      this.events.push({ type: "experience_magnet", skillId });
    }
    if (definition.carnivorousPlant) {
      this.events.push(this.createPlantSpawnEvent(skillId));
    }
    return true;
  }

  update(deltaSeconds: number): void {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) {
      throw new RangeError("deltaSeconds must be a non-negative finite number");
    }
    if (deltaSeconds === 0) {
      return;
    }

    const activeBefore = this.getActiveSkillIds();
    for (const status of this.skillStatuses.values()) {
      this.advanceSkillStatus(status, deltaSeconds);
    }
    this.advancePlantHealingWindow(deltaSeconds);

    const activeAfter = this.getActiveSkillIds();
    if (!sameSkillIds(activeBefore, activeAfter)) {
      this.statsState.setActiveSkills(activeAfter);
    }
  }

  getStatus(skillId: SkillId): SkillStatus | undefined {
    const status = this.skillStatuses.get(skillId);
    if (!status) {
      return undefined;
    }
    return {
      skillId: status.skillId,
      phase: status.phase,
      durationRemainingSec: status.durationRemainingSec,
      cooldownRemainingSec: status.cooldownRemainingSec,
      reflectionLayers: status.reflectionLayers,
    };
  }

  getStatuses(): readonly SkillStatus[] {
    return [...this.skillStatuses.keys()].flatMap((skillId) => {
      const status = this.getStatus(skillId);
      return status ? [status] : [];
    });
  }

  consumeEvents(): readonly SkillEvent[] {
    return this.events.splice(0, this.events.length);
  }

  resolveDirectWeaponHit(damageDealt: number): DirectWeaponHitResult {
    if (!Number.isFinite(damageDealt) || damageDealt < 0) {
      throw new RangeError("damageDealt must be a non-negative finite number");
    }

    const holyStatus = this.skillStatuses.get("s_holy");
    const holyDefinition = skillsConfig.skills.find((skill) => skill.id === "s_holy");
    if (holyStatus?.phase !== "active" || !holyDefinition?.lifestealPctPerPlayerLevel) {
      return { healingApplied: 0, reflectionLayerAdded: false };
    }

    const reflectionLayerAdded = this.tryAddReflectionLayer(holyStatus);
    const lifestealPct =
      holyDefinition.lifestealPctPerPlayerLevel * this.statsState.playerLevel;
    const healingApplied = this.statsState.heal(
      damageDealt * (lifestealPct / PERCENT_DENOMINATOR),
    );
    return { healingApplied, reflectionLayerAdded };
  }

  resolveReflectionDamage(targetKind: TargetKind): number {
    const holyStatus = this.skillStatuses.get("s_holy");
    const definition = skillsConfig.skills.find((skill) => skill.id === "s_holy");
    const reflection = definition?.reflection;
    if (holyStatus?.phase !== "active" || !reflection) {
      return 0;
    }

    const targetMultiplierPct =
      targetKind === "boss"
        ? reflection.bossDamagePct
        : reflection.normalAndEliteDamagePct;
    return (
      this.statsState.maxHp *
      (reflection.damagePctOfCurrentMaxHpPerLayer / PERCENT_DENOMINATOR) *
      holyStatus.reflectionLayers *
      (targetMultiplierPct / PERCENT_DENOMINATOR)
    );
  }

  resolvePlantHit(baseDamage: number, targetKind: TargetKind): PlantHitResult {
    if (!Number.isFinite(baseDamage) || baseDamage < 0) {
      throw new RangeError("baseDamage must be a non-negative finite number");
    }
    if (!this.plantConfig) {
      return { damage: 0, healingApplied: 0 };
    }

    const targetMultiplierPct =
      targetKind === "boss"
        ? this.plantConfig.bossDamagePct
        : this.plantConfig.normalAndEliteDamagePct;
    const damage = baseDamage * (targetMultiplierPct / PERCENT_DENOMINATOR);
    const healingCap =
      this.statsState.maxHp *
      (this.plantConfig.maxHealingPctOfCurrentMaxHpPerSecond / PERCENT_DENOMINATOR);
    const remainingHealingBudget = Math.max(
      0,
      healingCap - this.plantHealingUsedInWindow,
    );
    const requestedHealing = damage * (this.plantConfig.lifestealPct / PERCENT_DENOMINATOR);
    const healingApplied = this.statsState.heal(
      Math.min(requestedHealing, remainingHealingBudget),
    );
    this.plantHealingUsedInWindow += healingApplied;
    return { damage, healingApplied };
  }

  private advanceSkillStatus(status: MutableSkillStatus, deltaSeconds: number): void {
    if (status.phase === "ready") {
      return;
    }
    if (status.phase === "cooldown") {
      status.cooldownRemainingSec = Math.max(
        0,
        status.cooldownRemainingSec - deltaSeconds,
      );
      if (status.cooldownRemainingSec === 0) {
        status.phase = "ready";
      }
      return;
    }

    const activeElapsed = Math.min(deltaSeconds, status.durationRemainingSec);
    status.durationRemainingSec = Math.max(
      0,
      status.durationRemainingSec - activeElapsed,
    );
    status.reflectionCooldownRemainingSec = Math.max(
      0,
      status.reflectionCooldownRemainingSec - activeElapsed,
    );
    if (status.durationRemainingSec > 0) {
      return;
    }

    const definition = skillsConfig.skills.find((skill) => skill.id === status.skillId);
    if (!definition) {
      status.phase = "ready";
      status.reflectionLayers = 0;
      return;
    }

    status.reflectionLayers = 0;
    status.reflectionCooldownRemainingSec = 0;
    status.phase = "cooldown";
    status.cooldownRemainingSec = this.statsState.stats.activeSkillCooldownSec;

    const timeAfterDuration = deltaSeconds - activeElapsed;
    status.cooldownRemainingSec = Math.max(
      0,
      status.cooldownRemainingSec - timeAfterDuration,
    );
    if (status.cooldownRemainingSec === 0) {
      status.phase = "ready";
    }
  }

  private advancePlantHealingWindow(deltaSeconds: number): void {
    this.plantHealingWindowElapsedSec += deltaSeconds;
    if (this.plantHealingWindowElapsedSec >= SECONDS_PER_HEALING_WINDOW) {
      const completedWindows = Math.floor(
        this.plantHealingWindowElapsedSec / SECONDS_PER_HEALING_WINDOW,
      );
      this.plantHealingWindowElapsedSec -= completedWindows * SECONDS_PER_HEALING_WINDOW;
      this.plantHealingUsedInWindow = 0;
    }
  }

  private tryAddReflectionLayer(status: MutableSkillStatus): boolean {
    const reflection = skillsConfig.skills.find((skill) => skill.id === "s_holy")?.reflection;
    if (
      !reflection ||
      status.reflectionLayers >= reflection.maxLayers ||
      status.reflectionCooldownRemainingSec > 0
    ) {
      return false;
    }

    status.reflectionLayers = Math.min(
      reflection.maxLayers,
      status.reflectionLayers + reflection.layersPerWeaponHit,
    );
    status.reflectionCooldownRemainingSec = reflection.layerTriggerCooldownSec;
    return true;
  }

  private createPlantSpawnEvent(skillId: SkillId): SkillEvent {
    const plantConfig = this.plantConfig!;
    const level = this.statsState.playerLevel;
    const entityLimit = plantConfig.maxRenderedEntities;
    const mergeThreshold = plantConfig.entityCountAboveLevelLimit;
    const plantCount = Math.min(level, entityLimit);
    const damageMultiplier =
      level > mergeThreshold ? level / entityLimit : 1;
    const radiusFormula = plantConfig.aboveEntityLimitRadiusMultiplier;
    const radiusMultiplier =
      level > mergeThreshold
        ? Math.min(
            radiusFormula.maximum,
            radiusFormula.base +
              radiusFormula.perPlayerLevelAboveEntityLimit * (level - mergeThreshold),
          )
        : radiusFormula.base;
    const baseDamage =
      this.statsState.maxHp *
      (level * plantConfig.damagePctOfCurrentMaxHpPerPlayerLevel) /
      PERCENT_DENOMINATOR;
    const plants = Array.from({ length: plantCount }, (_, index) => ({
      index,
      damagePerHit: baseDamage * damageMultiplier,
      damageMultiplier,
      radiusMultiplier,
      lifetimeSec: plantConfig.lifetimeSec,
      invincible: plantConfig.invincible,
      attackRangePx: plantConfig.attackRangePx,
      attackIntervalSec: plantConfig.attackIntervalSec,
    }));

    return {
      type: "plants_spawned",
      skillId,
      playerLevel: level,
      plants,
    };
  }

  private syncActiveSkills(): void {
    this.statsState.setActiveSkills(this.getActiveSkillIds());
  }

  private getActiveSkillIds(): SkillId[] {
    return [...this.skillStatuses.values()]
      .filter((status) => status.phase === "active")
      .map((status) => status.skillId);
  }
}

function sameSkillIds(left: readonly SkillId[], right: readonly SkillId[]): boolean {
  return left.length === right.length && left.every((skillId, index) => skillId === right[index]);
}
