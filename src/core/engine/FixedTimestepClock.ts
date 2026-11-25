export interface FixedTimestepClockOptions {
  readonly stepSeconds: number;
  readonly maxFrameDeltaSeconds: number;
}

export type FixedStepCallback = (stepSeconds: number) => void;

export class FixedTimestepClock {
  private accumulatorSeconds = 0;
  private completedSteps = 0;
  private paused = false;

  constructor(private readonly options: FixedTimestepClockOptions) {
    if (!Number.isFinite(options.stepSeconds) || options.stepSeconds <= 0) {
      throw new RangeError("stepSeconds must be a positive finite number");
    }
    if (!Number.isFinite(options.maxFrameDeltaSeconds) || options.maxFrameDeltaSeconds <= 0) {
      throw new RangeError("maxFrameDeltaSeconds must be a positive finite number");
    }
  }

  get stepSeconds(): number {
    return this.options.stepSeconds;
  }

  get maxFrameDeltaSeconds(): number {
    return this.options.maxFrameDeltaSeconds;
  }

  get elapsedSeconds(): number {
    return this.completedSteps * this.stepSeconds;
  }

  get interpolationAlpha(): number {
    return this.accumulatorSeconds / this.stepSeconds;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  advance(frameDeltaSeconds: number, onFixedStep: FixedStepCallback): number {
    if (this.paused) {
      return 0;
    }

    const safeFrameDelta = Number.isFinite(frameDeltaSeconds)
      ? Math.min(Math.max(0, frameDeltaSeconds), this.maxFrameDeltaSeconds)
      : 0;
    this.accumulatorSeconds += safeFrameDelta;

    let stepsRun = 0;
    const comparisonTolerance = this.stepSeconds * Number.EPSILON * 8;
    while (
      !this.paused &&
      this.accumulatorSeconds + comparisonTolerance >= this.stepSeconds
    ) {
      this.accumulatorSeconds = Math.max(0, this.accumulatorSeconds - this.stepSeconds);
      this.completedSteps += 1;
      stepsRun += 1;
      onFixedStep(this.stepSeconds);
    }

    return stepsRun;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  reset(): void {
    this.accumulatorSeconds = 0;
    this.completedSteps = 0;
    this.paused = false;
  }
}
