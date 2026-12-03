import type { AudioContextPort } from "./audio/AudioContextPort";

export interface SafeAreaRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Distance from each screen edge to the platform safe area, in platform pixels. */
export interface SafeAreaInsets {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
}

export interface ScreenInfo {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly safeAreaTop: number;
  readonly menuButtonRect: SafeAreaRect | null;
  /** Left, right, and bottom insets. Absent means zero. */
  readonly safeAreaInsets?: SafeAreaInsets;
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
  | { readonly type: "toggle_pause" }
  | { readonly type: "attributes_peek"; readonly active: boolean };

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

  /** Copies text to the system clipboard. Resolves false when unavailable or refused. */
  copyText?(text: string): Promise<boolean>;
  /** Opens a text input and resolves with the confirmed text, or null when cancelled. */
  requestTextInput?(options: TextInputOptions): Promise<string | null>;
  /** Caps the canvas pixel ratio (quality setting). The cap never raises the ratio above 2. */
  setMaxDevicePixelRatio?(maximum: number): void;
}

export interface TextInputOptions {
  readonly title: string;
  readonly maxLength: number;
}
