import { talents as talentConfig } from "../../config";
import type { SaveData, SaveSetting, TalentId } from "../../core/meta";
import { calculateTopBarInsets, clampDevicePixelRatio } from "../../platform/geometry";
import type { UiPoint, UiRect, UiViewport } from "../ui/UiLayout";

const WIDTH = 375;
const EDGE = 18;
const GAP = 12;
const MENU_BUTTON_HEIGHT = 52;
const TALENT_ROW_HEIGHT = 64;

export type MetaView = "menu" | "talents";

export type MetaAction =
  | { readonly type: "start_battle" }
  | { readonly type: "open_talents" }
  | { readonly type: "return_menu" }
  | { readonly type: "upgrade_talent"; readonly talentId: TalentId }
  | { readonly type: "toggle_setting"; readonly setting: SaveSetting };

export interface MetaButton {
  readonly rect: UiRect;
  readonly action: MetaAction;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface MetaTalentRow {
  readonly rect: UiRect;
  readonly talentId: TalentId;
  readonly level: number;
  readonly totalBonus: number;
  readonly valueUnit: string;
  readonly nextCost?: number;
}

export interface MetaLayout {
  readonly view: MetaView;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly pixelScale: number;
  readonly topInset: number;
  readonly titleY: number;
  readonly summary?: UiRect;
  readonly buttons: readonly MetaButton[];
  readonly talentRows: readonly MetaTalentRow[];
}

export function calculateMetaLayout(
  view: MetaView,
  viewport: UiViewport,
  save: SaveData,
): MetaLayout {
  if (!Number.isFinite(viewport.width) || viewport.width <= 0 ||
      !Number.isFinite(viewport.height) || viewport.height <= 0) {
    throw new RangeError("Viewport dimensions must be positive finite numbers");
  }
  const scale = viewport.width / WIDTH;
  const height = viewport.height / scale;
  const capsule = viewport.menuButtonRect;
  const topInset = calculateTopBarInsets(WIDTH, viewport.safeAreaTop / scale, capsule && {
    x: capsule.x / scale,
    y: capsule.y / scale,
    width: capsule.width / scale,
    height: capsule.height / scale,
  }, EDGE, GAP).top;
  const titleY = topInset + 24;

  if (view === "menu") {
    const summary = { x: EDGE, y: titleY + 52, width: WIDTH - EDGE * 2, height: 82 };
    const buttonWidth = WIDTH - EDGE * 2;
    const firstY = Math.max(height * 0.52, summary.y + summary.height + 50);
    const buttons: MetaButton[] = [
      { rect: { x: EDGE, y: firstY, width: buttonWidth, height: MENU_BUTTON_HEIGHT }, action: { type: "start_battle" }, label: "开始战斗" },
      { rect: { x: EDGE, y: firstY + MENU_BUTTON_HEIGHT + GAP, width: buttonWidth, height: MENU_BUTTON_HEIGHT }, action: { type: "open_talents" }, label: "永久天赋" },
      { rect: { x: EDGE, y: firstY + 2 * (MENU_BUTTON_HEIGHT + GAP) + 8, width: (buttonWidth - GAP) / 2, height: 44 }, action: { type: "toggle_setting", setting: "sfx" }, label: `音效 ${save.settings.sfx ? "开" : "关"}` },
      { rect: { x: EDGE + (buttonWidth + GAP) / 2, y: firstY + 2 * (MENU_BUTTON_HEIGHT + GAP) + 8, width: (buttonWidth - GAP) / 2, height: 44 }, action: { type: "toggle_setting", setting: "vibrate" }, label: `震动 ${save.settings.vibrate ? "开" : "关"}` },
    ];
    return {
      view,
      width: WIDTH,
      height,
      scale,
      pixelScale: scale * clampDevicePixelRatio(viewport.dpr),
      topInset,
      titleY,
      summary,
      buttons,
      talentRows: [],
    };
  }

  const rowStart = titleY + 54;
  const talentRows = talentConfig.talents.map((talent, index) => {
    const talentId = talent.id as TalentId;
    const level = save.talents[talentId];
    return {
      rect: {
        x: EDGE,
        y: rowStart + index * (TALENT_ROW_HEIGHT + 8),
        width: WIDTH - EDGE * 2,
        height: TALENT_ROW_HEIGHT,
      },
      talentId,
      level,
      totalBonus: talent.bonusPerLevel * level,
      valueUnit: talent.valueUnit,
      ...(level < talentConfig.levelCap && { nextCost: talentConfig.upgradeCostGoldPerLevel[level] }),
    };
  });
  const buttons: MetaButton[] = talentRows.map((row) => ({
    rect: { x: row.rect.x + row.rect.width - 94, y: row.rect.y + 12, width: 82, height: 40 },
    action: { type: "upgrade_talent", talentId: row.talentId },
    label: row.nextCost === undefined ? "已满级" : `${row.nextCost} 金币`,
    disabled: row.nextCost === undefined || save.gold < row.nextCost,
  }));
  buttons.push({
    rect: { x: EDGE, y: height - 66, width: WIDTH - EDGE * 2, height: 48 },
    action: { type: "return_menu" },
    label: "返回主菜单",
  });
  return {
    view,
    width: WIDTH,
    height,
    scale,
    pixelScale: scale * clampDevicePixelRatio(viewport.dpr),
    topInset,
    titleY,
    buttons,
    talentRows,
  };
}

export function pointInMetaRect(point: UiPoint, rect: UiRect): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width &&
    point.y >= rect.y && point.y < rect.y + rect.height;
}
