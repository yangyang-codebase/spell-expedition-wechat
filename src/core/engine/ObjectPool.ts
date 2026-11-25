export interface ObjectPoolOptions {
  readonly initialCapacity?: number;
}

export class ObjectPool<Value extends object> {
  private readonly available: Value[] = [];
  private readonly active = new Set<Value>();
  private readonly allValues = new Set<Value>();

  constructor(
    private readonly createValue: () => Value,
    options: ObjectPoolOptions = {},
  ) {
    const initialCapacity = options.initialCapacity ?? 0;
    if (!Number.isSafeInteger(initialCapacity) || initialCapacity < 0) {
      throw new RangeError("initialCapacity must be a non-negative safe integer");
    }

    for (let index = 0; index < initialCapacity; index += 1) {
      this.available.push(this.createAndRegisterValue());
    }
  }

  get activeCount(): number {
    return this.active.size;
  }

  get availableCount(): number {
    return this.available.length;
  }

  get totalCreatedCount(): number {
    return this.allValues.size;
  }

  acquire(): Value {
    const value = this.available.pop() ?? this.createAndRegisterValue();
    this.active.add(value);
    return value;
  }

  release(value: Value): boolean {
    if (!this.active.delete(value)) {
      return false;
    }

    this.available.push(value);
    return true;
  }

  reset(): void {
    this.active.clear();
    this.available.length = 0;
    for (const value of this.allValues) {
      this.available.push(value);
    }
  }

  private createAndRegisterValue(): Value {
    const value = this.createValue();
    if (this.allValues.has(value)) {
      throw new Error("ObjectPool factory must return a new inactive object");
    }

    this.allValues.add(value);
    return value;
  }
}
