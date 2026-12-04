import { talents as talentConfig } from "../../config";
import type { SaveData } from "../../core/meta";
import {
  RUIN,
  bodyFont,
  chamferPath,
  drawButton,
  drawDiamond,
  drawPanel,
  drawRuneDivider,
  drawRuneRing,
  drawSpacedText,
  drawToggleRow,
  drawWrappedText,
  titleFont,
  withAlpha,
} from "../theme";
import type { UiViewport } from "../ui/UiLayout";
import {
  calculateMetaLayout,
  type MetaButton,
  type MetaLayout,
  type MetaSettingsState,
  type MetaView,
} from "./MetaLayout";

export const HEALTH_GAME_NOTICE = "抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。";
const HEALTH_NOTICE_LINES = [
  "抵制不良游戏，拒绝盗版游戏。",
  "注意自我保护，谨防受骗上当。",
  "适度游戏益脑，沉迷游戏伤身。",
  "合理安排时间，享受健康生活。",
] as const;
const MENU_RING_ROTATION_RAD_PER_SEC = 0.06;
const TALENT_GLYPHS: Readonly<Record<string, string>> = {
  t_hp: "血",
  t_atk: "锋",
  t_spd: "疾",
  t_pickup: "引",
  t_luck: "运",
  t_lifesteal: "噬",
};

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

  getLayout(view: MetaView, save: SaveData, settingsState: MetaSettingsState = {}): MetaLayout {
    return calculateMetaLayout(view, this.viewport, save, settingsState);
  }

  render(
    view: MetaView,
    save: SaveData,
    settingsState: MetaSettingsState = {},
    timeSeconds = 0,
  ): MetaLayout {
    const layout = this.getLayout(view, save, settingsState);
    const context = this.context;
    context.save();
    context.setTransform(layout.pixelScale, 0, 0, layout.pixelScale, 0, 0);
    context.globalAlpha = 1;
    this.drawBackdrop(layout, timeSeconds);
    context.textBaseline = "middle";
    if (view === "menu") this.drawMenu(layout, save);
    else if (view === "talents") this.drawTalents(layout, save);
    else this.drawSettings(layout, settingsState);
    context.restore();
    return layout;
  }

  private drawBackdrop(layout: MetaLayout, timeSeconds: number): void {
    const context = this.context;
    context.fillStyle = RUIN.abyss;
    context.fillRect(0, 0, layout.width, layout.height);
    const glowX = layout.view === "menu" ? layout.titleX : layout.width / 2;
    const glowY = layout.view === "menu" ? layout.titleY + 20 : layout.height * 0.45;
    const glow = context.createRadialGradient(glowX, glowY, 8, glowX, glowY, layout.height * 0.9);
    glow.addColorStop(0, "rgba(242, 169, 59, 0.16)");
    glow.addColorStop(0.45, "rgba(120, 52, 24, 0.07)");
    glow.addColorStop(1, "rgba(14, 11, 10, 0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, layout.width, layout.height);
    // Faint stone-course lines give the backdrop the feel of a temple wall.
    context.strokeStyle = "rgba(58, 48, 42, 0.35)";
    context.lineWidth = 1;
    context.beginPath();
    for (let y = 46; y < layout.height; y += 46) {
      context.moveTo(0, y);
      context.lineTo(layout.width, y);
      const offset = (y / 46) % 2 === 0 ? 0 : 54;
      for (let x = offset; x < layout.width; x += 108) {
        context.moveTo(x, y - 46);
        context.lineTo(x, y);
      }
    }
    context.stroke();
    if (layout.view === "menu") {
      const radius = Math.min(layout.height * 0.33, 128);
      drawRuneRing(context, layout.titleX, layout.titleY + 18, radius, {
        color: RUIN.gold,
        alpha: 0.32,
        ticks: 36,
        glyphs: 9,
        rotation: timeSeconds * MENU_RING_ROTATION_RAD_PER_SEC,
        innerRatio: 0.86,
      });
      drawRuneRing(context, layout.titleX, layout.titleY + 18, radius * 0.7, {
        color: RUIN.bloodBright,
        alpha: 0.22,
        ticks: 12,
        glyphs: 4,
        rotation: -timeSeconds * MENU_RING_ROTATION_RAD_PER_SEC * 1.6,
        innerRatio: 0.9,
      });
    }
    const vignette = context.createRadialGradient(
      layout.width / 2, layout.height / 2, layout.height * 0.35,
      layout.width / 2, layout.height / 2, layout.width * 0.7,
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, "rgba(0, 0, 0, 0.6)");
    context.fillStyle = vignette;
    context.fillRect(0, 0, layout.width, layout.height);
  }

  private drawMenu(layout: MetaLayout, save: SaveData): void {
    const context = this.context;
    context.fillStyle = RUIN.bone;
    context.font = titleFont(34);
    drawSpacedText(context, "黑色肉鸽", layout.titleX, layout.titleY, 34, 8);
    const summary = layout.summary;
    if (summary) {
      drawRuneDivider(context, layout.titleX, layout.titleY + 30, Math.min(summary.width * 0.8, 240));
      const statsY = summary.y + 44;
      const columnWidth = summary.width / 3;
      const stats = [
        { label: "金币", value: String(save.gold), color: RUIN.goldBright },
        { label: "最佳生存", value: formatTime(save.bestSurvivalSec), color: RUIN.bone },
        { label: "累计通关", value: String(save.totalClears), color: RUIN.bone },
      ];
      stats.forEach((stat, index) => {
        const centerX = summary.x + columnWidth * (index + 0.5);
        context.textAlign = "center";
        context.font = bodyFont(10);
        context.fillStyle = RUIN.boneMuted;
        context.fillText(stat.label, centerX, statsY, columnWidth - 6);
        context.font = titleFont(18);
        context.fillStyle = stat.color;
        context.fillText(stat.value, centerX, statsY + 20, columnWidth - 6);
      });
    }
    for (const button of layout.buttons) {
      if (button.action.type === "open_age_rating") continue;
      drawButton(context, button.rect, button.label, {
        style: button.style === "primary" ? "primary" : "secondary",
        fontSize: button.rect.height >= 44 ? 16 : 13,
      });
    }
    if (layout.ageBadge) this.drawAgeBadge(layout.ageBadge);
    if (layout.healthNotice) this.drawHealthNotice(layout.healthNotice);
  }

  private drawAgeBadge(rect: NonNullable<MetaLayout["ageBadge"]>): void {
    const context = this.context;
    context.save();
    chamferPath(context, rect.x + 2, rect.y + 2, rect.width - 4, rect.height - 4, 8);
    context.fillStyle = "#21180F";
    context.fill();
    context.strokeStyle = RUIN.gold;
    context.lineWidth = 1.6;
    context.stroke();
    context.fillStyle = RUIN.goldBright;
    context.font = bodyFont(13, 800);
    context.textAlign = "center";
    context.fillText("12+", rect.x + rect.width / 2, rect.y + rect.height / 2 + 0.5);
    context.restore();
  }

  private drawHealthNotice(rect: NonNullable<MetaLayout["healthNotice"]>): void {
    const context = this.context;
    context.fillStyle = withAlpha(RUIN.boneMuted, 0.9);
    context.font = bodyFont(10);
    context.textAlign = "center";
    HEALTH_NOTICE_LINES.forEach((line, index) => {
      const column = index % 2;
      const row = Math.floor(index / 2);
      const centerX = rect.x + rect.width * (column === 0 ? 0.25 : 0.75);
      context.fillText(line, centerX, rect.y + 8 + row * 15);
    });
  }

  private drawPageTitle(layout: MetaLayout, title: string): void {
    const context = this.context;
    context.fillStyle = RUIN.bone;
    context.font = titleFont(20);
    context.textAlign = "center";
    context.fillText(title, layout.titleX, layout.titleY);
    drawRuneDivider(context, layout.titleX, layout.titleY + 18, 150);
  }

  private drawTalents(layout: MetaLayout, save: SaveData): void {
    const context = this.context;
    this.drawPageTitle(layout, "永久天赋");
    for (const row of layout.talentRows) {
      const definition = talentConfig.talents.find(({ id }) => id === row.talentId);
      if (!definition) continue;
      drawPanel(context, row.rect);
      const glyphX = row.rect.x + 22;
      const glyphY = row.rect.y + 24;
      context.save();
      context.strokeStyle = withAlpha(RUIN.gold, 0.7);
      context.lineWidth = 1;
      context.beginPath();
      context.arc(glyphX, glyphY, 12, 0, Math.PI * 2);
      context.stroke();
      context.fillStyle = RUIN.goldBright;
      context.font = titleFont(13);
      context.textAlign = "center";
      context.fillText(TALENT_GLYPHS[row.talentId] ?? "符", glyphX, glyphY + 0.5);
      context.restore();
      context.textAlign = "left";
      context.fillStyle = RUIN.bone;
      context.font = titleFont(13);
      context.fillText(definition.name, row.rect.x + 42, row.rect.y + 19, row.rect.width - 52);
      context.fillStyle = RUIN.boneMuted;
      context.font = bodyFont(10);
      context.fillText(describeBonus(row.totalBonus, row.valueUnit), row.rect.x + 42, row.rect.y + 34, row.rect.width - 52);
      const maxLevel = definition.maxLevel ?? talentConfig.levelCap;
      for (let level = 0; level < maxLevel; level += 1) {
        drawDiamond(
          context,
          row.rect.x + 18 + level * 12,
          row.rect.y + 54,
          3.5,
          level < row.level ? RUIN.ember : withAlpha(RUIN.ironEdge, 0.8),
        );
      }
    }
    for (const button of layout.buttons) this.drawMetaButton(button);
    context.textAlign = "right";
    context.font = bodyFont(12, 600);
    context.fillStyle = RUIN.goldBright;
    const back = layout.buttons.find(({ action }) => action.type === "return_menu");
    context.fillText(
      `可用金币  ${save.gold}`,
      layout.width - (back ? back.rect.x : 18),
      layout.titleY,
    );
  }

  private drawSettings(layout: MetaLayout, state: MetaSettingsState): void {
    const context = this.context;
    this.drawPageTitle(layout, "设置");
    for (const panel of layout.panels) drawPanel(context, panel.rect, { title: panel.title });
    const confirm = layout.confirm;
    if (!confirm) {
      for (const button of layout.buttons) this.drawMetaButton(button);
    } else {
      // Background rows are drawn inactive under the confirmation layer.
      this.drawSettingsPreview(layout);
    }
    const status = layout.statusRect;
    if (status && status.width > 0) {
      context.textAlign = "left";
      context.font = bodyFont(10);
      context.fillStyle = RUIN.boneMuted;
      const message = state.statusMessage ?? "存档码只包含金币、天赋和记录，不包含设置。";
      const lines = drawWrappedText(context, message, status.x, status.y + 7, status.width, 10, 2);
      if (state.exportedCode) {
        context.fillStyle = RUIN.bone;
        context.font = bodyFont(8);
        drawWrappedText(context, state.exportedCode, status.x, status.y + 7 + lines * 13, status.width, 5, 3, 2);
      }
    }
    if (confirm) {
      context.fillStyle = "rgba(6, 4, 3, 0.72)";
      context.fillRect(0, 0, layout.width, layout.height);
      drawPanel(context, confirm.rect, { edge: RUIN.ember });
      context.textAlign = "center";
      context.font = titleFont(16);
      context.fillStyle = RUIN.emberHot;
      context.fillText(confirm.title, confirm.rect.x + confirm.rect.width / 2, confirm.rect.y + 26, confirm.rect.width - 24);
      context.font = bodyFont(12);
      context.fillStyle = RUIN.bone;
      confirm.lines.forEach((line, index) => {
        context.fillText(line, confirm.rect.x + confirm.rect.width / 2, confirm.rect.y + 60 + index * 22, confirm.rect.width - 24);
      });
      for (const button of layout.buttons) this.drawMetaButton(button);
    }
  }

  private drawSettingsPreview(layout: MetaLayout): void {
    const context = this.context;
    context.save();
    context.globalAlpha = 0.45;
    for (const panel of layout.panels) {
      context.fillStyle = withAlpha(RUIN.stone, 0.4);
      context.fillRect(panel.rect.x + 10, panel.rect.y + 30, Math.max(0, panel.rect.width - 20), Math.max(0, panel.rect.height - 40));
    }
    context.restore();
  }

  private drawMetaButton(button: MetaButton): void {
    if (button.style === "row") {
      drawToggleRow(this.context, button.rect, button.label, button.value ?? "", Boolean(button.active));
      return;
    }
    drawButton(this.context, button.rect, button.label, {
      style: button.disabled ? "disabled" : button.style === "primary" ? "primary" : "secondary",
      fontSize: button.rect.height >= 34 ? 13 : 12,
    });
  }
}

function describeBonus(value: number, unit: string): string {
  const roundedValue = Number(value.toFixed(2));
  return unit === "percent" ? `累计 +${roundedValue}%` : `累计 +${roundedValue} 幸运`;
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60).toString().padStart(2, "0")}:${(safe % 60).toString().padStart(2, "0")}`;
}
