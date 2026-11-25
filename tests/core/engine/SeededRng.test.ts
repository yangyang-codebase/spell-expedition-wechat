import { describe, expect, it } from "vitest";
import { SeededRng } from "../../../src/core/engine/SeededRng";

describe("SeededRng", () => {
  it("replays the same floating point sequence from the same seed", () => {
    const first = new SeededRng(20_260_101);
    const second = new SeededRng(20_260_101);
    const firstSequence = Array.from({ length: 100 }, () => first.nextFloat());
    const secondSequence = Array.from({ length: 100 }, () => second.nextFloat());

    expect(firstSequence).toEqual(secondSequence);
    expect(firstSequence.every((value) => value >= 0 && value < 1)).toBe(true);
  });

  it("replays integer and weighted selections from the same seed", () => {
    const first = new SeededRng(42);
    const second = new SeededRng(42);
    const weightedItems = [
      { value: "common", weight: 60 },
      { value: "rare", weight: 25 },
      { value: "epic", weight: 12 },
      { value: "legendary", weight: 3 },
    ] as const;

    expect(Array.from({ length: 100 }, () => first.nextInt(-5, 12))).toEqual(
      Array.from({ length: 100 }, () => second.nextInt(-5, 12)),
    );

    const firstWeighted = new SeededRng(42);
    const secondWeighted = new SeededRng(42);
    expect(Array.from({ length: 100 }, () => firstWeighted.weightedChoice(weightedItems))).toEqual(
      Array.from({ length: 100 }, () => secondWeighted.weightedChoice(weightedItems)),
    );
  });

  it("shuffles deterministically without changing the input array", () => {
    const input = ["a", "b", "c", "d", "e"];
    const first = new SeededRng(7);
    const second = new SeededRng(7);

    expect(first.shuffle(input)).toEqual(second.shuffle(input));
    expect(input).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("ignores zero-weight entries and rejects invalid weighted input", () => {
    const rng = new SeededRng(1);
    for (let index = 0; index < 20; index += 1) {
      expect(rng.weightedChoice([{ value: "only", weight: 1 }, { value: "never", weight: 0 }])).toBe(
        "only",
      );
    }

    expect(() => rng.weightedChoice([])).toThrow(RangeError);
    expect(() => rng.weightedChoice([{ value: "bad", weight: -1 }])).toThrow(RangeError);
    expect(() => rng.weightedChoice([{ value: "zero", weight: 0 }])).toThrow(RangeError);
  });
});
