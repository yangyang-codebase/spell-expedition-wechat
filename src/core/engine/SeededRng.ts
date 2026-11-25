export interface WeightedItem<Value> {
  readonly value: Value;
  readonly weight: number;
}

const UINT32_RANGE = 0x1_0000_0000;
const MULBERRY_INCREMENT = 0x6d2b79f5;

export class SeededRng {
  private state: number;

  constructor(seed: number) {
    if (!Number.isSafeInteger(seed)) {
      throw new RangeError("seed must be a safe integer");
    }
    this.state = seed >>> 0;
  }

  nextFloat(): number {
    this.state = (this.state + MULBERRY_INCREMENT) >>> 0;
    let mixed = this.state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / UINT32_RANGE;
  }

  nextInt(minInclusive: number, maxExclusive: number): number {
    if (!Number.isSafeInteger(minInclusive) || !Number.isSafeInteger(maxExclusive)) {
      throw new RangeError("integer range endpoints must be safe integers");
    }
    const range = maxExclusive - minInclusive;
    if (range <= 0 || range > UINT32_RANGE) {
      throw new RangeError("integer range must be positive and no larger than 2^32");
    }

    return minInclusive + Math.floor(this.nextFloat() * range);
  }

  weightedChoice<Value>(items: readonly WeightedItem<Value>[]): Value {
    if (items.length === 0) {
      throw new RangeError("weightedChoice requires at least one item");
    }

    let totalWeight = 0;
    for (const item of items) {
      if (!Number.isFinite(item.weight) || item.weight < 0) {
        throw new RangeError("weights must be non-negative finite numbers");
      }
      totalWeight += item.weight;
    }
    if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
      throw new RangeError("weightedChoice requires a positive finite total weight");
    }

    const target = this.nextFloat() * totalWeight;
    let cumulativeWeight = 0;
    let lastPositiveItem: Value | undefined;
    for (const item of items) {
      if (item.weight === 0) {
        continue;
      }
      lastPositiveItem = item.value;
      cumulativeWeight += item.weight;
      if (target < cumulativeWeight) {
        return item.value;
      }
    }

    return lastPositiveItem as Value;
  }

  shuffle<Value>(items: readonly Value[]): Value[] {
    const shuffledItems = [...items];
    for (let index = shuffledItems.length - 1; index > 0; index -= 1) {
      const swapIndex = this.nextInt(0, index + 1);
      [shuffledItems[index], shuffledItems[swapIndex]] = [
        shuffledItems[swapIndex]!,
        shuffledItems[index]!,
      ];
    }
    return shuffledItems;
  }
}
