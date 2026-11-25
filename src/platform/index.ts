export type {
  CanvasSurface,
  IPlatformAdapter,
  LifecycleListener,
  SafeAreaRect,
  ScreenInfo,
} from "./IPlatformAdapter";
export { WebAdapter } from "./WebAdapter";
export { getWeChatApi, WeChatAdapter } from "./WeChatAdapter";
export { calculateTopBarInsets, clampDevicePixelRatio, MAX_DEVICE_PIXEL_RATIO } from "./geometry";
