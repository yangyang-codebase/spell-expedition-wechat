import {
  JOYSTICK_RADIUS,
  pointInRect,
  pointInSkill,
  type UiAction,
  type UiLayout,
  type UiPoint,
} from "./UiLayout";

const ZERO_MOVEMENT: UiPoint = Object.freeze({ x: 0, y: 0 });

export interface UiPointerEvent extends UiPoint {
  readonly type: "down" | "move" | "up" | "cancel";
  readonly pointerId: number;
}

export interface JoystickState {
  readonly center: UiPoint;
  /** Direction and strength, with a maximum vector length of 1. */
  readonly movement: UiPoint;
}

export type JoystickMode = "floating" | "fixed";

export class UiInputController {
  private layout: UiLayout | undefined;
  private stick: (JoystickState & { readonly pointerId: number }) | undefined;
  private readonly pressed = new Map<number, UiAction>();
  private mode: JoystickMode = "floating";

  get joystick(): JoystickState | undefined {
    return this.stick;
  }

  get movement(): UiPoint {
    return this.stick?.movement ?? ZERO_MOVEMENT;
  }

  get joystickMode(): JoystickMode {
    return this.mode;
  }

  setJoystickMode(mode: JoystickMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.stick = undefined;
  }

  /**
   * Accepts the layout for the next frame. Input is cleared when a modal opens or closes or the
   * screen scale changes. Other geometry changes, such as the task banner appearing, keep a held
   * joystick so the player does not stop mid-move.
   */
  setLayout(layout: UiLayout): void {
    const previous = this.layout;
    this.layout = layout;
    if (!previous) return;
    const screenChanged = previous.width !== layout.width ||
      previous.height !== layout.height ||
      previous.scale !== layout.scale;
    const attributesModalChanged = (previous.attributesMode === "modal") !==
      (layout.attributesMode === "modal");
    if (screenChanged || previous.modal?.key !== layout.modal?.key || attributesModalChanged) {
      this.reset();
      return;
    }
    if (this.stick && this.mode === "fixed") {
      this.stick = { ...this.stick, center: layout.joystickGuide };
    }
    for (const [pointerId, action] of this.pressed) {
      if (!layoutHasAction(layout, action)) this.pressed.delete(pointerId);
    }
  }

  reset(): void {
    this.stick = undefined;
    this.pressed.clear();
  }

  /** Coordinates are local platform screen pixels before applying device pixel ratio. */
  handle(event: UiPointerEvent): UiAction | undefined {
    const layout = this.layout;
    if (!layout) return undefined;

    const { pointerId, type } = event;
    const point = { x: event.x / layout.scale, y: event.y / layout.scale };
    if (type === "cancel" || type === "up") {
      const action = this.pressed.get(pointerId);
      this.pressed.delete(pointerId);
      if (this.stick?.pointerId === pointerId) this.stick = undefined;
      if (type === "up" && action && sameAction(action, controlAt(layout, point))) {
        return action;
      }
      return undefined;
    }
    if (type === "move") {
      if (this.stick?.pointerId === pointerId && Number.isFinite(point.x) && Number.isFinite(point.y)) {
        this.stick = { ...this.stick, movement: joystickVector(point, this.stick.center) };
      }
      return undefined;
    }

    if (this.stick?.pointerId === pointerId || this.pressed.has(pointerId)) return undefined;
    const action = controlAt(layout, point);
    if (action) {
      this.pressed.set(pointerId, action);
    } else if (!layout.modal && layout.attributesMode !== "modal" && !this.stick &&
        pointInRect(point, layout.joystickArea) &&
        !layout.skills.some((button) => pointInSkill(point, button))) {
      if (this.mode === "fixed") {
        const center = layout.joystickGuide;
        this.stick = { pointerId, center, movement: joystickVector(point, center) };
      } else {
        this.stick = { pointerId, center: point, movement: ZERO_MOVEMENT };
      }
    }
    return undefined;
  }
}

function joystickVector(point: UiPoint, center: UiPoint): UiPoint {
  const x = point.x - center.x;
  const y = point.y - center.y;
  const length = Math.hypot(x, y);
  if (length === 0) return ZERO_MOVEMENT;
  const range = Math.max(JOYSTICK_RADIUS, length);
  return { x: x / range, y: y / range };
}

function layoutHasAction(layout: UiLayout, action: UiAction): boolean {
  if (layout.attributesMode === "modal") {
    return action.type === "close_attributes" && layout.attributesPanel !== undefined;
  }
  if (layout.modal) return layout.modal.buttons.some((button) => sameAction(button.action, action));
  if (action.type === "open_attributes") return layout.attributesButton !== undefined;
  if (action.type === "pause") return true;
  if (action.type === "activate_skill") {
    return layout.skills.some(({ skill }) => skill.skillId === action.skillId);
  }
  return false;
}

function controlAt(layout: UiLayout, point: UiPoint): UiAction | undefined {
  if (layout.attributesMode === "modal") {
    return layout.attributesPanel?.close && pointInRect(point, layout.attributesPanel.close.rect)
      ? layout.attributesPanel.close.action
      : undefined;
  }
  if (layout.modal) {
    return layout.modal.buttons.find(({ rect }) => pointInRect(point, rect))?.action;
  }
  if (layout.attributesButton && pointInRect(point, layout.attributesButton.rect)) {
    return layout.attributesButton.action;
  }
  if (pointInRect(point, layout.pause.rect)) return layout.pause.action;
  const button = layout.skills.find((skillButton) => pointInSkill(point, skillButton));
  return button?.skill.phase === "ready"
    ? { type: "activate_skill", skillId: button.skill.skillId }
    : undefined;
}

function sameAction(action: UiAction, current: UiAction | undefined): boolean {
  if (!current || action.type !== current.type) return false;
  if ("skillId" in action) return "skillId" in current && current.skillId === action.skillId;
  if ("cardId" in action) return "cardId" in current && current.cardId === action.cardId;
  return true;
}
