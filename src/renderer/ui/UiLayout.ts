import { skills, waves } from "../../config";
import type { BattleModal, BattleSnapshot } from "../../core/battle";
import type { SkillStatus } from "../../core/skills";
import type { SafeAreaRect } from "../../platform/IPlatformAdapter";
import { calculateTopBarInsets, clampDevicePixelRatio } from "../../platform/geometry";

const WIDTH = waves.simulation.viewportWidthPx;
const EDGE = 12;
const GAP = 8;
const SKILL_RADIUS = 28;
const HUD_HEIGHT = 97;
const TASK_HEIGHT = 46;
const PANEL_TITLE_HEIGHT = 62;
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
  /** Platform screen dimensions and insets before scaling to a 375px-wide layout. */
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly safeAreaTop: number;
  readonly menuButtonRect: SafeAreaRect | null;
}

export type UiAction =
  | { readonly type: "activate_skill"; readonly skillId: string }
  | { readonly type: "select_upgrade_card"; readonly cardId: string }
  | { readonly type: "select_skill"; readonly skillId: string }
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
  /** Stable across fresh snapshot objects for the same visible choices. */
  readonly key: string;
  readonly rect: UiRect;
  readonly buttons: readonly UiButton[];
}

export interface UiLayout {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly pixelScale: number;
  readonly hud: UiRect;
  readonly pause: UiButton;
  readonly task?: UiRect;
  readonly skills: readonly UiSkillButton[];
  readonly joystickArea: UiRect;
  readonly topInset: number;
  readonly modal?: UiModalLayout;
}

export function calculateUiLayout(viewport: UiViewport, snapshot: BattleSnapshot): UiLayout {
  if (!Number.isFinite(viewport.width) || viewport.width <= 0 ||
      !Number.isFinite(viewport.height) || viewport.height <= 0) {
    throw new RangeError("Viewport dimensions must be positive finite numbers");
  }
  const scale = viewport.width / WIDTH;
  const height = viewport.height / scale;
  const capsule = viewport.menuButtonRect;
  const { top } = calculateTopBarInsets(WIDTH, viewport.safeAreaTop / scale, capsule && {
    x: capsule.x / scale,
    y: capsule.y / scale,
    width: capsule.width / scale,
    height: capsule.height / scale,
  }, EDGE, GAP);
  const pauseWidth = 48;
  const pause = {
    rect: { x: WIDTH - EDGE - pauseWidth, y: top, width: pauseWidth, height: 44 },
    action: { type: "pause" } as const,
  };
  const hud = { x: EDGE, y: top, width: pause.rect.x - EDGE - GAP, height: HUD_HEIGHT };
  const task = snapshot.task
    ? { x: EDGE, y: top + HUD_HEIGHT + GAP, width: WIDTH - EDGE * 2, height: TASK_HEIGHT }
    : undefined;
  const contentBottom = task ? task.y + task.height : hud.y + hud.height;
  const joystickTop = Math.min(height, Math.max(contentBottom + GAP, height * 0.42));
  const equipped = snapshot.player.skills.slice(0, skills.selection.maxSkillsPerRun).map(
    (skill, index): UiSkillButton => ({
      center: {
        x: WIDTH - EDGE - SKILL_RADIUS - index * (SKILL_RADIUS * 2 + GAP),
        y: Math.max(joystickTop + SKILL_RADIUS, height - 78 - index * 32),
      },
      radius: SKILL_RADIUS,
      skill,
    }),
  );
  const modal = snapshot.pendingModal ??
    (snapshot.result && { type: "settlement", result: snapshot.result } as const);
  return {
    width: WIDTH,
    height,
    scale,
    pixelScale: scale * clampDevicePixelRatio(viewport.dpr),
    topInset: top,
    hud,
    pause,
    ...(task && { task }),
    skills: equipped,
    joystickArea: { x: 0, y: joystickTop, width: WIDTH, height: height - joystickTop },
    ...(modal && { modal: layoutModal(modal, top, height) }),
  };
}

function layoutModal(modal: BattleModal, safeTop: number, height: number): UiModalLayout {
  let actions: readonly UiAction[];
  let buttonHeight: number;
  let contentHeight = 0;
  switch (modal.type) {
    case "upgrade_choice":
    case "treasure_choice":
      actions = modal.cards.map(({ cardId }) => ({ type: "select_upgrade_card", cardId }));
      buttonHeight = 70;
      break;
    case "skill_choice":
      actions = modal.availableSkillIds.slice(0, modal.choiceCount).map(
        (skillId) => ({ type: "select_skill", skillId }),
      );
      buttonHeight = 82;
      break;
    case "pause":
      actions = [{ type: "resume" }, { type: "restart" }, { type: "return_menu" }];
      buttonHeight = 48;
      break;
    case "settlement":
      actions = [{ type: "restart" }, { type: "return_menu" }];
      buttonHeight = 48;
      contentHeight = 232;
      break;
  }

  const panelWidth = WIDTH - EDGE * 4;
  const panelHeight = PANEL_TITLE_HEIGHT + contentHeight + EDGE +
    actions.length * (buttonHeight + GAP);
  const rect = {
    x: (WIDTH - panelWidth) / 2,
    y: Math.max(safeTop, (height - panelHeight) / 2),
    width: panelWidth,
    height: panelHeight,
  };
  return {
    modal,
    key: JSON.stringify([
      modal.type,
      modal.type === "skill_choice" ? modal.playerLevel : null,
      modal.type === "settlement" ? modal.result.outcome : null,
      actions,
    ]),
    rect,
    buttons: actions.map((action, index) => ({
      action,
      rect: {
        x: rect.x + EDGE,
        y: rect.y + PANEL_TITLE_HEIGHT + contentHeight + index * (buttonHeight + GAP),
        width: rect.width - EDGE * 2,
        height: buttonHeight,
      },
    })),
  };
}

export function pointInRect(point: UiPoint, rect: UiRect): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width &&
    point.y >= rect.y && point.y < rect.y + rect.height;
}

export function pointInSkill(point: UiPoint, button: UiSkillButton): boolean {
  return Math.hypot(point.x - button.center.x, point.y - button.center.y) <= button.radius;
}
