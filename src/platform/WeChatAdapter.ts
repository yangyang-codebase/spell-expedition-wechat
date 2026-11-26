import type {
  CanvasSurface,
  DebugInputListener,
  IPlatformAdapter,
  LifecycleListener,
  SafeAreaRect,
  ScreenInfo,
  UiPointerEvent,
  UiPointerListener,
} from "./IPlatformAdapter";
import type { AudioContextPort } from "./audio";
import { clampDevicePixelRatio } from "./geometry";

interface WeChatWindowInfo {
  readonly screenWidth?: number;
  readonly screenHeight?: number;
  readonly windowWidth?: number;
  readonly windowHeight?: number;
  readonly pixelRatio?: number;
  readonly statusBarHeight?: number;
  readonly safeArea?: { readonly y?: number; readonly top?: number };
}

interface WeChatTouchPoint {
  readonly identifier?: number;
  readonly clientX?: number;
  readonly clientY?: number;
  readonly x?: number;
  readonly y?: number;
}

interface WeChatTouchEvent {
  readonly changedTouches?: readonly WeChatTouchPoint[];
}

type WeChatTouchListener = (event: WeChatTouchEvent) => void;

interface WeChatCanvasSurface {
  width: number;
  height: number;
  getContext(contextId: "2d"): CanvasRenderingContext2D | null;
}

interface WeChatApi {
  createCanvas(): WeChatCanvasSurface;
  createOffscreenCanvas?(options?: { type?: "2d"; width?: number; height?: number }): WeChatCanvasSurface;
  getWindowInfo?(): WeChatWindowInfo;
  getSystemInfoSync?(): WeChatWindowInfo;
  getMenuButtonBoundingClientRect?(): SafeAreaRect;
  onHide?(listener: LifecycleListener): void;
  onShow?(listener: LifecycleListener): void;
  onWindowResize?(listener: LifecycleListener): void;
  onTouchStart?(listener: WeChatTouchListener): void;
  onTouchMove?(listener: WeChatTouchListener): void;
  onTouchEnd?(listener: WeChatTouchListener): void;
  onTouchCancel?(listener: WeChatTouchListener): void;
  getStorageSync?<Value>(key: string): Value;
  setStorageSync?<Value>(key: string, value: Value): void;
  vibrateShort?(options?: { type?: "heavy" | "medium" | "light" }): void;
  createWebAudioContext?(): AudioContextPort;
}

export class WeChatAdapter implements IPlatformAdapter {
  readonly platformName = "WeChat Mini Game" as const;

  private readonly canvasElement: WeChatCanvasSurface;
  private readonly context: CanvasRenderingContext2D;
  private readonly hideListeners = new Set<LifecycleListener>();
  private readonly showListeners = new Set<LifecycleListener>();
  private readonly pointerListeners = new Set<UiPointerListener>();
  private screenInfo: ScreenInfo;

  constructor(private readonly api: WeChatApi) {
    this.canvasElement = api.createCanvas();
    this.screenInfo = this.readScreenInfo();

    const context = this.canvasElement.getContext("2d");
    if (!context) {
      throw new Error("微信小游戏运行环境无法创建 Canvas 2D 上下文");
    }
    this.context = context;
    this.applyCanvasSize();

    api.onHide?.(() => this.emitLifecycle(this.hideListeners));
    api.onShow?.(() => this.emitLifecycle(this.showListeners));
    api.onTouchStart?.((event) => this.emitTouchEvents(event, "down"));
    api.onTouchMove?.((event) => this.emitTouchEvents(event, "move"));
    api.onTouchEnd?.((event) => this.emitTouchEvents(event, "up"));
    api.onTouchCancel?.((event) => this.emitTouchEvents(event, "cancel"));
    api.onWindowResize?.(() => {
      this.screenInfo = this.readScreenInfo();
      this.applyCanvasSize();
    });
  }

  getCanvas(): CanvasSurface {
    return this.canvasElement;
  }

  getContext(): CanvasRenderingContext2D {
    return this.context;
  }

  createOffscreenCanvas(width: number, height: number): CanvasSurface {
    const canvas = this.api.createOffscreenCanvas
      ? this.api.createOffscreenCanvas({ type: "2d", width, height })
      : this.api.createCanvas();
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  createAudioContext(): AudioContextPort | null {
    try {
      return this.api.createWebAudioContext?.() ?? null;
    } catch {
      return null;
    }
  }

  getScreenInfo(): ScreenInfo {
    return this.screenInfo;
  }

  onHide(listener: LifecycleListener): () => void {
    this.hideListeners.add(listener);
    return () => this.hideListeners.delete(listener);
  }

  onShow(listener: LifecycleListener): () => void {
    this.showListeners.add(listener);
    return () => this.showListeners.delete(listener);
  }

  onPointerEvent(listener: UiPointerListener): () => void {
    this.pointerListeners.add(listener);
    return () => this.pointerListeners.delete(listener);
  }

  onDebugInput(_listener: DebugInputListener): () => void {
    return () => undefined;
  }

  getLocalValue<Value>(key: string): Value | null {
    try {
      return this.api.getStorageSync?.<Value>(key) ?? null;
    } catch {
      return null;
    }
  }

  setLocalValue<Value>(key: string, value: Value): void {
    this.api.setStorageSync?.(key, value);
  }

  vibrateShort(type: "heavy" | "medium" | "light" = "light"): void {
    this.api.vibrateShort?.({ type });
  }

  requestAnimationFrame(callback: FrameRequestCallback): number {
    if (typeof requestAnimationFrame === "function") {
      return requestAnimationFrame(callback);
    }

    return setTimeout(() => callback(Date.now()), 16);
  }

  cancelAnimationFrame(requestId: number): void {
    if (typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(requestId);
      return;
    }

    clearTimeout(requestId);
  }

  private readScreenInfo(): ScreenInfo {
    let windowInfo: WeChatWindowInfo = {};
    try {
      windowInfo = this.api.getWindowInfo?.() ?? {};
    } catch {
      windowInfo = {};
    }

    let systemInfo: WeChatWindowInfo = {};
    const needsLegacyFallback =
      (!windowInfo.windowWidth && !windowInfo.screenWidth) ||
      windowInfo.pixelRatio === undefined ||
      (windowInfo.safeArea?.top === undefined &&
        windowInfo.safeArea?.y === undefined &&
        windowInfo.statusBarHeight === undefined);
    if (needsLegacyFallback) {
      try {
        systemInfo = this.api.getSystemInfoSync?.() ?? {};
      } catch {
        systemInfo = {};
      }
    }

    const info = { ...systemInfo, ...windowInfo };
    const width = info.windowWidth ?? info.screenWidth ?? this.canvasElement.width ?? 1;
    const height = info.windowHeight ?? info.screenHeight ?? this.canvasElement.height ?? 1;
    const safeAreaTop = info.safeArea?.top ?? info.safeArea?.y ?? info.statusBarHeight ?? 0;

    return {
      width,
      height,
      dpr: clampDevicePixelRatio(info.pixelRatio ?? 1),
      safeAreaTop,
      menuButtonRect: this.readMenuButtonRect(),
    };
  }

  private readMenuButtonRect(): SafeAreaRect | null {
    try {
      return this.api.getMenuButtonBoundingClientRect?.() ?? null;
    } catch {
      return null;
    }
  }

  private applyCanvasSize(): void {
    const pixelWidth = Math.round(this.screenInfo.width * this.screenInfo.dpr);
    const pixelHeight = Math.round(this.screenInfo.height * this.screenInfo.dpr);
    if (this.canvasElement.width !== pixelWidth || this.canvasElement.height !== pixelHeight) {
      this.canvasElement.width = pixelWidth;
      this.canvasElement.height = pixelHeight;
      this.context?.setTransform(this.screenInfo.dpr, 0, 0, this.screenInfo.dpr, 0, 0);
    }
  }

  private emitLifecycle(listeners: ReadonlySet<LifecycleListener>): void {
    for (const listener of listeners) {
      listener();
    }
  }

  private emitTouchEvents(event: WeChatTouchEvent, type: UiPointerEvent["type"]): void {
    for (const [index, touch] of (event.changedTouches ?? []).entries()) {
      const x = touch.clientX ?? touch.x;
      const y = touch.clientY ?? touch.y;
      if (x === undefined || y === undefined) continue;
      const pointerEvent: UiPointerEvent = {
        type,
        pointerId: touch.identifier ?? index,
        x,
        y,
      };
      for (const listener of this.pointerListeners) listener(pointerEvent);
    }
  }
}

export function getWeChatApi(): WeChatApi {
  if (typeof wx === "undefined") {
    throw new Error("当前运行环境中不存在微信小游戏 wx API");
  }
  return wx;
}

declare const wx: WeChatApi | undefined;
