import { talents as talentConfig, waves } from "../../config";
import type { SaveData, SaveSetting, TalentId } from "../../core/meta";
import { calculateTopBarInsets, clampDevicePixelRatio } from "../../platform/geometry";
import type { UiPoint, UiRect, UiViewport } from "../ui/UiLayout";

const BASE_HEIGHT = waves.simulation.viewportHeightPx;
const EDGE = 18;
const GAP = 12;
const MENU_BUTTON_HEIGHT = 46;
const TALENT_CARD_HEIGHT = 104;
const TALENT_CARD_GAP = 12;

export type MetaView = "menu" | "talents";

export type MetaAction =
  | { readonly type: "start_battle" }
  | { readonly type: "open_talents" }
  | { readonly type: "open_age_rating" }
  | { readonly type: "open_privacy" }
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
  readonly titleX: number;
  readonly titleY: number;
  readonly summary?: UiRect;
  readonly ageBadge?: UiRect;
  readonly healthNotice?: UiRect;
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

  const scale = viewport.height / BASE_HEIGHT;
  const width = viewport.width / scale;
  const height = BASE_HEIGHT;
  const capsule = viewport.menuButtonRect;
  const insets = calculateTopBarInsets(width, viewport.safeAreaTop / scale, capsule && {
    x: capsule.x / scale,
    y: capsule.y / scale,
    width: capsule.width / scale,
    height: capsule.height / scale,
  }, EDGE, GAP);
  const titleX = width / 2;
  const titleY = insets.top + (view === "menu" ? 45 : 20);

  if (view === "menu") {
    const leftWidth = Math.min(width * 0.44, 390);
    const rightX = Math.max(leftWidth + EDGE * 2, width * 0.54);
    const rightEdge = width - Math.max(EDGE, insets.right);
    const rightWidth = Math.max(0, rightEdge - rightX);
    const summary = { x: EDGE, y: insets.top + 76, width: leftWidth, height: 116 };
    const controlsY = insets.top + 48;
    const settingY = controlsY + (MENU_BUTTON_HEIGHT + GAP) * 2;
    const buttons: MetaButton[] = [
      { rect: { x: rightX, y: controlsY, width: rightWidth, height: MENU_BUTTON_HEIGHT }, action: { type: "start_battle" }, label: "开始战斗" },
      { rect: { x: rightX, y: controlsY + MENU_BUTTON_HEIGHT + GAP, width: rightWidth, height: MENU_BUTTON_HEIGHT }, action: { type: "open_talents" }, label: "永久天赋" },
      { rect: { x: rightX, y: settingY, width: (rightWidth - GAP) / 2, height: 42 }, action: { type: "toggle_setting", setting: "sfx" }, label: `音效 ${save.settings.sfx ? "开" : "关"}` },
      { rect: { x: rightX + (rightWidth + GAP) / 2, y: settingY, width: (rightWidth - GAP) / 2, height: 42 }, action: { type: "toggle_setting", setting: "vibrate" }, label: `震动 ${save.settings.vibrate ? "开" : "关"}` },
      { rect: { x: rightX, y: settingY + 50, width: rightWidth, height: 38 }, action: { type: "open_privacy" }, label: "隐私指引" },
    ];
    const ageBadge = {
      x: width - insets.right - 42,
      y: Math.max(insets.top + 2, 4),
      width: 42,
      height: 42,
    };
    buttons.push({ rect: ageBadge, action: { type: "open_age_rating" }, label: "12+" });
    const healthNotice = { x: EDGE, y: height - 70, width: width - EDGE * 2, height: 34 };
    return {
      view,
      width,
      height,
      scale,
      pixelScale: scale * clampDevicePixelRatio(viewport.dpr),
      topInset: insets.top,
      titleX: EDGE + leftWidth / 2,
      titleY,
      summary,
      ageBadge,
      healthNotice,
      buttons,
      talentRows: [],
    };
  }

  const cardWidth = (width - EDGE * 2 - TALENT_CARD_GAP * 2) / 3;
  const cardStartY = insets.top + 72;
  const talentRows = talentConfig.talents.map((talent, index) => {
    const talentId = talent.id as TalentId;
    const level = save.talents[talentId];
    const row = Math.floor(index / 3);
    const column = index < 3 ? index : index - 3;
    const rowColumnCount = row === 0 ? 3 : 2;
    const rowWidth = rowColumnCount * cardWidth + (rowColumnCount - 1) * TALENT_CARD_GAP;
    const rowStartX = (width - rowWidth) / 2;
    return {
      rect: {
        x: rowStartX + column * (cardWidth + TALENT_CARD_GAP),
        y: cardStartY + row * (TALENT_CARD_HEIGHT + 12),
        width: cardWidth,
        height: TALENT_CARD_HEIGHT,
      },
      talentId,
      level,
      totalBonus: talent.bonusPerLevel * level,
      valueUnit: talent.valueUnit,
      ...(level < talentConfig.levelCap && { nextCost: talentConfig.upgradeCostGoldPerLevel[level] }),
    };
  });
  const buttons: MetaButton[] = talentRows.map((row) => ({
    rect: { x: row.rect.x + 10, y: row.rect.y + 68, width: row.rect.width - 20, height: 28 },
    action: { type: "upgrade_talent", talentId: row.talentId },
    label: row.nextCost === undefined ? "已满级" : `${row.nextCost} 金币`,
    disabled: row.nextCost === undefined || save.gold < row.nextCost,
  }));
  buttons.push({
    rect: { x: EDGE, y: insets.top, width: 124, height: 36 },
    action: { type: "return_menu" },
    label: "返回主菜单",
  });
  return {
    view,
    width,
    height,
    scale,
    pixelScale: scale * clampDevicePixelRatio(viewport.dpr),
    topInset: insets.top,
    titleX,
    titleY,
    buttons,
    talentRows,
  };
}

export function pointInMetaRect(point: UiPoint, rect: UiRect): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width &&
    point.y >= rect.y && point.y < rect.y + rect.height;
}
