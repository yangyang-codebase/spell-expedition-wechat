import { describe, expect, it } from "vitest";
import { ExperienceProgression } from "../../../src/core/progression";

describe("experience progression", () => {
  it("uses the configured experience curve and floor rounding", () => {
    expect(ExperienceProgression.experienceRequiredForNextLevel(1)).toBe(22);
    expect(ExperienceProgression.experienceRequiredForNextLevel(2)).toBe(36);
    expect(ExperienceProgression.experienceRequiredForNextLevel(19)).toBe(958);
    expect(ExperienceProgression.experienceRequiredForNextLevel(20)).toBe(1052);
    expect(ExperienceProgression.experienceRequiredForNextLevel(25)).toBe(1227);
    expect(ExperienceProgression.experienceRequiredForNextLevel(29)).toBe(1367);
    expect(ExperienceProgression.experienceRequiredForNextLevel(30)).toBe(1682);
    expect(ExperienceProgression.experienceRequiredForNextLevel(35)).toBe(3752);
  });

  it("keeps the configured experience requirement strictly increasing through level 35", () => {
    const breakpointLevels = [19, 20, 25, 29, 30, 35];
    const maximumLevel = Math.max(...breakpointLevels);
    const requirements = Array.from(
      { length: maximumLevel },
      (_, index) => ExperienceProgression.experienceRequiredForNextLevel(index + 1),
    );

    expect(requirements.every((requirement, index) =>
      index === 0 || requirement > requirements[index - 1]!,
    )).toBe(true);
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
