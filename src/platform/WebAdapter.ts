import type {
  CanvasSurface,
  IPlatformAdapter,
  LifecycleListener,
  SafeAreaRect,
  ScreenInfo,
} from "./IPlatformAdapter";
import { clampDevicePixelRatio } from "./geometry";

const BASE_LOGICAL_WIDTH = 375;
const PORTRAIT_ASPECT_RATIO = 9 / 16;
const SIMULATED_SAFE_AREA_TOP = 16;
const SIMULATED_MENU_WIDTH = 96;
const SIMULATED_MENU_HEIGHT = 32;
const SIMULATED_MENU_TOP = 12;
const SIMULATED_MENU_RIGHT = 12;

export class WebAdapter implements IPlatformAdapter {
  readonly platformName = "Web" as const;

  private readonly canvasElement: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly hideListeners = new Set<LifecycleListener>();
  private readonly showListeners = new Set<LifecycleListener>();
  private readonly storagePrefix = "black-rogue:";

  constructor() {
    this.canvasElement = document.createElement("canvas");
    this.canvasElement.setAttribute("aria-label", "黑色肉鸽平台验证画布");
    this.canvasElement.style.position = "absolute";
    this.canvasElement.style.left = "50%";
    this.canvasElement.style.top = "50%";
    this.canvasElement.style.transform = "translate(-50%, -50%)";
    this.canvasElement.style.background = "#090711";
    this.canvasElement.style.border = "1px solid #403a59";
    this.canvasElement.style.boxShadow = "0 16px 64px #000000a8";
    document.body.style.margin = "0";
    document.body.style.minHeight = "100vh";
    document.body.style.overflow = "hidden";
    document.body.style.background = "#04030a";
    document.body.append(this.canvasElement);

    const context = this.canvasElement.getContext("2d");
    if (!context) {
      throw new Error("当前浏览器无法创建 Canvas 2D 上下文");
    }
    this.context = context;

    this.updateCanvasSize();
    window.addEventListener("resize", this.updateCanvasSize);
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
  }

  getCanvas(): CanvasSurface {
    return this.canvasElement;
  }

  getContext(): CanvasRenderingContext2D {
    return this.context;
  }

  createOffscreenCanvas(width: number, height: number): CanvasSurface {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  getScreenInfo(): ScreenInfo {
    this.updateCanvasSize();
    const dpr = this.getDpr();

    return {
      width: this.canvasElement.width / dpr,
      height: this.canvasElement.height / dpr,
      dpr,
      safeAreaTop: SIMULATED_SAFE_AREA_TOP,
      menuButtonRect: this.getSimulatedMenuButton(this.canvasElement.width / dpr),
    };
  }

  onHide(listener: LifecycleListener): () => void {
    this.hideListeners.add(listener);
    return () => this.hideListeners.delete(listener);
  }

  onShow(listener: LifecycleListener): () => void {
    this.showListeners.add(listener);
    return () => this.showListeners.delete(listener);
  }

  getLocalValue<Value>(key: string): Value | null {
    try {
      const storedValue = window.localStorage.getItem(`${this.storagePrefix}${key}`);
      return storedValue === null ? null : (JSON.parse(storedValue) as Value);
    } catch {
      return null;
    }
  }

  setLocalValue<Value>(key: string, value: Value): void {
    window.localStorage.setItem(`${this.storagePrefix}${key}`, JSON.stringify(value));
  }

  vibrateShort(_type: "heavy" | "medium" | "light" = "light"): void {
    window.navigator.vibrate?.(15);
  }

  requestAnimationFrame(callback: FrameRequestCallback): number {
    return window.requestAnimationFrame(callback);
  }

  cancelAnimationFrame(requestId: number): void {
    window.cancelAnimationFrame(requestId);
  }

  private readonly updateCanvasSize = (): void => {
    const maxWidthFromHeight = window.innerHeight * PORTRAIT_ASPECT_RATIO;
    const width = Math.max(1, Math.min(window.innerWidth, maxWidthFromHeight, BASE_LOGICAL_WIDTH));
    const height = width / PORTRAIT_ASPECT_RATIO;
    const dpr = this.getDpr();
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);

    this.canvasElement.style.width = `${width}px`;
    this.canvasElement.style.height = `${height}px`;
    if (this.canvasElement.width !== pixelWidth || this.canvasElement.height !== pixelHeight) {
      this.canvasElement.width = pixelWidth;
      this.canvasElement.height = pixelHeight;
      this.context?.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  };

  private getDpr(): number {
    return clampDevicePixelRatio(window.devicePixelRatio);
  }

  private getSimulatedMenuButton(screenWidth: number): SafeAreaRect {
    return {
      x: screenWidth - SIMULATED_MENU_RIGHT - SIMULATED_MENU_WIDTH,
      y: SIMULATED_MENU_TOP,
      width: SIMULATED_MENU_WIDTH,
      height: SIMULATED_MENU_HEIGHT,
    };
  }

  private readonly handleVisibilityChange = (): void => {
    const listeners = document.hidden ? this.hideListeners : this.showListeners;
    for (const listener of listeners) {
      listener();
    }
  };
}
