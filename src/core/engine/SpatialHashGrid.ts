export interface SpatialEntity {
  readonly x: number;
  readonly y: number;
  readonly radius?: number;
}

interface CellRange {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export class SpatialHashGrid<Entity extends SpatialEntity> {
  private readonly cells = new Map<string, Set<Entity>>();
  private readonly entityCells = new Map<Entity, string[]>();

  constructor(readonly cellSize: number) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new RangeError("cellSize must be a positive finite number");
    }
  }

  get size(): number {
    return this.entityCells.size;
  }

  insert(entity: Entity): void {
    this.validateEntity(entity);
    this.remove(entity);

    const radius = entity.radius ?? 0;
    const range = this.getCellRange(
      entity.x - radius,
      entity.x + radius,
      entity.y - radius,
      entity.y + radius,
    );
    const occupiedCells: string[] = [];

    for (let cellX = range.minX; cellX <= range.maxX; cellX += 1) {
      for (let cellY = range.minY; cellY <= range.maxY; cellY += 1) {
        const key = this.getCellKey(cellX, cellY);
        let cell = this.cells.get(key);
        if (!cell) {
          cell = new Set<Entity>();
          this.cells.set(key, cell);
        }
        cell.add(entity);
        occupiedCells.push(key);
      }
    }

    this.entityCells.set(entity, occupiedCells);
  }

  remove(entity: Entity): boolean {
    const occupiedCells = this.entityCells.get(entity);
    if (!occupiedCells) {
      return false;
    }

    for (const key of occupiedCells) {
      const cell = this.cells.get(key);
      cell?.delete(entity);
      if (cell?.size === 0) {
        this.cells.delete(key);
      }
    }
    this.entityCells.delete(entity);
    return true;
  }

  clear(): void {
    this.cells.clear();
    this.entityCells.clear();
  }

  queryCircle(x: number, y: number, radius: number): Entity[] {
    this.validateCircle(x, y, radius);

    const range = this.getCellRange(x - radius, x + radius, y - radius, y + radius);
    const candidates = new Set<Entity>();
    const matches: Entity[] = [];

    for (let cellX = range.minX; cellX <= range.maxX; cellX += 1) {
      for (let cellY = range.minY; cellY <= range.maxY; cellY += 1) {
        const cell = this.cells.get(this.getCellKey(cellX, cellY));
        if (!cell) {
          continue;
        }

        for (const entity of cell) {
          if (candidates.has(entity)) {
            continue;
          }
          candidates.add(entity);

          const reach = radius + (entity.radius ?? 0);
          const offsetX = entity.x - x;
          const offsetY = entity.y - y;
          if (offsetX * offsetX + offsetY * offsetY <= reach * reach) {
            matches.push(entity);
          }
        }
      }
    }

    return matches;
  }

  queryNearby(entity: Entity, additionalRange = 0): Entity[] {
    this.validateEntity(entity);
    this.validateRange(additionalRange);

    return this.queryCircle(entity.x, entity.y, (entity.radius ?? 0) + additionalRange)
      .filter((candidate) => candidate !== entity);
  }

  private validateEntity(entity: Entity): void {
    if (!Number.isFinite(entity.x) || !Number.isFinite(entity.y)) {
      throw new RangeError("entity coordinates must be finite numbers");
    }
    this.validateRange(entity.radius ?? 0);
  }

  private validateCircle(x: number, y: number, radius: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError("circle coordinates must be finite numbers");
    }
    this.validateRange(radius);
  }

  private validateRange(radius: number): void {
    if (!Number.isFinite(radius) || radius < 0) {
      throw new RangeError("radius must be a non-negative finite number");
    }
  }

  private getCellRange(minX: number, maxX: number, minY: number, maxY: number): CellRange {
    return {
      minX: Math.floor(minX / this.cellSize),
      maxX: Math.floor(maxX / this.cellSize),
      minY: Math.floor(minY / this.cellSize),
      maxY: Math.floor(maxY / this.cellSize),
    };
  }

  private getCellKey(cellX: number, cellY: number): string {
    return `${cellX},${cellY}`;
  }
}
