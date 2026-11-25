import { describe, expect, it } from "vitest";
import { ObjectPool } from "../../../src/core/engine/ObjectPool";

interface ReusableItem {
  value: number;
}

describe("ObjectPool", () => {
  it("preallocates and reuses the same object references", () => {
    let factoryCalls = 0;
    const pool = new ObjectPool<ReusableItem>(
      () => ({ value: factoryCalls++ }),
      { initialCapacity: 2 },
    );

    expect(pool.totalCreatedCount).toBe(2);
    const first = pool.acquire();
    const second = pool.acquire();
    expect(pool.activeCount).toBe(2);
    expect(pool.totalCreatedCount).toBe(2);

    expect(pool.release(first)).toBe(true);
    const reused = pool.acquire();
    expect(reused).toBe(first);
    expect(pool.activeCount).toBe(2);
    expect(pool.totalCreatedCount).toBe(2);
    expect(pool.release(second)).toBe(true);
    expect(pool.release(reused)).toBe(true);
    expect(pool.activeCount).toBe(0);
  });

  it("handles high-frequency acquire and release without growing the pool", () => {
    let factoryCalls = 0;
    const pool = new ObjectPool(() => ({ id: factoryCalls++ }), { initialCapacity: 4 });
    let activeBatch = Array.from({ length: 4 }, () => pool.acquire());
    const originalReferences = new Set(activeBatch);

    for (let iteration = 0; iteration < 20_000; iteration += 1) {
      for (const item of activeBatch) {
        expect(pool.release(item)).toBe(true);
      }
      activeBatch = Array.from({ length: 4 }, () => pool.acquire());
      expect(activeBatch.every((item) => originalReferences.has(item))).toBe(true);
      expect(new Set(activeBatch).size).toBe(4);
      expect(pool.activeCount).toBe(4);
    }

    expect(pool.totalCreatedCount).toBe(4);
    expect(factoryCalls).toBe(4);
    expect(pool.activeCount).toBe(4);
  });

  it("ignores duplicate releases and returns all active values on reset", () => {
    const pool = new ObjectPool(() => ({ value: 0 }));
    const first = pool.acquire();
    const second = pool.acquire();

    expect(pool.release(first)).toBe(true);
    expect(pool.release(first)).toBe(false);
    expect(pool.activeCount).toBe(1);

    pool.reset();
    expect(pool.activeCount).toBe(0);
    expect(pool.availableCount).toBe(2);
    expect(pool.release(second)).toBe(false);
  });
});
