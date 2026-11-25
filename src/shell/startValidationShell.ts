import type { CanvasSurface, IPlatformAdapter } from "../platform/IPlatformAdapter";
import { calculateTopBarInsets } from "../platform/geometry";

const BACKGROUND_COLOR = "#090711";
const ACCENT_COLOR = "#56f0ff";
const SOFT_ACCENT_COLOR = "#b74dff";
const GLOW_ASSET_SIZE = 128;
const EDGE_PADDING = 12;
const MENU_GAP = 8;

export function startValidationShell(platform: IPlatformAdapter): void {
  const context = platform.getContext();
  const glowAsset = createGlowAsset(platform);
  let hideCount = 0;

  platform.onHide(() => {
    hideCount += 1;
  });

  const renderFrame: FrameRequestCallback = () => {
    const screen = platform.getScreenInfo();
    const insets = calculateTopBarInsets(
      screen.width,
      screen.safeAreaTop,
      screen.menuButtonRect,
      EDGE_PADDING,
      MENU_GAP,
    );

    context.fillStyle = BACKGROUND_COLOR;
    context.fillRect(0, 0, screen.width, screen.height);
    drawBackdrop(context, screen.width, screen.height);
    drawGeometry(context, glowAsset, screen.width, screen.height);
    drawMenuButtonPlaceholder(context, screen.menuButtonRect);
    drawTopBar(context, screen.width, insets.top, screen.width - insets.right);
    drawDiagnostics(context, platform, screen, hideCount, insets.top);

    platform.requestAnimationFrame(renderFrame);
  };

  platform.requestAnimationFrame(renderFrame);
}

function createGlowAsset(platform: IPlatformAdapter): CanvasSurface {
  const canvas = platform.createOffscreenCanvas(GLOW_ASSET_SIZE, GLOW_ASSET_SIZE);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("无法创建离屏 Canvas 2D 上下文");
  }

  const center = GLOW_ASSET_SIZE / 2;
  context.save();
  context.fillStyle = ACCENT_COLOR;
  context.shadowColor = ACCENT_COLOR;
  context.shadowBlur = 24;
  context.beginPath();
  context.moveTo(center, center - 24);
  context.lineTo(center + 22, center);
  context.lineTo(center, center + 24);
  context.lineTo(center - 22, center);
  context.closePath();
  context.fill();
  context.restore();
  return canvas;
}

function drawBackdrop(context: CanvasRenderingContext2D, width: number, height: number): void {
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#171127");
  gradient.addColorStop(0.52, BACKGROUND_COLOR);
  gradient.addColorStop(1, "#0b1420");
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
}

function drawGeometry(
  context: CanvasRenderingContext2D,
  glowAsset: CanvasSurface,
  width: number,
  height: number,
): void {
  const centerX = width / 2;
  const centerY = height * 0.54;
  const glowWidth = Math.min(220, width * 0.62);

  context.save();
  context.globalAlpha = 0.76;
  context.drawImage(glowAsset as CanvasImageSource, centerX - glowWidth / 2, centerY - glowWidth / 2, glowWidth, glowWidth);
  context.globalAlpha = 1;
  context.strokeStyle = SOFT_ACCENT_COLOR;
  context.lineWidth = 1.5;
  context.beginPath();
  context.arc(centerX, centerY, glowWidth * 0.38, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

function drawMenuButtonPlaceholder(
  context: CanvasRenderingContext2D,
  menuButtonRect: ReturnType<IPlatformAdapter["getScreenInfo"]>["menuButtonRect"],
): void {
  if (!menuButtonRect) {
    return;
  }

  context.save();
  context.fillStyle = "#ffffff12";
  context.strokeStyle = "#ffffff55";
  context.lineWidth = 1;
  drawRoundedRect(context, menuButtonRect.x, menuButtonRect.y, menuButtonRect.width, menuButtonRect.height, 16);
  context.fill();
  context.stroke();
  context.restore();
}

function drawTopBar(
  context: CanvasRenderingContext2D,
  screenWidth: number,
  top: number,
  rightEdge: number,
): void {
  const width = Math.max(0, rightEdge - EDGE_PADDING);
  context.save();
  context.fillStyle = "#1c1730";
  context.strokeStyle = "#56f0ff88";
  context.lineWidth = 1;
  drawRoundedRect(context, EDGE_PADDING, top, width, 22, 11);
  context.fill();
  context.stroke();
  context.fillStyle = ACCENT_COLOR;
  context.fillRect(EDGE_PADDING + 8, top + 8, Math.min(width * 0.44, screenWidth * 0.34), 5);
  context.restore();
}

function drawRoundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const cornerRadius = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + cornerRadius, y);
  context.lineTo(x + width - cornerRadius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + cornerRadius);
  context.lineTo(x + width, y + height - cornerRadius);
  context.quadraticCurveTo(x + width, y + height, x + width - cornerRadius, y + height);
  context.lineTo(x + cornerRadius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - cornerRadius);
  context.lineTo(x, y + cornerRadius);
  context.quadraticCurveTo(x, y, x + cornerRadius, y);
  context.closePath();
}

function drawDiagnostics(
  context: CanvasRenderingContext2D,
  platform: IPlatformAdapter,
  screen: ReturnType<IPlatformAdapter["getScreenInfo"]>,
  hideCount: number,
  topInset: number,
): void {
  const lines = [
    `运行端：${platform.platformName}`,
    `逻辑尺寸：${Math.round(screen.width)} × ${Math.round(screen.height)}`,
    `生效 DPR：${screen.dpr.toFixed(2)}`,
    `安全区 top：${Math.round(screen.safeAreaTop)} px`,
    `顶部状态条 y：${Math.round(topInset)} px`,
    `onHide 次数：${hideCount}`,
  ];

  context.save();
  context.fillStyle = "#f4efff";
  context.font = "13px sans-serif";
  context.textBaseline = "top";
  lines.forEach((line, index) => {
    context.fillText(line, EDGE_PADDING, topInset + 38 + index * 22);
  });
  context.restore();
}
