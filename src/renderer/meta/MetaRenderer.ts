import { talents as talentConfig } from "../../config";
import type { SaveData } from "../../core/meta";
import type { UiViewport } from "../ui/UiLayout";
import { calculateMetaLayout, type MetaLayout, type MetaView } from "./MetaLayout";

const GOLD = "#f2c56d";
const TEXT = "#e8e9f2";
const MUTED = "#a9a8bc";
export const HEALTH_GAME_NOTICE = "抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。";
const HEALTH_NOTICE_LINES = [
  "抵制不良游戏，拒绝盗版游戏。",
  "注意自我保护，谨防受骗上当。",
  "适度游戏益脑，沉迷游戏伤身。",
  "合理安排时间，享受健康生活。",
] as const;

export class MetaRenderer {
  private viewport: UiViewport;

  constructor(
    private readonly context: CanvasRenderingContext2D,
    viewport: UiViewport,
  ) {
    this.viewport = viewport;
  }

  resize(viewport: UiViewport): void {
    this.viewport = viewport;
  }

  getLayout(view: MetaView, save: SaveData): MetaLayout {
    return calculateMetaLayout(view, this.viewport, save);
  }

  render(view: MetaView, save: SaveData): MetaLayout {
    const layout = this.getLayout(view, save);
    const context = this.context;
    context.save();
    context.setTransform(layout.pixelScale, 0, 0, layout.pixelScale, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = "#080711";
    context.fillRect(0, 0, layout.width, layout.height);
    const background = context.createRadialGradient(
      layout.width / 2,
      layout.height * 0.42,
      12,
      layout.width / 2,
      layout.height * 0.42,
      layout.height * 0.82,
    );
    background.addColorStop(0, "#20152a");
    background.addColorStop(1, "#080711");
    context.fillStyle = background;
    context.fillRect(0, 0, layout.width, layout.height);
    context.textBaseline = "middle";
    context.textAlign = "center";
    context.font = "700 27px system-ui, sans-serif";
    context.fillStyle = TEXT;
    context.fillText("黑色肉鸽", layout.titleX, layout.titleY);

    if (view === "menu") this.drawMenu(layout, save);
    else this.drawTalents(layout, save);
    context.restore();
    return layout;
  }

  private drawMenu(layout: MetaLayout, save: SaveData): void {
    const context = this.context;
    const summary = layout.summary;
    if (summary) {
      drawPanel(context, summary.x, summary.y, summary.width, summary.height);
      context.textAlign = "left";
      context.font = "12px system-ui, sans-serif";
      context.fillStyle = GOLD;
      context.fillText(`金币  ${save.gold}`, summary.x + 16, summary.y + 22);
      context.fillStyle = TEXT;
      context.fillText(`最佳生存  ${formatTime(save.bestSurvivalSec)}`, summary.x + 16, summary.y + 48);
      context.textAlign = "right";
      context.fillStyle = MUTED;
      context.fillText(`累计通关  ${save.totalClears}`, summary.x + summary.width - 16, summary.y + 48);
    }
    for (const button of layout.buttons) {
      if (button.action.type !== "open_age_rating") this.drawButton(button.rect, button.label, false);
    }
    if (layout.ageBadge) this.drawAgeBadge(layout.ageBadge);
    if (layout.healthNotice) this.drawHealthNotice(layout.healthNotice);
  }

  private drawAgeBadge(rect: NonNullable<MetaLayout["ageBadge"]>): void {
    const context = this.context;
    context.beginPath();
    context.arc(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width / 2 - 1, 0, Math.PI * 2);
    context.fillStyle = "rgba(23, 29, 45, 0.98)";
    context.fill();
    context.strokeStyle = GOLD;
    context.lineWidth = 2;
    context.stroke();
    context.fillStyle = GOLD;
    context.font = "700 12px system-ui, sans-serif";
    context.textAlign = "center";
    context.fillText("12+", rect.x + rect.width / 2, rect.y + rect.height / 2);
  }

  private drawHealthNotice(rect: NonNullable<MetaLayout["healthNotice"]>): void {
    const context = this.context;
    context.fillStyle = "rgba(198, 195, 210, 0.82)";
    context.font = "10px system-ui, sans-serif";
    context.textAlign = "center";
    HEALTH_NOTICE_LINES.forEach((line, index) => {
      const column = index % 2;
      const row = Math.floor(index / 2);
      const centerX = rect.x + rect.width * (column === 0 ? 0.25 : 0.75);
      context.fillText(line, centerX, rect.y + 8 + row * 15);
    });
  }

  private drawTalents(layout: MetaLayout, save: SaveData): void {
    const context = this.context;
    context.font = "12px system-ui, sans-serif";
    for (const row of layout.talentRows) {
      const definition = talentConfig.talents.find(({ id }) => id === row.talentId);
      if (!definition) continue;
      drawPanel(context, row.rect.x, row.rect.y, row.rect.width, row.rect.height);
      context.textAlign = "left";
      context.fillStyle = TEXT;
      context.font = "600 12px system-ui, sans-serif";
      context.fillText(definition.name, row.rect.x + 10, row.rect.y + 17);
      context.fillStyle = MUTED;
      context.font = "10px system-ui, sans-serif";
      context.fillText(`Lv.${row.level}/${talentConfig.levelCap} · ${describeBonus(row.totalBonus, row.valueUnit)}`, row.rect.x + 10, row.rect.y + 43);
    }
    for (const button of layout.buttons) this.drawButton(button.rect, button.label, Boolean(button.disabled));
    context.textAlign = "left";
    context.font = "600 12px system-ui, sans-serif";
    context.fillStyle = GOLD;
    context.fillText(`可用金币  ${save.gold}`, 22, layout.titleY + 33);
  }

  private drawButton(rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, label: string, disabled: boolean): void {
    const context = this.context;
    roundedRect(context, rect.x, rect.y, rect.width, rect.height, 10);
    context.fillStyle = disabled ? "rgba(35, 35, 45, 0.88)" : "rgba(31, 28, 48, 0.96)";
    context.fill();
    context.strokeStyle = disabled ? "#545260" : "#b487db";
    context.lineWidth = 1.2;
    context.stroke();
    context.font = "600 13px system-ui, sans-serif";
    context.textAlign = "center";
    context.fillStyle = disabled ? "#777582" : TEXT;
    context.fillText(label, rect.x + rect.width / 2, rect.y + rect.height / 2);
  }
}

function drawPanel(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): void {
  roundedRect(context, x, y, width, height, 10);
  context.fillStyle = "rgba(16, 15, 27, 0.94)";
  context.fill();
  context.strokeStyle = "rgba(118, 91, 147, 0.7)";
  context.lineWidth = 1;
  context.stroke();
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.arcTo(x + width, y, x + width, y + radius, radius);
  context.lineTo(x + width, y + height - radius);
  context.arcTo(x + width, y + height, x + width - radius, y + height, radius);
  context.lineTo(x + radius, y + height);
  context.arcTo(x, y + height, x, y + height - radius, radius);
  context.lineTo(x, y + radius);
  context.arcTo(x, y, x + radius, y, radius);
  context.closePath();
}

function describeBonus(value: number, unit: string): string {
  return unit === "percent" ? `累计 +${value}%` : `累计 +${value} 幸运`;
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60).toString().padStart(2, "0")}:${(safe % 60).toString().padStart(2, "0")}`;
}
