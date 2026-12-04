import { talents as talentConfig, waves } from "../../config";
import type {
  CycleSetting,
  SaveData,
  SaveProgress,
  TalentId,
  ToggleSetting,
} from "../../core/meta";
import { calculateTopBarInsets, clampDevicePixelRatio, logicalSafeAreaInsets } from "../../platform/geometry";
import type { UiPoint, UiRect, UiViewport } from "../ui/UiLayout";

const BASE_HEIGHT = waves.simulation.viewportHeightPx;
const EDGE = 18;
const GAP = 12;
const MENU_BUTTON_HEIGHT = 46;
const MENU_SECONDARY_HEIGHT = 38;
const TALENT_CARD_HEIGHT = 104;
const TALENT_CARD_GAP = 12;
const SETTING_ROW_HEIGHT = 34;
const SETTING_ROW_GAP = 6;
const SETTING_PANEL_HEADER = 30;
const SETTING_PANEL_PADDING = 10;
const SAVE_PANEL_HEIGHT = 74;
const CONFIRM_WIDTH = 420;
const CONFIRM_HEIGHT = 196;

export type MetaView = "menu" | "talents" | "settings";

export type MetaAction =
  | { readonly type: "start_battle" }
  | { readonly type: "open_talents" }
  | { readonly type: "open_settings" }
  | { readonly type: "open_age_rating" }
  | { readonly type: "open_privacy" }
  | { readonly type: "return_menu" }
  | { readonly type: "upgrade_talent"; readonly talentId: TalentId }
  | { readonly type: "toggle_setting"; readonly setting: ToggleSetting }
  | { readonly type: "cycle_setting"; readonly setting: CycleSetting }
  | { readonly type: "export_save_code" }
  | { readonly type: "import_save_code" }
  | { readonly type: "confirm_import" }
  | { readonly type: "cancel_import" };

export type MetaButtonStyle = "primary" | "secondary" | "row";

export interface MetaButton {
  readonly rect: UiRect;
  readonly action: MetaAction;
  readonly label: string;
  readonly disabled?: boolean;
  readonly style?: MetaButtonStyle;
  /** Current value shown on the right side of a settings row. */
  readonly value?: string;
  /** Whether a settings row is in its "on" or highlighted state. */
  readonly active?: boolean;
}

export interface MetaTalentRow {
  readonly rect: UiRect;
  readonly talentId: TalentId;
  readonly level: number;
  readonly totalBonus: number;
  readonly valueUnit: string;
  readonly nextCost?: number;
}

export interface MetaPanel {
  readonly rect: UiRect;
  readonly title: string;
}

/** Transient settings-page state owned by the game controller. */
export interface MetaSettingsState {
  readonly statusMessage?: string;
  /** Code shown on screen when the clipboard is unavailable. */
  readonly exportedCode?: string;
  readonly pendingImport?: {
    readonly current: SaveProgress;
    readonly incoming: SaveProgress;
  };
}

export interface MetaConfirmLayout {
  readonly rect: UiRect;
  readonly title: string;
  readonly lines: readonly string[];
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
  readonly panels: readonly MetaPanel[];
  readonly statusRect?: UiRect;
  readonly confirm?: MetaConfirmLayout;
}

export function calculateMetaLayout(
  view: MetaView,
  viewport: UiViewport,
  save: SaveData,
  settingsState: MetaSettingsState = {},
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
  const side = logicalSafeAreaInsets(viewport.safeAreaInsets, scale);
  const leftEdge = Math.max(EDGE, side.left);
  const rightInset = Math.max(EDGE, insets.right, side.right);
  const sideRight = Math.max(EDGE, side.right);
  const bottomEdge = Math.max(EDGE, side.bottom);
  const base = {
    view,
    width,
    height,
    scale,
    pixelScale: scale * clampDevicePixelRatio(viewport.dpr),
    topInset: insets.top,
  };

  if (view === "menu") {
    const leftWidth = Math.min(width * 0.44 - (leftEdge - EDGE), 390);
    const rightX = Math.max(leftEdge + leftWidth + EDGE, width * 0.54);
    const rightEdge = width - rightInset;
    const rightWidth = Math.max(0, rightEdge - rightX);
    const summary = { x: leftEdge, y: insets.top + 76, width: leftWidth, height: 116 };
    const controlsY = insets.top + 48;
    const secondaryY = controlsY + (MENU_BUTTON_HEIGHT + GAP) * 2;
    const buttons: MetaButton[] = [
      { rect: { x: rightX, y: controlsY, width: rightWidth, height: MENU_BUTTON_HEIGHT }, action: { type: "start_battle" }, label: "开始战斗", style: "primary" },
      { rect: { x: rightX, y: controlsY + MENU_BUTTON_HEIGHT + GAP, width: rightWidth, height: MENU_BUTTON_HEIGHT }, action: { type: "open_talents" }, label: "永久天赋", style: "secondary" },
      { rect: { x: rightX, y: secondaryY, width: (rightWidth - GAP) / 2, height: MENU_SECONDARY_HEIGHT }, action: { type: "open_settings" }, label: "设置", style: "secondary" },
      { rect: { x: rightX + (rightWidth + GAP) / 2, y: secondaryY, width: (rightWidth - GAP) / 2, height: MENU_SECONDARY_HEIGHT }, action: { type: "open_privacy" }, label: "隐私指引", style: "secondary" },
    ];
    const ageBadge = {
      x: width - Math.max(insets.right, side.right) - 42,
      y: Math.max(insets.top + 2, 4),
      width: 42,
      height: 42,
    };
    buttons.push({ rect: ageBadge, action: { type: "open_age_rating" }, label: "12+" });
    const healthNotice = {
      x: leftEdge,
      y: height - Math.max(70, bottomEdge + 34 + 8),
      width: width - leftEdge - sideRight,
      height: 34,
    };
    return {
      ...base,
      titleX: leftEdge + leftWidth / 2,
      titleY: insets.top + 45,
      summary,
      ageBadge,
      healthNotice,
      buttons,
      talentRows: [],
      panels: [],
    };
  }

  const backButton: MetaButton = {
    rect: { x: leftEdge, y: insets.top, width: 124, height: 36 },
    action: { type: "return_menu" },
    label: "返回主菜单",
    style: "secondary",
  };
  const titleX = width / 2;
  const titleY = insets.top + 20;

  if (view === "talents") {
    const sidePadding = Math.max(leftEdge, sideRight);
    const cardWidth = (width - sidePadding * 2 - TALENT_CARD_GAP * 2) / 3;
    const cardStartY = insets.top + 72;
    const talentRows = talentConfig.talents.map((talent, index) => {
      const talentId = talent.id as TalentId;
      const level = save.talents[talentId];
      const row = Math.floor(index / 3);
      const column = index % 3;
      const rowColumnCount = 3;
      const rowWidth = rowColumnCount * cardWidth + (rowColumnCount - 1) * TALENT_CARD_GAP;
      const rowStartX = (width - rowWidth) / 2;
      const maxLevel = talent.maxLevel ?? talentConfig.levelCap;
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
        ...(level < maxLevel && { nextCost: talentConfig.upgradeCostGoldPerLevel[level] }),
      };
    });
    const buttons: MetaButton[] = talentRows.map((row) => ({
      rect: { x: row.rect.x + 10, y: row.rect.y + 68, width: row.rect.width - 20, height: 28 },
      action: { type: "upgrade_talent", talentId: row.talentId },
      label: row.nextCost === undefined ? "已满级" : `${row.nextCost} 金币`,
      disabled: row.nextCost === undefined || save.gold < row.nextCost,
      style: "primary",
    }));
    buttons.push(backButton);
    return { ...base, titleX, titleY, buttons, talentRows, panels: [] };
  }

  // Settings page: two option panels side by side, a save-code panel below, optional confirm layer.
  const contentLeft = leftEdge;
  const contentRight = width - sideRight;
  const contentWidth = Math.max(0, contentRight - contentLeft);
  const panelWidth = Math.max(0, (contentWidth - GAP) / 2);
  const panelsY = insets.top + 48;
  const rowsHeight = 3 * SETTING_ROW_HEIGHT + 2 * SETTING_ROW_GAP;
  const panelHeight = SETTING_PANEL_HEADER + rowsHeight + SETTING_PANEL_PADDING;
  const leftPanel = { x: contentLeft, y: panelsY, width: panelWidth, height: panelHeight };
  const rightPanel = { x: contentLeft + panelWidth + GAP, y: panelsY, width: panelWidth, height: panelHeight };
  const savePanelY = panelsY + panelHeight + GAP;
  const savePanelHeight = Math.max(0, Math.min(SAVE_PANEL_HEIGHT, height - bottomEdge - savePanelY));
  const savePanel = { x: contentLeft, y: savePanelY, width: contentWidth, height: savePanelHeight };
  const settings = save.settings;
  const rowRect = (panel: UiRect, index: number): UiRect => ({
    x: panel.x + SETTING_PANEL_PADDING,
    y: panel.y + SETTING_PANEL_HEADER + index * (SETTING_ROW_HEIGHT + SETTING_ROW_GAP),
    width: Math.max(0, panel.width - SETTING_PANEL_PADDING * 2),
    height: SETTING_ROW_HEIGHT,
  });
  const onOff = (value: boolean): string => value ? "开" : "关";
  const rows: MetaButton[] = [
    { rect: rowRect(leftPanel, 0), action: { type: "toggle_setting", setting: "sfx" }, label: "音效", value: onOff(settings.sfx), active: settings.sfx, style: "row" },
    { rect: rowRect(leftPanel, 1), action: { type: "toggle_setting", setting: "vibrate" }, label: "震动", value: onOff(settings.vibrate), active: settings.vibrate, style: "row" },
    { rect: rowRect(leftPanel, 2), action: { type: "cycle_setting", setting: "joystickMode" }, label: "摇杆", value: settings.joystickMode === "fixed" ? "固定" : "浮动", active: true, style: "row" },
    { rect: rowRect(rightPanel, 0), action: { type: "cycle_setting", setting: "quality" }, label: "画质", value: settings.quality === "low" ? "低" : "高", active: settings.quality === "high", style: "row" },
    { rect: rowRect(rightPanel, 1), action: { type: "toggle_setting", setting: "screenShake" }, label: "震屏", value: onOff(settings.screenShake), active: settings.screenShake, style: "row" },
    { rect: rowRect(rightPanel, 2), action: { type: "toggle_setting", setting: "damageNumbers" }, label: "伤害数字", value: onOff(settings.damageNumbers), active: settings.damageNumbers, style: "row" },
  ];
  const saveButtonWidth = Math.min(132, Math.max(0, (savePanel.width - SETTING_PANEL_PADDING * 3) / 3));
  const saveButtonY = savePanel.y + SETTING_PANEL_HEADER;
  const saveButtonHeight = Math.max(0, Math.min(34, savePanel.height - SETTING_PANEL_HEADER - 8));
  const saveButtons: MetaButton[] = [
    { rect: { x: savePanel.x + SETTING_PANEL_PADDING, y: saveButtonY, width: saveButtonWidth, height: saveButtonHeight }, action: { type: "export_save_code" }, label: "导出存档码", style: "secondary" },
    { rect: { x: savePanel.x + SETTING_PANEL_PADDING * 2 + saveButtonWidth, y: saveButtonY, width: saveButtonWidth, height: saveButtonHeight }, action: { type: "import_save_code" }, label: "导入存档码", style: "secondary" },
  ];
  const statusX = savePanel.x + SETTING_PANEL_PADDING * 3 + saveButtonWidth * 2;
  const statusRect = {
    x: statusX,
    y: saveButtonY,
    width: Math.max(0, savePanel.x + savePanel.width - SETTING_PANEL_PADDING - statusX),
    height: saveButtonHeight,
  };
  const panels: MetaPanel[] = [
    { rect: leftPanel, title: "声音与操作" },
    { rect: rightPanel, title: "画面" },
    { rect: savePanel, title: "存档码" },
  ];

  const pending = settingsState.pendingImport;
  if (pending) {
    const confirmWidth = Math.min(CONFIRM_WIDTH, contentWidth);
    const confirmHeight = Math.min(CONFIRM_HEIGHT, height - insets.top - bottomEdge);
    const rect = {
      x: (width - confirmWidth) / 2,
      y: Math.max(insets.top, Math.min((height - confirmHeight) / 2, height - bottomEdge - confirmHeight)),
      width: confirmWidth,
      height: confirmHeight,
    };
    const buttonWidth = (rect.width - SETTING_PANEL_PADDING * 3) / 2;
    const buttonY = rect.y + rect.height - SETTING_PANEL_PADDING - 40;
    const totalLevels = (progress: SaveProgress): number =>
      Object.values(progress.talents).reduce((sum, level) => sum + level, 0);
    return {
      ...base,
      titleX,
      titleY,
      buttons: [
        { rect: { x: rect.x + SETTING_PANEL_PADDING, y: buttonY, width: buttonWidth, height: 40 }, action: { type: "cancel_import" }, label: "取消", style: "secondary" },
        { rect: { x: rect.x + SETTING_PANEL_PADDING * 2 + buttonWidth, y: buttonY, width: buttonWidth, height: 40 }, action: { type: "confirm_import" }, label: "确认导入", style: "primary" },
      ],
      talentRows: [],
      panels,
      statusRect,
      confirm: {
        rect,
        title: "导入后将替换当前进度",
        lines: [
          `金币  ${pending.current.gold} → ${pending.incoming.gold}`,
          `天赋总等级  ${totalLevels(pending.current)} → ${totalLevels(pending.incoming)}`,
          `通关次数  ${pending.current.totalClears} → ${pending.incoming.totalClears}`,
        ],
      },
    };
  }

  return {
    ...base,
    titleX,
    titleY,
    buttons: [...rows, ...saveButtons, backButton],
    talentRows: [],
    panels,
    statusRect,
  };
}

export function pointInMetaRect(point: UiPoint, rect: UiRect): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width &&
    point.y >= rect.y && point.y < rect.y + rect.height;
}
