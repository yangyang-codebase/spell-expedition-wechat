import { game, skills as skillsConfig } from "../../config";

export interface SkillSelectionUnlockedEvent {
  readonly type: "skill_selection_prompt";
  readonly playerLevel: number;
  readonly choiceCount: number;
}

export interface ExperienceGainResult {
  readonly levelsGained: readonly number[];
  readonly skillSelectionEvents: readonly SkillSelectionUnlockedEvent[];
  readonly currentLevel: number;
  readonly currentExperience: number;
  readonly experienceToNextLevel: number;
}

export class ExperienceProgression {
  private currentExperienceValue = 0;

  constructor(private currentLevelValue: number) {
    if (!Number.isSafeInteger(currentLevelValue) || currentLevelValue < 1) {
      throw new RangeError("currentLevel must be a positive integer");
    }
  }

  get currentLevel(): number {
    return this.currentLevelValue;
  }

  get currentExperience(): number {
    return this.currentExperienceValue;
  }

  get experienceToNextLevel(): number {
    return ExperienceProgression.experienceRequiredForNextLevel(this.currentLevelValue);
  }

  static experienceRequiredForNextLevel(level: number): number {
    if (!Number.isSafeInteger(level) || level < 1) {
      throw new RangeError("level must be a positive integer");
    }
    const curve = game.nextLevelExperience;
    const formula = curve.segments.find(({ minLevel, maxLevel }) =>
      level >= minLevel && (maxLevel === undefined || level <= maxLevel),
    );
    if (!formula) {
      throw new RangeError(`No experience curve segment is configured for level ${level}`);
    }
    const relativeLevel = level - formula.levelOffset;
    const experience =
      formula.constant +
      formula.levelLinear * relativeLevel +
      formula.levelQuadratic * relativeLevel * relativeLevel;
    if (curve.rounding !== "floor") {
      throw new Error(`Unsupported experience rounding mode: ${curve.rounding}`);
    }
    return Math.floor(experience);
  }

  gainExperience(baseAmount: number, experienceGainMultiplier: number): ExperienceGainResult {
    if (!Number.isFinite(baseAmount) || baseAmount < 0) {
      throw new RangeError("baseAmount must be a non-negative finite number");
    }
    if (!Number.isFinite(experienceGainMultiplier) || experienceGainMultiplier < 0) {
      throw new RangeError("experienceGainMultiplier must be a non-negative finite number");
    }

    const gainedExperience = baseAmount * experienceGainMultiplier;
    if (!Number.isFinite(gainedExperience)) {
      throw new RangeError("effective experience must be finite");
    }
    const accumulatedExperience = this.currentExperienceValue + gainedExperience;
    if (!Number.isFinite(accumulatedExperience)) {
      throw new RangeError("accumulated experience must be finite");
    }
    this.currentExperienceValue = accumulatedExperience;

    const levelsGained: number[] = [];
    const skillSelectionEvents: SkillSelectionUnlockedEvent[] = [];
    const [firstUnlockLevel, secondUnlockLevel] = skillsConfig.selection.unlockLevels;
    while (
      this.currentExperienceValue >=
      ExperienceProgression.experienceRequiredForNextLevel(this.currentLevelValue)
    ) {
      this.currentExperienceValue -=
        ExperienceProgression.experienceRequiredForNextLevel(this.currentLevelValue);
      this.currentLevelValue += 1;
      levelsGained.push(this.currentLevelValue);

      if (this.currentLevelValue === firstUnlockLevel) {
        skillSelectionEvents.push({
          type: "skill_selection_prompt",
          playerLevel: this.currentLevelValue,
          choiceCount: skillsConfig.selection.firstSelectionChoices,
        });
      } else if (this.currentLevelValue === secondUnlockLevel) {
        skillSelectionEvents.push({
          type: "skill_selection_prompt",
          playerLevel: this.currentLevelValue,
          choiceCount: skillsConfig.selection.secondSelectionChoices,
        });
      }
    }

    return {
      levelsGained,
      skillSelectionEvents,
      currentLevel: this.currentLevelValue,
      currentExperience: this.currentExperienceValue,
      experienceToNextLevel: this.experienceToNextLevel,
    };
  }
}
