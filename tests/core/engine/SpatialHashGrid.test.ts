import { describe, expect, it } from "vitest";
import { SpatialHashGrid, type SpatialEntity } from "../../../src/core/engine/SpatialHashGrid";

interface TestEntity extends SpatialEntity {
  readonly id: number;
}

function bruteForceCircle(
  entities: readonly TestEntity[],
  x: number,
  y: number,
  radius: number,
): TestEntity[] {
  return entities.filter((entity) => {
    const offsetX = entity.x - x;
    const offsetY = entity.y - y;
    const reach = radius + (entity.radius ?? 0);
    return offsetX * offsetX + offsetY * offsetY <= reach * reach;
  });
}

function sortedIds(entities: readonly TestEntity[]): number[] {
  return entities.map(({ id }) => id).sort((first, second) => first - second);
}

describe("SpatialHashGrid", () => {
  it("matches brute-force circular overlap queries without duplicate results", () => {
    const entities: TestEntity[] = Array.from({ length: 500 }, (_, id) => ({
      id,
      x: ((id * 73) % 997) - 498,
      y: ((id * 193) % 991) - 495,
      radius: (id % 9) * 1.25,
    }));
    const grid = new SpatialHashGrid<TestEntity>(32);
    for (const entity of entities) {
      grid.insert(entity);
    }

    for (let index = 0; index < entities.length; index += 1) {
      const entity = entities[index]!;
      const radius = (index % 7) * 9;
      expect(sortedIds(grid.queryCircle(entity.x, entity.y, radius))).toEqual(
        sortedIds(bruteForceCircle(entities, entity.x, entity.y, radius)),
      );

      const nearby = grid.queryNearby(entity, radius);
      const expected = bruteForceCircle(entities, entity.x, entity.y, entity.radius! + radius)
        .filter((candidate) => candidate !== entity);
      expect(sortedIds(nearby)).toEqual(sortedIds(expected));
      expect(new Set(nearby).size).toBe(nearby.length);
    }
  });

  it("updates an entity's occupied cells and clears all indexed entities", () => {
    const grid = new SpatialHashGrid<TestEntity>(10);
    const entity: TestEntity = { id: 1, x: -15, y: -15, radius: 2 };
    grid.insert(entity);
    expect(grid.queryCircle(-15, -15, 0)).toEqual([entity]);

    Object.assign(entity, { x: 45, y: 45 });
    grid.insert(entity);
    expect(grid.queryCircle(-15, -15, 0)).toEqual([]);
    expect(grid.queryCircle(45, 45, 0)).toEqual([entity]);
    expect(grid.size).toBe(1);

    grid.clear();
    expect(grid.size).toBe(0);
    expect(grid.queryCircle(45, 45, 100)).toEqual([]);
  });

  it("inserts and queries 500 entities within the benchmark budget", () => {
    const entities: TestEntity[] = Array.from({ length: 500 }, (_, id) => ({
      id,
      x: ((id * 71) % 1201) - 600,
      y: ((id * 127) % 1193) - 596,
      radius: (id % 5) + 1,
    }));
    const grid = new SpatialHashGrid<TestEntity>(40);
    const startTime = performance.now();

    for (const entity of entities) {
      grid.insert(entity);
    }
    const candidateCount = entities.reduce(
      (total, entity) => total + grid.queryNearby(entity, 40).length,
      0,
    );
    const elapsedMilliseconds = performance.now() - startTime;

    expect(grid.size).toBe(500);
    expect(candidateCount).toBeGreaterThan(0);
    expect(elapsedMilliseconds).toBeLessThan(1000);
  });
});
