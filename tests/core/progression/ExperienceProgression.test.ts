import { describe, expect, it } from "vitest";
import { ExperienceProgression } from "../../../src/core/progression";

describe("experience progression", () => {
  it("uses the configured experience curve and floor rounding", () => {
    expect(ExperienceProgression.experienceRequiredForNextLevel(1)).toBe(22);
    expect(ExperienceProgression.experienceRequiredForNextLevel(2)).toBe(36);
    expect(ExperienceProgression.experienceRequiredForNextLevel(30)).toBe(2232);
  });

  it("applies life experience multiplier and resolves multiple level-ups", () => {
    const progression = new ExperienceProgression(1);
    const result = progression.gainExperience(500, 4);
    const equivalentProgression = new ExperienceProgression(1);
    const equivalentResult = equivalentProgression.gainExperience(2000, 1);

    expect(result.levelsGained.length).toBeGreaterThan(1);
    expect(result.currentLevel).toBeGreaterThan(1);
    expect(result.currentExperience).toBeGreaterThanOrEqual(0);
    expect(result.currentExperience).toBeLessThan(result.experienceToNextLevel);
    expect(result).toEqual(equivalentResult);
  });

  it("emits separate skill-choice events at levels 4 and 12", () => {
    const progression = new ExperienceProgression(1);
    const result = progression.gainExperience(10000, 1);

    expect(result.skillSelectionEvents).toEqual([
      { type: "skill_selection_prompt", playerLevel: 4, choiceCount: 3 },
      { type: "skill_selection_prompt", playerLevel: 12, choiceCount: 2 },
    ]);
  });

  it("rejects invalid experience input", () => {
    const progression = new ExperienceProgression(1);
    expect(() => progression.gainExperience(-1, 1)).toThrow(RangeError);
    expect(() => progression.gainExperience(1, Number.NaN)).toThrow(RangeError);
  });
});
