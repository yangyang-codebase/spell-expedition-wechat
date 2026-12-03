import { describe, expect, it } from "vitest";
import { game, waves } from "../../src/config";
import { BattleEngine } from "../../src/core/battle";

/**
 * Balance report for three skill loadouts. Run with `npm run sim`; it is excluded from `npm test`
 * because it takes minutes. Assertions guard stability (finite results, entity caps, task and Boss
 * coverage). Clear-rate targets are pending a user decision (see docs/v1.1/1-立项文档.md).
 */
describe("balance simulation", () => {
  it("runs 100 deterministic full-run simulations for each skill loadout", { timeout: 900_000 }, () => {
    const combinations = [
      ["s_demon", "s_life"],
      ["s_holy", "s_life"],
      ["s_demon", "s_holy"],
    ] as const;
    const summaries = combinations.map((skillLoadout, combinationIndex) => {
      let exampleVictorySeed: number | undefined;
      const simulations = Array.from({ length: 100 }, (_, simulationIndex) => {
        const seed = 20261125 + combinationIndex * 1000 + simulationIndex;
        const engine = new BattleEngine({
          seed,
          autoPlay: true,
          skillLoadout,
        });
        engine.simulateFor(game.automatedRunSafetyLimitSec);
        if (engine.result?.outcome === "victory") exampleVictorySeed ??= seed;
        return {
          result: engine.result,
          elapsedSeconds: engine.getSnapshot().elapsedSeconds,
          metaGoldEarned: (engine as unknown as { metaGoldEarned: number }).metaGoldEarned,
          peakVisibleEntityCount: (engine as unknown as {
            peakVisibleEntityCount: number;
          }).peakVisibleEntityCount,
        };
      });
      const results = simulations.flatMap(({ result }) => result ? [result] : []);
      const cleared = results.filter((result) => result.outcome === "victory");
      const levels = cleared.map((result) => result.finalLevel);
      const completedTasks = results.flatMap((result) => result.completedTaskIds);
      const timedOutTasks = results.flatMap((result) => result.timedOutTaskIds);
      const bossTimes = cleared.flatMap((result) =>
        result.bossKillSeconds === undefined ? [] : [result.bossKillSeconds],
      );
      return {
        skillLoadout,
        runs: simulations.length,
        unfinishedCount: simulations.length - results.length,
        clearRatePct: cleared.length / simulations.length * 100,
        defeatCount: results.filter((result) => result.outcome === "defeat").length,
        victoryCount: cleared.length,
        exampleVictorySeed,
        averageLevel: levels.length > 0 ? mean(levels) : null,
        minimumLevel: levels.length > 0 ? Math.min(...levels) : null,
        maximumLevel: levels.length > 0 ? Math.max(...levels) : null,
        averageSurvivalSeconds: mean(simulations.map(({ result, elapsedSeconds }) =>
          result?.survivalSeconds ?? elapsedSeconds,
        )),
        averageMetaGoldEarned: mean(simulations.map(({ result, metaGoldEarned }) =>
          result?.metaGoldEarned ?? metaGoldEarned,
        )),
        averageFinalLevel: mean(results.map((result) => result.finalLevel)),
        averageKillCount: mean(results.map((result) => result.killCount)),
        averageSelfDestructDamageTaken: mean(results.map((result) => result.damageTakenBySource.self_destruct ?? 0)),
        averageCollisionDamageTaken: mean(results.map((result) => result.damageTakenBySource.collision ?? 0)),
        averageBossKillSeconds: bossTimes.length > 0 ? mean(bossTimes) : null,
        peakVisibleEntities: Math.max(...simulations.map(({ peakVisibleEntityCount }) =>
          peakVisibleEntityCount,
        )),
        bossRedAreaAttackCount: results.reduce((sum, result) => sum + result.bossRedAreaAttackCount, 0),
        bossEncounterCount: results.filter((result) => (result.bossPhaseReached ?? 0) > 0).length,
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

    console.warn("V1.1 100-run balance report", JSON.stringify(summaries));
    expect(summaries.every((summary) => summary.runs === 100)).toBe(true);
    expect(summaries.every((summary) =>
      summary.defeatCount + summary.victoryCount + summary.unfinishedCount === 100,
    )).toBe(true);
    expect(summaries.every((summary) =>
      summary.averageBossKillSeconds === null || summary.averageBossKillSeconds > 0,
    )).toBe(true);
    expect(summaries.every((summary) => summary.nonFiniteResults === 0)).toBe(true);
    const maximumVisibleEntities =
      waves.simulation.maxAliveEnemies +
      waves.simulation.poolCapacity.attacks +
      waves.simulation.poolCapacity.plants +
      waves.simulation.maxActiveExperienceOrbs +
      waves.simulation.maxActiveDamageTexts;
    expect(summaries.every((summary) =>
      summary.peakVisibleEntities <= maximumVisibleEntities,
    )).toBe(true);
    expect(summaries.every((summary) => summary.clearRatePct >= 0 && summary.clearRatePct <= 100)).toBe(true);
    expect(summaries.every((summary) =>
      summary.bossEncounterCount > 0 || summary.bossRedAreaAttackCount === 0,
    )).toBe(true);
    expect(summaries.every((summary) =>
      summary.bossRedAreaMitigatedHitCount >= 0 &&
      summary.bossRedAreaMitigatedHitCount <= summary.bossRedAreaHitCount,
    )).toBe(true);
    expect(summaries[0]?.bossRedAreaMitigatedHitCount).toBe(0);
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
    expect(summaries.every((summary) => summary.averageLevel === null ||
      Number.isFinite(summary.averageLevel) && summary.minimumLevel !== null &&
      summary.maximumLevel !== null && summary.minimumLevel >= 0 &&
      summary.maximumLevel >= summary.minimumLevel,
    )).toBe(true);
    expect(summaries.every((summary) => summary.averageBossKillSeconds === null ||
      Number.isFinite(summary.averageBossKillSeconds) && summary.averageBossKillSeconds >= 0,
    )).toBe(true);
  });
});

function mean(values: readonly number[]): number {
  return values.length === 0
    ? Number.NaN
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}
