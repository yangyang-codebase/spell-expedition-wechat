export type {
  CanvasSurface,
  DebugInputEvent,
  DebugInputListener,
  IPlatformAdapter,
  LifecycleListener,
  SafeAreaInsets,
  SafeAreaRect,
  ScreenInfo,
  TextInputOptions,
  UiPointerEvent,
  UiPointerListener,
} from "./IPlatformAdapter";
export { AudioSynthesizer } from "./audio";
export type { AudioContextPort, SoundCue } from "./audio";
export { PlatformSaveStorage } from "./storage";
export { WebAdapter } from "./WebAdapter";
export { getWeChatApi, WeChatAdapter } from "./WeChatAdapter";
export {
  calculateTopBarInsets,
  clampDevicePixelRatio,
  logicalSafeAreaInsets,
  MAX_DEVICE_PIXEL_RATIO,
  readSafeAreaInsets,
  ZERO_SAFE_AREA_INSETS,
} from "./geometry";
