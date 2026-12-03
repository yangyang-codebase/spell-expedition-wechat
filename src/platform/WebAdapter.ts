import type {
  CanvasSurface,
  DebugInputEvent,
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

const LANDSCAPE_ASPECT_RATIO = 16 / 9;
const MAX_WEB_CANVAS_WIDTH_PX = 960;
const SIMULATED_SAFE_AREA_TOP = 16;
const SIMULATED_MENU_WIDTH = 96;
const SIMULATED_MENU_HEIGHT = 32;
const SIMULATED_MENU_TOP = 12;
const SIMULATED_MENU_RIGHT = 12;
/** `?safe=notch` simulates an iPhone held in landscape: no top inset, side notches, home indicator. */
const SIMULATED_NOTCH_INSETS = { left: 47, right: 47, bottom: 21 } as const;
const FALLBACK_MOUSE_POINTER_ID = 1;
const FALLBACK_TOUCH_POINTER_OFFSET = 2;

export interface CanvasClientRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export function calculateWebCanvasSize(
  availableWidth: number,
  availableHeight: number,
): { readonly width: number; readonly height: number } {
  const width = Math.max(1, Math.min(
    availableWidth,
    availableHeight * LANDSCAPE_ASPECT_RATIO,
    MAX_WEB_CANVAS_WIDTH_PX,
  ));
  return { width, height: width / LANDSCAPE_ASPECT_RATIO };
}

export function clientPointToScreen(
  clientX: number,
  clientY: number,
  rect: CanvasClientRect,
  screen: Pick<ScreenInfo, "width" | "height">,
): { readonly x: number; readonly y: number } | undefined {
  if (rect.width <= 0 || rect.height <= 0) return undefined;
  return {
    x: (clientX - rect.left) * screen.width / rect.width,
    y: (clientY - rect.top) * screen.height / rect.height,
  };
}

export class WebAdapter implements IPlatformAdapter {
  readonly platformName = "Web" as const;

  private readonly canvasElement: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly hideListeners = new Set<LifecycleListener>();
  private readonly showListeners = new Set<LifecycleListener>();
  private readonly pointerListeners = new Set<UiPointerListener>();
  private readonly debugInputListeners = new Set<DebugInputListener>();
  private readonly pressedMovementKeys = new Set<string>();
  private screenInfo!: ScreenInfo;
  private mousePointerActive = false;
  private attributesPeekPressed = false;
  private maxDevicePixelRatio = Number.POSITIVE_INFINITY;

  constructor() {
    this.canvasElement = document.createElement("canvas");
    this.canvasElement.setAttribute("aria-label", "黑色肉鸽游戏画布");
    this.canvasElement.style.position = "absolute";
    this.canvasElement.style.left = "50%";
    this.canvasElement.style.top = "50%";
    this.canvasElement.style.transform = "translate(-50%, -50%)";
    this.canvasElement.style.background = "#090711";
    this.canvasElement.style.border = "0";
    this.canvasElement.style.outline = "1px solid #403a59";
    this.canvasElement.style.boxShadow = "0 16px 64px #000000a8";
    this.canvasElement.style.touchAction = "none";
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
    this.installPointerListeners();
    window.addEventListener("resize", this.updateCanvasSize);
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleWindowBlur);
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

  createAudioContext(): AudioContextPort | null {
    if (typeof AudioContext === "undefined") return null;
    try {
      return new AudioContext();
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

  onDebugInput(listener: DebugInputListener): () => void {
    this.debugInputListeners.add(listener);
    return () => this.debugInputListeners.delete(listener);
  }

  getLocalValue<Value>(key: string): Value | null {
    try {
      const storedValue = window.localStorage.getItem(key);
      return storedValue === null ? null : (JSON.parse(storedValue) as Value);
    } catch {
      return null;
    }
  }

  setLocalValue<Value>(key: string, value: Value): void {
    window.localStorage.setItem(key, JSON.stringify(value));
  }

  vibrateShort(_type: "heavy" | "medium" | "light" = "light"): void {
    window.navigator.vibrate?.(15);
  }

  requestAnimationFrame(callback: FrameRequestCallback): number {
    return window.requestAnimationFrame(callback);
  }

  setMaxDevicePixelRatio(maximum: number): void {
    if (!Number.isFinite(maximum) || maximum <= 0 || maximum === this.maxDevicePixelRatio) return;
    this.maxDevicePixelRatio = maximum;
    this.updateCanvasSize();
  }

  async copyText(text: string): Promise<boolean> {
    try {
      if (!window.navigator.clipboard?.writeText) return false;
      await window.navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  requestTextInput(options: { readonly title: string; readonly maxLength: number }): Promise<string | null> {
    try {
      const value = window.prompt(options.title, "");
      return Promise.resolve(value === null ? null : value.slice(0, options.maxLength));
    } catch {
      return Promise.resolve(null);
    }
  }

  cancelAnimationFrame(requestId: number): void {
    window.cancelAnimationFrame(requestId);
  }

  private readonly updateCanvasSize = (): void => {
    const { width, height } = calculateWebCanvasSize(window.innerWidth, window.innerHeight);
    const dpr = this.getDpr();
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);

    if (this.canvasElement.style.width !== `${width}px`) {
      this.canvasElement.style.width = `${width}px`;
    }
    if (this.canvasElement.style.height !== `${height}px`) {
      this.canvasElement.style.height = `${height}px`;
    }
    if (this.canvasElement.width !== pixelWidth || this.canvasElement.height !== pixelHeight) {
      this.canvasElement.width = pixelWidth;
      this.canvasElement.height = pixelHeight;
      this.context?.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const notch = this.simulatesNotch();
    this.screenInfo = {
      width,
      height,
      dpr,
      safeAreaTop: notch ? 0 : SIMULATED_SAFE_AREA_TOP,
      menuButtonRect: this.getSimulatedMenuButton(width - (notch ? SIMULATED_NOTCH_INSETS.right : 0)),
      safeAreaInsets: notch ? SIMULATED_NOTCH_INSETS : { left: 0, right: 0, bottom: 0 },
    };
  };

  private simulatesNotch(): boolean {
    try {
      return new URLSearchParams(window.location.search).get("safe") === "notch";
    } catch {
      return false;
    }
  }

  private getDpr(): number {
    return Math.min(clampDevicePixelRatio(window.devicePixelRatio), this.maxDevicePixelRatio);
  }

  private getSimulatedMenuButton(screenWidth: number): SafeAreaRect {
    return {
      x: screenWidth - SIMULATED_MENU_RIGHT - SIMULATED_MENU_WIDTH,
      y: SIMULATED_MENU_TOP,
      width: SIMULATED_MENU_WIDTH,
      height: SIMULATED_MENU_HEIGHT,
    };
  }

  private installPointerListeners(): void {
    if (typeof PointerEvent !== "undefined") {
      this.canvasElement.addEventListener("pointerdown", this.handlePointerDown, { passive: false });
      this.canvasElement.addEventListener("pointermove", this.handlePointerMove, { passive: false });
      this.canvasElement.addEventListener("pointerup", this.handlePointerUp, { passive: false });
      this.canvasElement.addEventListener("pointercancel", this.handlePointerCancel, { passive: false });
      return;
    }

    this.canvasElement.addEventListener("touchstart", this.handleTouchStart, { passive: false });
    this.canvasElement.addEventListener("touchmove", this.handleTouchMove, { passive: false });
    this.canvasElement.addEventListener("touchend", this.handleTouchEnd, { passive: false });
    this.canvasElement.addEventListener("touchcancel", this.handleTouchCancel, { passive: false });
    this.canvasElement.addEventListener("mousedown", this.handleMouseDown);
    window.addEventListener("mousemove", this.handleMouseMove);
    window.addEventListener("mouseup", this.handleMouseUp);
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      this.canvasElement.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional on older browser implementations.
    }
    this.emitPointerEvent(event, "down");
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    event.preventDefault();
    this.emitPointerEvent(event, "move");
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    event.preventDefault();
    this.emitPointerEvent(event, "up");
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    event.preventDefault();
    this.emitPointerEvent(event, "cancel");
  };

  private readonly handleTouchStart = (event: TouchEvent): void => {
    this.emitChangedTouches(event, "down");
  };

  private readonly handleTouchMove = (event: TouchEvent): void => {
    this.emitChangedTouches(event, "move");
  };

  private readonly handleTouchEnd = (event: TouchEvent): void => {
    this.emitChangedTouches(event, "up");
  };

  private readonly handleTouchCancel = (event: TouchEvent): void => {
    this.emitChangedTouches(event, "cancel");
  };

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0) return;
    this.mousePointerActive = true;
    event.preventDefault();
    this.emitPointer(FALLBACK_MOUSE_POINTER_ID, event.clientX, event.clientY, "down");
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
    if (!this.mousePointerActive) return;
    event.preventDefault();
    this.emitPointer(FALLBACK_MOUSE_POINTER_ID, event.clientX, event.clientY, "move");
  };

  private readonly handleMouseUp = (event: MouseEvent): void => {
    if (!this.mousePointerActive) return;
    this.mousePointerActive = false;
    event.preventDefault();
    this.emitPointer(FALLBACK_MOUSE_POINTER_ID, event.clientX, event.clientY, "up");
  };

  private emitPointerEvent(event: PointerEvent, type: UiPointerEvent["type"]): void {
    this.emitPointer(event.pointerId, event.clientX, event.clientY, type);
  }

  private emitChangedTouches(event: TouchEvent, type: UiPointerEvent["type"]): void {
    event.preventDefault();
    for (const touch of event.changedTouches) {
      this.emitPointer(
        touch.identifier + FALLBACK_TOUCH_POINTER_OFFSET,
        touch.clientX,
        touch.clientY,
        type,
      );
    }
  }

  private emitPointer(
    pointerId: number,
    clientX: number,
    clientY: number,
    type: UiPointerEvent["type"],
  ): void {
    const rect = this.canvasElement.getBoundingClientRect();
    const point = clientPointToScreen(clientX, clientY, rect, this.screenInfo);
    if (!point) return;
    const event: UiPointerEvent = {
      type,
      pointerId,
      x: point.x,
      y: point.y,
    };
    for (const listener of this.pointerListeners) listener(event);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    this.handleKeyboardEvent(event, true);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.handleKeyboardEvent(event, false);
  };

  private handleKeyboardEvent(event: KeyboardEvent, isDown: boolean): void {
    const key = event.key.toLowerCase();
    if (key === "tab") {
      event.preventDefault();
      if (isDown && !event.repeat && !this.attributesPeekPressed) {
        this.attributesPeekPressed = true;
        this.emitAttributesPeek(true);
      } else if (!isDown) {
        this.releaseAttributesPeek();
      }
      return;
    }
    if (isMovementKey(key)) {
      event.preventDefault();
      let changed = false;
      if (isDown && !this.pressedMovementKeys.has(key)) {
        this.pressedMovementKeys.add(key);
        changed = true;
      } else if (!isDown) {
        changed = this.pressedMovementKeys.delete(key);
      }
      if (changed) this.emitMovement();
      return;
    }
    if (!isDown || event.repeat) return;

    let input: DebugInputEvent | undefined;
    if (key === "1") input = { type: "activate_skill", slot: 0 };
    if (key === "2") input = { type: "activate_skill", slot: 1 };
    if (key === " " || key === "space" || key === "escape") {
      input = { type: "toggle_pause" };
    }
    if (!input) return;
    event.preventDefault();
    for (const listener of this.debugInputListeners) listener(input);
  }

  private emitMovement(): void {
    const x = Number(this.pressedMovementKeys.has("d") || this.pressedMovementKeys.has("arrowright")) -
      Number(this.pressedMovementKeys.has("a") || this.pressedMovementKeys.has("arrowleft"));
    const y = Number(this.pressedMovementKeys.has("s") || this.pressedMovementKeys.has("arrowdown")) -
      Number(this.pressedMovementKeys.has("w") || this.pressedMovementKeys.has("arrowup"));
    const length = Math.hypot(x, y);
    const input: DebugInputEvent = {
      type: "movement",
      x: length > 1 ? x / length : x,
      y: length > 1 ? y / length : y,
    };
    for (const listener of this.debugInputListeners) listener(input);
  }

  private readonly clearPressedMovementKeys = (): void => {
    if (this.pressedMovementKeys.size === 0) return;
    this.pressedMovementKeys.clear();
    this.emitMovement();
  };

  private readonly handleWindowBlur = (): void => {
    this.clearPressedMovementKeys();
    this.releaseAttributesPeek();
  };

  private releaseAttributesPeek(): void {
    if (!this.attributesPeekPressed) return;
    this.attributesPeekPressed = false;
    this.emitAttributesPeek(false);
  }

  private emitAttributesPeek(active: boolean): void {
    const input: DebugInputEvent = { type: "attributes_peek", active };
    for (const listener of this.debugInputListeners) listener(input);
  }

  private readonly handleVisibilityChange = (): void => {
    const hidden = document.hidden;
    if (hidden) {
      this.clearPressedMovementKeys();
      this.releaseAttributesPeek();
    }
    const listeners = hidden ? this.hideListeners : this.showListeners;
    for (const listener of listeners) listener();
  };
}

function isMovementKey(key: string): boolean {
  return key === "w" || key === "a" || key === "s" || key === "d" ||
    key === "arrowup" || key === "arrowleft" || key === "arrowdown" || key === "arrowright";
}
