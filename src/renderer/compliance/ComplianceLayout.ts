import { calculateTopBarInsets, clampDevicePixelRatio, logicalSafeAreaInsets } from "../../platform/geometry";
import { waves } from "../../config";
import type { UiRect, UiViewport } from "../ui/UiLayout";
import type { CompliancePanelKind } from "./ComplianceState";

const HEIGHT = waves.simulation.viewportHeightPx;
const EDGE = 18;
const GAP = 8;
const PANEL_WIDTH = 480;
const PANEL_HEIGHTS: Readonly<Record<CompliancePanelKind, number>> = {
  age_rating: 318,
  privacy: 368,
};
const BUTTON_HEIGHT = 46;

export type ComplianceAction = "acknowledge_privacy" | "close_compliance";

export interface ComplianceButton {
  readonly rect: UiRect;
  readonly action: ComplianceAction;
  readonly label: string;
}

export interface ComplianceLayout {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly pixelScale: number;
  readonly panel: UiRect;
  readonly bodyLines: readonly string[];
  readonly buttons: readonly ComplianceButton[];
}

const PANEL_CONTENT: Readonly<Record<CompliancePanelKind, {
  readonly title: string;
  readonly bodyLines: readonly string[];
  readonly action: ComplianceAction;
  readonly label: string;
}>> = {
  age_rating: {
    title: "适龄提示",
    bodyLines: [
      "本游戏为暗黑奇幻题材的几何动作肉鸽。",
      "内容包含幻想战斗与怪物形象，",
      "适合 12 周岁及以上玩家。",
      "游戏无联机、无内购、无充值、无广告。",
    ],
    action: "close_compliance",
    label: "关闭",
  },
  privacy: {
    title: "隐私保护指引",
    bodyLines: [
      "本游戏为纯单机游戏，不设服务器。",
      "游戏不会发起外部网络请求。",
      "我们不收集、不上传任何个人信息。",
      "游戏进度仅保存在你使用的设备本地。",
      "隐私确认记录也保存在设备本地。",
      "只有你点击“导出存档码”时才会写入剪贴板。",
    ],
    action: "acknowledge_privacy",
    label: "同意并继续",
  },
};

export function calculateComplianceLayout(
  kind: CompliancePanelKind,
  viewport: UiViewport,
): ComplianceLayout {
  if (!Number.isFinite(viewport.width) || viewport.width <= 0 ||
      !Number.isFinite(viewport.height) || viewport.height <= 0) {
    throw new RangeError("Viewport dimensions must be positive finite numbers");
  }
  const scale = viewport.height / HEIGHT;
  const width = viewport.width / scale;
  const height = HEIGHT;
  const capsule = viewport.menuButtonRect;
  const logicalCapsule = capsule && {
    x: capsule.x / scale,
    y: capsule.y / scale,
    width: capsule.width / scale,
    height: capsule.height / scale,
  };
  const insets = calculateTopBarInsets(width, viewport.safeAreaTop / scale, logicalCapsule, EDGE, GAP);
  const capsuleSafeTop = logicalCapsule
    ? Math.max(insets.top, logicalCapsule.y + logicalCapsule.height + GAP)
    : insets.top;
  const side = logicalSafeAreaInsets(viewport.safeAreaInsets, scale);
  const sideEdge = Math.max(EDGE, side.left, side.right);
  const bottomPadding = Math.max(16, side.bottom);
  const panelHeight = Math.max(0, Math.min(PANEL_HEIGHTS[kind], height - capsuleSafeTop - bottomPadding));
  const panelY = Math.max(capsuleSafeTop, Math.min((height - panelHeight) / 2, height - bottomPadding - panelHeight));
  const panelWidth = Math.max(0, Math.min(width - sideEdge * 2, PANEL_WIDTH));
  const panel = { x: (width - panelWidth) / 2, y: panelY, width: panelWidth, height: panelHeight };
  const content = PANEL_CONTENT[kind];
  const button = {
    rect: {
      x: panel.x + EDGE,
      y: panel.y + panel.height - BUTTON_HEIGHT - 16,
      width: panel.width - EDGE * 2,
      height: BUTTON_HEIGHT,
    },
    action: content.action,
    label: content.label,
  };
  return {
      width,
    height,
    scale,
    pixelScale: scale * clampDevicePixelRatio(viewport.dpr),
    panel,
    bodyLines: content.bodyLines,
    buttons: [button],
  };
}
