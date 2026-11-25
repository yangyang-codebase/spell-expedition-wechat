import { describe, expect, it } from "vitest";
import { BattleEngine } from "../../../src/core/battle";
import type { BattleModal } from "../../../src/core/battle";

describe("headless battle engine", () => {
  it("keeps active skill multipliers through level and Buff refreshes", () => {
    const engine = new BattleEngine({ seed: 11 });
    engine.grantExperience(113);
    while (engine.getSnapshot().pendingModal?.type === "upgrade_choice") {
      chooseFirstCard(engine, engine.getSnapshot().pendingModal);
    }
    expect(engine.getSnapshot().pendingModal?.type).toBe("skill_choice");

    expect(engine.selectSkill("s_holy")).toBe(true);
    const skillDraft = engine.getSnapshot().pendingModal;
    expect(skillDraft?.type).toBe("upgrade_choice");
    chooseFirstCard(engine, skillDraft);
    expect(engine.activateSkill("s_holy")).toBe(true);
    expect(engine.getSnapshot().player.stats.incomingDamageMultiplier).toBeCloseTo(0.1);

    engine.grantExperience(79);
    const activeBeforeChoice = engine.getSnapshot().player.skills.find(
      (skill) => skill.skillId === "s_holy",
    );
    expect(activeBeforeChoice?.phase).toBe("active");
    const upgradeDraft = engine.getSnapshot().pendingModal;
    expect(upgradeDraft?.type).toBe("upgrade_choice");
    chooseFirstCard(engine, upgradeDraft);

    const refreshed = engine.getSnapshot();
    expect(refreshed.player.skills.find((skill) => skill.skillId === "s_holy")?.phase)
      .toBe("active");
    expect(refreshed.player.stats.incomingDamageMultiplier).toBeCloseTo(0.1);
    expect(refreshed.player.stats.layers.skills.maxHpBonusPct).toBe(100);
  });

  it("records immediate defeat and freezes its settlement snapshot", () => {
    const engine = new BattleEngine({ seed: 12, initialCurrentHp: 0 });
    const snapshot = engine.getSnapshot();

    expect(snapshot.outcome).toBe("defeat");
    expect(snapshot.result?.outcome).toBe("defeat");
    expect(snapshot.result?.survivalSeconds).toBe(0);
    expect(snapshot.pendingModal?.type).toBe("settlement");
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.player)).toBe(true);
  });

  it("spawns the final boss and records victory with damage breakdowns", () => {
    const engine = new BattleEngine({
      seed: 20261125,
      autoPlay: true,
      skillLoadout: ["s_demon", "s_life"],
    });
    engine.simulateFor(480);
    const result = engine.result;
    expect(result?.outcome).toBe("victory");
    expect(result?.bossKillSeconds).toBeGreaterThan(0);
    expect(result?.damageBySource.weapon).toBeGreaterThan(0);
    expect(result?.weaponDamageSharePct.w_missile).toBeGreaterThan(0);
    expect(engine.getSnapshot().pendingModal?.type).toBe("settlement");
  });

  it("keeps choice snapshots read-only and resumes after a paused choice", () => {
    const engine = new BattleEngine({ seed: 13 });
    engine.grantExperience(113);
    const snapshot = engine.getSnapshot();
    const modal = snapshot.pendingModal;
    expect(modal?.type).toBe("upgrade_choice");
    expect(Object.isFrozen(modal)).toBe(true);
    if (modal?.type !== "upgrade_choice") {
      throw new Error("Expected an upgrade choice");
    }
    expect(Object.isFrozen(modal.cards)).toBe(true);
    expect(Object.isFrozen(modal.cards[0])).toBe(true);

    engine.pause();
    expect(engine.getSnapshot().pendingModal?.type).toBe("pause");
    engine.resume();
    expect(engine.getSnapshot().pendingModal?.type).toBe("upgrade_choice");
  });

  it("returns summoned plants to their pool after their configured lifetime", () => {
    const engine = new BattleEngine({ seed: 21 });
    engine.grantExperience(3000);
    let selectedSkills = 0;
    while (engine.getSnapshot().pendingModal) {
      const modal = engine.getSnapshot().pendingModal;
      if (modal?.type === "skill_choice") {
        const skillId = selectedSkills === 0 ? "s_demon" : "s_life";
        expect(engine.selectSkill(skillId)).toBe(true);
        selectedSkills += 1;
      } else {
        chooseFirstCard(engine, modal);
      }
    }

    expect(selectedSkills).toBe(2);
    expect(engine.activateSkill("s_life")).toBe(true);
    const spawnedPlants = engine.getSnapshot().plants.length;
    expect(spawnedPlants).toBeGreaterThan(0);
    expect(engine.getPoolStatistics().plants.active).toBe(spawnedPlants);

    engine.simulateFor(20);

    const pool = engine.getPoolStatistics().plants;
    expect(engine.getSnapshot().plants).toHaveLength(0);
    expect(pool.active).toBe(0);
    expect(pool.available).toBe(pool.created);
    expect(pool.created).toBe(spawnedPlants);
  });

  it("lets an unfinished task expire without blocking later battle time", () => {
    const engine = new BattleEngine({
      seed: 31,
      autoPlay: true,
      autoMovement: false,
      skillLoadout: ["s_holy", "s_life"],
    });
    engine.simulateFor(90.1);
    const firstTask = engine.getSnapshot().task;
    expect(firstTask?.id).toBe("t_zone");
    expect(firstTask?.round).toBe(1);
    expect(firstTask?.position.x).toBeGreaterThanOrEqual(0);
    const distance = Math.hypot(
      firstTask!.position.x - engine.getSnapshot().player.position.x,
      firstTask!.position.y - engine.getSnapshot().player.position.y,
    );
    expect(distance).toBeGreaterThanOrEqual(220);
    expect(distance).toBeLessThanOrEqual(320);

    engine.simulateFor(50.9);
    expect(engine.getTaskStatistics().timedOutTaskIds).toEqual(["t_zone"]);
    engine.simulateFor(39.1);
    const snapshot = engine.getSnapshot();
    expect(snapshot.task?.id).toBe("t_crystal");
    expect(snapshot.task?.targetId).toBeDefined();
    expect(snapshot.task?.round).toBe(2);
    expect(snapshot.task?.currentHealth).toBe(1000);
    engine.simulateFor(90);
    const sacrificeTask = engine.getSnapshot().task;
    expect(sacrificeTask?.id).toBe("t_sacrifice");
    expect(sacrificeTask?.round).toBe(3);
    expect(sacrificeTask?.requiredKills).toBe(30);

    expect(snapshot.elapsedSeconds).toBeGreaterThanOrEqual(140);
  });

  it("runs 100 deterministic full-run simulations for each skill loadout", { timeout: 120_000 }, () => {
    const combinations = [
      ["s_demon", "s_life"],
      ["s_holy", "s_life"],
      ["s_demon", "s_holy"],
    ] as const;
    const summaries = combinations.map((skillLoadout, combinationIndex) => {
      const results = Array.from({ length: 100 }, (_, simulationIndex) => {
        const engine = new BattleEngine({
          seed: 20261125 + combinationIndex * 1000 + simulationIndex,
          autoPlay: true,
          skillLoadout,
        });
        engine.simulateFor(480);
        return engine.result;
      }).filter((result) => result !== undefined);
      const cleared = results.filter((result) => result.outcome === "victory");
      const levels = cleared.map((result) => result.finalLevel);
      const completedTasks = results.flatMap((result) => result.completedTaskIds);
      const timedOutTasks = results.flatMap((result) => result.timedOutTaskIds);
      const bossTimes = cleared.flatMap((result) =>
        result.bossKillSeconds === undefined ? [] : [result.bossKillSeconds],
      );
      const survivalTimes = results.map((result) => result.survivalSeconds);
      return {
        skillLoadout,
        runs: results.length,
        clearRatePct: cleared.length / results.length * 100,
        averageLevel: mean(levels),
        minimumLevel: levels.length > 0 ? Math.min(...levels) : 0,
        maximumLevel: levels.length > 0 ? Math.max(...levels) : 0,
        averageSurvivalSeconds: mean(survivalTimes),
        averageBossKillSeconds: mean(bossTimes),
        peakVisibleEntities: Math.max(...results.map((result) => result.peakVisibleEntityCount)),
        bossRedAreaAttackCount: results.reduce((sum, result) => sum + result.bossRedAreaAttackCount, 0),
        bossRedAreaHitCount: results.reduce((sum, result) => sum + result.bossRedAreaHitCount, 0),
        bossRedAreaMitigatedHitCount: results.reduce(
          (sum, result) => sum + result.bossRedAreaMitigatedHitCount,
          0,
        ),
        taskCompletions: Object.fromEntries(
          ["t_zone", "t_crystal", "t_sacrifice"].map((taskId) => [
            taskId,
            completedTasks.filter((completedId) => completedId === taskId).length,
          ]),
        ),
        timedOutTaskCount: timedOutTasks.length,
        nonFiniteResults: results.filter((result) =>
          ![result.finalLevel, result.survivalSeconds, result.metaGoldEarned].every(Number.isFinite),
        ).length,
      };
    });

    console.warn("EP06 100-run calibration", JSON.stringify(summaries));
    expect(summaries.every((summary) => summary.runs === 100)).toBe(true);
    expect(summaries.every((summary) => summary.nonFiniteResults === 0)).toBe(true);
    expect(summaries.every((summary) => summary.bossRedAreaAttackCount > 0)).toBe(true);
    expect(summaries.every((summary) => summary.bossRedAreaHitCount > 0)).toBe(true);
    expect(summaries.every((summary) =>
      summary.bossRedAreaHitCount < summary.bossRedAreaAttackCount,
    )).toBe(true);
    expect(summaries[0]?.bossRedAreaMitigatedHitCount).toBe(0);
    expect(summaries[1]?.bossRedAreaMitigatedHitCount).toBeGreaterThan(0);
    expect(summaries[2]?.bossRedAreaMitigatedHitCount).toBeGreaterThan(0);
    const taskCompletions = summaries.reduce(
      (sum, summary) => {
        for (const taskId of ["t_zone", "t_crystal", "t_sacrifice"] as const) {
          sum[taskId] += summary.taskCompletions[taskId];
        }
        return sum;
      },
      { t_zone: 0, t_crystal: 0, t_sacrifice: 0 },
    );
    expect(Object.values(taskCompletions).every((count) => count > 0)).toBe(true);
    expect(summaries[0]?.averageLevel).toBeGreaterThanOrEqual(30);
    expect(summaries[0]?.averageLevel).toBeLessThanOrEqual(35);
    expect(summaries[1]?.averageLevel).toBeGreaterThanOrEqual(30);
    expect(summaries[1]?.averageLevel).toBeLessThanOrEqual(35);
    expect(summaries[2]?.averageLevel).toBeGreaterThanOrEqual(20);
    expect(summaries[2]?.averageLevel).toBeLessThanOrEqual(24);
  });
});

function chooseFirstCard(engine: BattleEngine, modal: BattleModal | undefined): void {
  if (modal?.type !== "upgrade_choice" && modal?.type !== "treasure_choice") {
    throw new Error("Expected a card-choice modal");
  }
  const card = modal.cards[0];
  if (!card || !engine.chooseCard(card.cardId)) {
    throw new Error("Could not select the first offered card");
  }
}

function mean(values: readonly number[]): number {
  return values.length === 0
    ? Number.NaN
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}
