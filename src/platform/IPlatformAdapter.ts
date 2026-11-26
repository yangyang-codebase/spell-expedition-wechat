import type { AudioContextPort } from "./audio/AudioContextPort";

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

export interface UiPointerEvent {
  readonly type: "down" | "move" | "up" | "cancel";
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
}

export type UiPointerListener = (event: UiPointerEvent) => void;

export type DebugInputEvent =
  | { readonly type: "movement"; readonly x: number; readonly y: number }
  | { readonly type: "activate_skill"; readonly slot: 0 | 1 }
  | { readonly type: "toggle_pause" };

export type DebugInputListener = (event: DebugInputEvent) => void;

export interface IPlatformAdapter {
  readonly platformName: "Web" | "WeChat Mini Game";

  getCanvas(): CanvasSurface;
  getContext(): CanvasRenderingContext2D;
  createOffscreenCanvas(width: number, height: number): CanvasSurface;
  createAudioContext(): AudioContextPort | null;
  getScreenInfo(): ScreenInfo;

  onHide(listener: LifecycleListener): () => void;
  onShow(listener: LifecycleListener): () => void;
  onPointerEvent(listener: UiPointerListener): () => void;
  onDebugInput(listener: DebugInputListener): () => void;

  getLocalValue<Value>(key: string): Value | null;
  setLocalValue<Value>(key: string, value: Value): void;
  vibrateShort(type?: "heavy" | "medium" | "light"): void;

  requestAnimationFrame(callback: FrameRequestCallback): number;
  cancelAnimationFrame(requestId: number): void;
}
