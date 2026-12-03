import { skills, waves } from "../../config";
import type { BattleModal, BattleSnapshot } from "../../core/battle";
import type { SkillStatus } from "../../core/skills";
import type { SafeAreaInsets, SafeAreaRect } from "../../platform/IPlatformAdapter";
import {
  calculateTopBarInsets,
  clampDevicePixelRatio,
  logicalSafeAreaInsets,
} from "../../platform/geometry";

const BASE_HEIGHT = waves.simulation.viewportHeightPx;
const EDGE = 12;
const HUD_X = 10;
const GAP = 8;
const SKILL_RADIUS = 32;
const SKILL_ARC_X = 64;
const SKILL_ARC_Y = 62;
const HUD_WIDTH = 204;
const HUD_HEIGHT = 44;
const HUD_WEAPON_CHIP_WIDTH = 32;
const HUD_WEAPON_CHIP_HEIGHT = 14;
const HUD_WEAPON_CHIP_GAP = 2;
const HUD_WEAPON_ROW_GAP = 3;
const HUD_WEAPON_COUNT = 6;
const TIMER_WIDTH = 156;
const TIMER_HEIGHT = 22;
const TASK_WIDTH = 220;
const TASK_HEIGHT = 24;
const TASK_TOP = 26;
const BOSS_BAR_WIDTH = 260;
const TOP_ARROW_GAP = 8;
const PAUSE_WIDTH = 34;
const PAUSE_HEIGHT = 32;
const ATTRIBUTES_BUTTON_WIDTH = 42;
const ATTRIBUTES_PANEL_MAX_WIDTH = 730;
const ATTRIBUTES_PANEL_HEIGHT = 292;
const ATTRIBUTES_CHIP_CLEARANCE = 4;
const ATTRIBUTES_CLOSE_WIDTH = 52;
const ATTRIBUTES_CLOSE_HEIGHT = 24;
const MODAL_EDGE = 16;
const MODAL_TITLE_HEIGHT = 42;
const DAMAGE_ROW_GAP = 25;
export const JOYSTICK_RADIUS = 38;

export interface UiPoint {
  readonly x: number;
  readonly y: number;
}

export interface UiRect extends UiPoint {
  readonly width: number;
  readonly height: number;
}

export interface UiViewport {
  /** Platform screen dimensions and insets before applying device pixel ratio. */
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly safeAreaTop: number;
  readonly menuButtonRect: SafeAreaRect | null;
  /** Left, right, and bottom platform insets in screen pixels. Absent means zero. */
  readonly safeAreaInsets?: SafeAreaInsets;
}

export type UiAction =
  | { readonly type: "activate_skill"; readonly skillId: string }
  | { readonly type: "select_upgrade_card"; readonly cardId: string }
  | { readonly type: "select_skill"; readonly skillId: string }
  | { readonly type: "open_attributes" | "close_attributes" }
  | { readonly type: "pause" | "resume" | "restart" | "return_menu" };

export interface UiButton {
  readonly rect: UiRect;
  readonly action: UiAction;
}

export interface UiSkillButton {
  readonly center: UiPoint;
  readonly radius: number;
  readonly skill: SkillStatus;
}

export interface UiModalLayout {
  readonly modal: BattleModal;
  readonly key: string;
  readonly rect: UiRect;
  readonly buttons: readonly UiButton[];
  readonly damageRows?: readonly UiRect[];
}

export type UiAttributesMode = "modal" | "peek";

export interface UiAttributesPanelLayout {
  readonly rect: UiRect;
  readonly close?: UiButton;
}

export interface UiLayout {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly pixelScale: number;
  readonly hud: UiRect;
  readonly timer: UiRect;
  readonly weaponChips: readonly UiRect[];
  readonly pause: UiButton;
  readonly attributesButton?: UiButton;
  readonly attributesOpen: boolean;
  readonly attributesMode?: UiAttributesMode;
  readonly attributesPanel?: UiAttributesPanelLayout;
  readonly task?: UiRect;
  /** Shown in the task-banner slot while the final Boss is alive and no task is active. */
  readonly bossBar?: UiRect;
  readonly skills: readonly UiSkillButton[];
  readonly joystickArea: UiRect;
  readonly joystickGuide: UiPoint;
  readonly topInset: number;
  readonly modal?: UiModalLayout;
}

export function calculateUiLayout(
  viewport: UiViewport,
  snapshot: BattleSnapshot,
  requestedAttributesMode: UiAttributesMode | boolean = false,
): UiLayout {
  if (!Number.isFinite(viewport.width) || viewport.width <= 0 ||
      !Number.isFinite(viewport.height) || viewport.height <= 0) {
    throw new RangeError("Viewport dimensions must be positive finite numbers");
  }

  const scale = viewport.height / BASE_HEIGHT;
  const width = viewport.width / scale;
  const height = BASE_HEIGHT;
  const requestedMode = requestedAttributesMode === true
    ? "modal"
    : requestedAttributesMode === false ? undefined : requestedAttributesMode;
  const canShowPeek = snapshot.outcome === "running" && !snapshot.pendingModal && !snapshot.result;
  const attributesMode = requestedMode === "peek" && !canShowPeek ? undefined : requestedMode;
  const attributesOpen = attributesMode !== undefined;
  const capsule = viewport.menuButtonRect;
  const logicalCapsule = capsule && {
    x: capsule.x / scale,
    y: capsule.y / scale,
    width: capsule.width / scale,
    height: capsule.height / scale,
  };
  const insets = calculateTopBarInsets(width, viewport.safeAreaTop / scale, logicalCapsule, EDGE, GAP);
  const side = logicalSafeAreaInsets(viewport.safeAreaInsets, scale);
  const leftEdge = Math.max(EDGE, side.left);
  const rightEdge = Math.max(EDGE, side.right);
  const bottomEdge = Math.max(EDGE, side.bottom);
  const hudX = Math.max(HUD_X, side.left);
  const requestedTopY = Math.max(8, viewport.safeAreaTop / scale);
  const topY = Math.min(requestedTopY, Math.max(0, height - HUD_HEIGHT));
  const pauseWidth = Math.min(PAUSE_WIDTH, width);
  const pauseHeight = Math.min(PAUSE_HEIGHT, Math.max(0, height - topY));
  const requestedPauseX = logicalCapsule
    ? logicalCapsule.x - GAP - pauseWidth
    : width - rightEdge - pauseWidth;
  const pauseX = clamp(requestedPauseX, 0, Math.max(0, width - pauseWidth));
  const pause = {
    rect: { x: pauseX, y: topY, width: pauseWidth, height: pauseHeight },
    action: { type: "pause" } as const,
  };
  const canOpenAttributes = snapshot.outcome === "running" && !snapshot.pendingModal;
  const attributesButtonWidth = Math.min(ATTRIBUTES_BUTTON_WIDTH, pause.rect.x);
  const attributesButton = canOpenAttributes && !attributesOpen
    ? {
        rect: {
          x: Math.max(0, pause.rect.x - GAP - attributesButtonWidth),
          y: topY,
          width: attributesButtonWidth,
          height: pauseHeight,
        },
        action: { type: "open_attributes" } as const,
      }
    : undefined;
  const preferredTimerX = Math.max(0, (width - TIMER_WIDTH) / 2);
  const availableLeftWidth = Math.max(0, preferredTimerX - hudX - GAP);
  const hud = {
    x: Math.min(hudX, width),
    y: topY,
    width: Math.min(HUD_WIDTH, availableLeftWidth, Math.max(0, width - hudX)),
    height: Math.min(HUD_HEIGHT, Math.max(0, height - topY)),
  };
  const centerLeft = Math.min(width, hud.x + hud.width + GAP);
  const rightControlX = attributesButton?.rect.x ?? pause.rect.x;
  const centerRight = Math.max(centerLeft, rightControlX - GAP);
  const centerWidth = Math.max(0, centerRight - centerLeft);
  const timerWidth = Math.min(TIMER_WIDTH, centerWidth);
  const timerX = clamp(preferredTimerX, centerLeft, Math.max(centerLeft, centerRight - timerWidth));
  const timer = {
    x: timerX,
    y: topY,
    width: timerWidth,
    height: Math.min(TIMER_HEIGHT, Math.max(0, height - topY)),
  };
  const weaponChipWidth = Math.min(
    HUD_WEAPON_CHIP_WIDTH,
    Math.max(0, (hud.width - HUD_WEAPON_CHIP_GAP * (HUD_WEAPON_COUNT - 1)) / HUD_WEAPON_COUNT),
  );
  const weaponChipGap = weaponChipWidth > 0 ? HUD_WEAPON_CHIP_GAP : 0;
  const weaponChips = Array.from({ length: HUD_WEAPON_COUNT }, (_, index): UiRect => ({
    x: hud.x + index * (weaponChipWidth + weaponChipGap),
    y: hud.y + hud.height + HUD_WEAPON_ROW_GAP,
    width: weaponChipWidth,
    height: Math.min(HUD_WEAPON_CHIP_HEIGHT, Math.max(0, height - topY - hud.height - HUD_WEAPON_ROW_GAP)),
  }));
  const task = snapshot.task
    ? {
        x: clamp((width - Math.min(TASK_WIDTH, centerWidth)) / 2, centerLeft, Math.max(centerLeft, centerRight - Math.min(TASK_WIDTH, centerWidth))),
        y: topY + TASK_TOP,
        width: Math.min(TASK_WIDTH, centerWidth),
        height: Math.min(TASK_HEIGHT, Math.max(0, height - topY - TASK_TOP)),
      }
    : undefined;
  const bossAlive = !task && snapshot.enemies.some((enemy) => enemy.kind === "boss");
  const bossBarWidth = Math.min(BOSS_BAR_WIDTH, centerWidth);
  const bossBar = bossAlive
    ? {
        x: clamp((width - bossBarWidth) / 2, centerLeft, Math.max(centerLeft, centerRight - bossBarWidth)),
        y: topY + TASK_TOP,
        width: bossBarWidth,
        height: Math.min(TASK_HEIGHT, Math.max(0, height - topY - TASK_TOP)),
      }
    : undefined;
  const banner = task ?? bossBar;
  const topInset = banner
    ? banner.y + banner.height
    : timer.y + timer.height + TOP_ARROW_GAP;
  const controlsTop = Math.max(
    (banner ? banner.y + banner.height : weaponChips[weaponChips.length - 1]!.y + weaponChips[weaponChips.length - 1]!.height) + GAP,
    height * 0.4,
  );
  const equipped = snapshot.player.skills.slice(0, skills.selection.maxSkillsPerRun).map(
    (skill, index): UiSkillButton => ({
      center: {
        x: width - rightEdge - SKILL_RADIUS - index * SKILL_ARC_X,
        y: height - bottomEdge - SKILL_RADIUS - index * SKILL_ARC_Y,
      },
      radius: SKILL_RADIUS,
      skill,
    }),
  );
  const joystickGuide = {
    x: leftEdge + JOYSTICK_RADIUS + 12,
    y: height - bottomEdge - JOYSTICK_RADIUS - 12,
  };
  const modal = attributesMode === "modal"
    ? undefined
    : snapshot.pendingModal ??
      (snapshot.result && { type: "settlement", result: snapshot.result } as const);
  const capsuleSafeTop = logicalCapsule
    ? Math.max(insets.top, logicalCapsule.y + logicalCapsule.height + GAP)
    : insets.top;
  const weaponChipsBottom = Math.max(
    ...weaponChips.map((chip) => chip.y + chip.height),
  );
  const requestedPanelTopBound = Math.max(
    capsuleSafeTop,
    weaponChipsBottom + ATTRIBUTES_CHIP_CLEARANCE,
  );
  const safePanelWidth = Math.max(0, width - leftEdge - rightEdge);
  const panelWidth = Math.min(ATTRIBUTES_PANEL_MAX_WIDTH, safePanelWidth);
  const panelTopBound = Math.min(requestedPanelTopBound, Math.max(0, height - bottomEdge));
  const safePanelHeight = Math.max(0, height - panelTopBound - bottomEdge);
  const panelHeight = Math.min(ATTRIBUTES_PANEL_HEIGHT, safePanelHeight);
  const panelY = panelTopBound + Math.max(0, (safePanelHeight - panelHeight) / 2);
  const attributesPanelRect = attributesOpen
    ? {
        x: leftEdge + Math.max(0, (safePanelWidth - panelWidth) / 2),
        y: panelY,
        width: panelWidth,
        height: panelHeight,
      }
    : undefined;
  const attributesPanel = attributesPanelRect && {
    rect: attributesPanelRect,
    ...(attributesMode === "modal" && {
      close: {
        rect: {
          x: attributesPanelRect.x + attributesPanelRect.width - ATTRIBUTES_CLOSE_WIDTH - 12,
          y: attributesPanelRect.y + 8,
          width: Math.min(ATTRIBUTES_CLOSE_WIDTH, attributesPanelRect.width),
          height: Math.min(ATTRIBUTES_CLOSE_HEIGHT, attributesPanelRect.height),
        },
        action: { type: "close_attributes" } as const,
      },
    }),
  };

  return {
    width,
    height,
    scale,
    pixelScale: scale * clampDevicePixelRatio(viewport.dpr),
    topInset,
    hud,
    timer,
    weaponChips,
    pause,
    ...(attributesButton && { attributesButton }),
    attributesOpen,
    ...(attributesMode && { attributesMode }),
    ...(attributesPanel && { attributesPanel }),
    ...(task && { task }),
    ...(bossBar && { bossBar }),
    skills: equipped,
    joystickGuide,
    joystickArea: { x: 0, y: controlsTop, width: width / 2, height: Math.max(0, height - controlsTop) },
    ...(modal && { modal: layoutModal(
      modal,
      modal.type === "settlement" ? capsuleSafeTop : insets.top,
      width,
      height,
      Math.max(leftEdge, rightEdge),
      bottomEdge,
    ) }),
  };
}

function layoutModal(
  modal: BattleModal,
  safeTop: number,
  width: number,
  height: number,
  sideEdge: number,
  bottomEdge: number,
): UiModalLayout {
  let actions: readonly UiAction[];
  let rect: UiRect;
  let buttonRects: readonly UiRect[];
  let damageRows: readonly UiRect[] | undefined;

  switch (modal.type) {
    case "upgrade_choice":
    case "treasure_choice": {
      actions = modal.cards.map(({ cardId }) => ({ type: "select_upgrade_card", cardId }));
      rect = centeredPanel(width, height, safeTop, Math.min(width - sideEdge * 2, 790), 238);
      buttonRects = horizontalButtons(actions.length, rect, MODAL_TITLE_HEIGHT + 22, rect.height - MODAL_TITLE_HEIGHT - 38);
      break;
    }
    case "skill_choice": {
      actions = modal.availableSkillIds.slice(0, modal.choiceCount).map(
        (skillId) => ({ type: "select_skill", skillId }),
      );
      rect = centeredPanel(width, height, safeTop, Math.min(width - sideEdge * 2, 790), 244);
      buttonRects = horizontalButtons(actions.length, rect, MODAL_TITLE_HEIGHT + 24, rect.height - MODAL_TITLE_HEIGHT - 40);
      break;
    }
    case "pause": {
      actions = [
        { type: "resume" },
        { type: "restart" },
        { type: "return_menu" },
        { type: "open_attributes" },
      ];
      rect = centeredPanel(width, height, safeTop, Math.min(width - sideEdge * 2, 560), 178);
      buttonRects = horizontalButtons(actions.length, rect, 84, 54);
      break;
    }
    case "settlement": {
      actions = [{ type: "restart" }, { type: "return_menu" }];
      rect = centeredPanel(width, height, safeTop, width - sideEdge * 2, Math.min(height - safeTop - bottomEdge, 324));
      const leftWidth = Math.floor(rect.width * 0.42);
      const buttonGap = GAP;
      const buttonWidth = (leftWidth - MODAL_EDGE * 2 - buttonGap) / actions.length;
      buttonRects = actions.map((_, index) => ({
        x: rect.x + MODAL_EDGE + index * (buttonWidth + buttonGap),
        y: rect.y + rect.height - MODAL_EDGE - 40,
        width: buttonWidth,
        height: 40,
      }));
      const rightX = rect.x + leftWidth + MODAL_EDGE;
      const rightWidth = rect.width - leftWidth - MODAL_EDGE * 2;
      damageRows = Array.from({ length: 9 }, (_, index) => ({
        x: rightX,
        y: rect.y + MODAL_TITLE_HEIGHT + index * DAMAGE_ROW_GAP,
        width: rightWidth,
        height: DAMAGE_ROW_GAP - 1,
      }));
      break;
    }
  }

  return {
    modal,
    key: JSON.stringify([
      modal.type,
      modal.type === "skill_choice" ? modal.playerLevel : null,
      modal.type === "settlement" ? modal.result.outcome : null,
      actions,
    ]),
    rect,
    buttons: actions.map((action, index) => ({ action, rect: buttonRects[index]! })),
    ...(damageRows && { damageRows }),
  };
}

function centeredPanel(width: number, height: number, safeTop: number, panelWidth: number, panelHeight: number): UiRect {
  return {
    x: (width - panelWidth) / 2,
    y: Math.max(safeTop, (height - panelHeight) / 2),
    width: panelWidth,
    height: panelHeight,
  };
}

function horizontalButtons(count: number, rect: UiRect, top: number, buttonHeight: number): readonly UiRect[] {
  const gap = GAP;
  const innerWidth = rect.width - MODAL_EDGE * 2;
  const buttonWidth = (innerWidth - gap * Math.max(0, count - 1)) / count;
  return Array.from({ length: count }, (_, index) => ({
    x: rect.x + MODAL_EDGE + index * (buttonWidth + gap),
    y: rect.y + top,
    width: buttonWidth,
    height: buttonHeight,
  }));
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function pointInRect(point: UiPoint, rect: UiRect): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width &&
    point.y >= rect.y && point.y < rect.y + rect.height;
}

export function pointInSkill(point: UiPoint, button: UiSkillButton): boolean {
  return Math.hypot(point.x - button.center.x, point.y - button.center.y) <= button.radius;
}
