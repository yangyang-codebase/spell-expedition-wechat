import type {
  CanvasSurface,
  DebugInputEvent,
  IPlatformAdapter,
  ScreenInfo,
  UiPointerEvent,
} from "../../src/platform/IPlatformAdapter";
import type { AudioContextPort } from "../../src/platform/audio";

export interface RenderCounters {
  readonly fillRectCalls: number;
  readonly text: readonly string[];
}

export function createRenderContext(): {
  readonly context: CanvasRenderingContext2D;
  readonly counters: RenderCounters;
} {
  let fillRectCalls = 0;
  const text: string[] = [];
  const gradient = { addColorStop: () => undefined };
  const target: Record<string, unknown> = {
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
  };
  const context = new Proxy(target, {
    get(current, property) {
      if (typeof property !== "string") return undefined;
      const existing = current[property];
      if (existing !== undefined) return existing;
      if (property === "fillRect") {
        return () => { fillRectCalls += 1; };
      }
      if (property === "fillText") {
        return (value: unknown) => { text.push(String(value)); };
      }
      return () => undefined;
    },
    set(current, property, value) {
      current[String(property)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;

  return {
    context,
    counters: {
      get fillRectCalls() { return fillRectCalls; },
      get text() { return text; },
    },
  };
}

export function createCanvasSurface(
  context: CanvasRenderingContext2D,
  width = 0,
  height = 0,
): CanvasSurface {
  return {
    width,
    height,
    getContext: () => context,
  };
}

export class FakePlatformAdapter implements IPlatformAdapter {
  readonly platformName = "Web" as const;
  readonly frameCallbacks = new Map<number, FrameRequestCallback>();
  readonly pointerListeners = new Set<(event: UiPointerEvent) => void>();
  readonly debugListeners = new Set<(event: DebugInputEvent) => void>();
  readonly hideListeners = new Set<() => void>();
  readonly showListeners = new Set<() => void>();
  readonly context: CanvasRenderingContext2D;
  readonly offscreenCanvases: CanvasSurface[] = [];
  readonly localValues = new Map<string, unknown>();
  audioContext: AudioContextPort | null = null;
  screen: ScreenInfo = {
    width: 667,
    height: 375,
    dpr: 2,
    safeAreaTop: 20,
    menuButtonRect: { x: 550, y: 8, width: 105, height: 32 },
  };
  private nextFrameId = 1;

  constructor(context: CanvasRenderingContext2D) {
    this.context = context;
  }

  getCanvas(): CanvasSurface {
    return createCanvasSurface(this.context, this.screen.width * this.screen.dpr, this.screen.height * this.screen.dpr);
  }

  getContext(): CanvasRenderingContext2D {
    return this.context;
  }

  createOffscreenCanvas(width: number, height: number): CanvasSurface {
    const canvas = createCanvasSurface(this.context, width, height);
    this.offscreenCanvases.push(canvas);
    return canvas;
  }

  getScreenInfo(): ScreenInfo {
    return this.screen;
  }

  onHide(listener: () => void): () => void {
    this.hideListeners.add(listener);
    return () => { this.hideListeners.delete(listener); };
  }

  onShow(listener: () => void): () => void {
    this.showListeners.add(listener);
    return () => { this.showListeners.delete(listener); };
  }

  onPointerEvent(listener: (event: UiPointerEvent) => void): () => void {
    this.pointerListeners.add(listener);
    return () => { this.pointerListeners.delete(listener); };
  }

  onDebugInput(listener: (event: DebugInputEvent) => void): () => void {
    this.debugListeners.add(listener);
    return () => { this.debugListeners.delete(listener); };
  }

  getLocalValue<Value>(key: string): Value | null {
    return (this.localValues.get(key) as Value | undefined) ?? null;
  }

  setLocalValue<Value>(key: string, value: Value): void {
    this.localValues.set(key, value);
  }

  createAudioContext(): AudioContextPort | null {
    return this.audioContext;
  }

  vibrateShort(_type?: "heavy" | "medium" | "light"): void {}

  requestAnimationFrame(callback: FrameRequestCallback): number {
    const id = this.nextFrameId;
    this.nextFrameId += 1;
    this.frameCallbacks.set(id, callback);
    return id;
  }

  cancelAnimationFrame(requestId: number): void {
    this.frameCallbacks.delete(requestId);
  }

  stepFrame(timestamp: number): void {
    const entry = this.frameCallbacks.entries().next().value as
      | [number, FrameRequestCallback]
      | undefined;
    if (!entry) throw new Error("No frame callback is scheduled");
    this.frameCallbacks.delete(entry[0]);
    entry[1](timestamp);
  }

  emitPointer(event: UiPointerEvent): void {
    for (const listener of this.pointerListeners) listener(event);
  }

  emitDebugInput(event: DebugInputEvent): void {
    for (const listener of this.debugListeners) listener(event);
  }

  hide(): void {
    for (const listener of this.hideListeners) listener();
  }

  show(): void {
    for (const listener of this.showListeners) listener();
  }
}
