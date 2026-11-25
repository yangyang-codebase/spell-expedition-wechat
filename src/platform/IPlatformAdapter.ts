export interface SafeAreaRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ScreenInfo {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly safeAreaTop: number;
  readonly menuButtonRect: SafeAreaRect | null;
}

export interface CanvasSurface {
  width: number;
  height: number;
  getContext(contextId: "2d"): CanvasRenderingContext2D | null;
}

export type LifecycleListener = () => void;

export interface IPlatformAdapter {
  readonly platformName: "Web" | "WeChat Mini Game";

  getCanvas(): CanvasSurface;
  getContext(): CanvasRenderingContext2D;
  createOffscreenCanvas(width: number, height: number): CanvasSurface;
  getScreenInfo(): ScreenInfo;

  onHide(listener: LifecycleListener): () => void;
  onShow(listener: LifecycleListener): () => void;

  getLocalValue<Value>(key: string): Value | null;
  setLocalValue<Value>(key: string, value: Value): void;
  vibrateShort(type?: "heavy" | "medium" | "light"): void;

  requestAnimationFrame(callback: FrameRequestCallback): number;
  cancelAnimationFrame(requestId: number): void;
}
