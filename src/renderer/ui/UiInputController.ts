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

export class UiInputController {
  private layout: UiLayout | undefined;
  private stick: (JoystickState & { readonly pointerId: number }) | undefined;
  private readonly pressed = new Map<number, UiAction>();

  get joystick(): JoystickState | undefined {
    return this.stick;
  }

  get movement(): UiPoint {
    return this.stick?.movement ?? ZERO_MOVEMENT;
  }

  setLayout(layout: UiLayout): void {
    const previous = this.layout;
    const moved = previous && (
      previous.width !== layout.width ||
      previous.height !== layout.height ||
      previous.scale !== layout.scale ||
      previous.topInset !== layout.topInset ||
      previous.joystickArea.y !== layout.joystickArea.y ||
      previous.pause.rect.y !== layout.pause.rect.y ||
      previous.skills.length !== layout.skills.length ||
      previous.skills.some((button, index) => {
        const next = layout.skills[index];
        return !next || button.center.x !== next.center.x || button.center.y !== next.center.y;
      })
    );
    if (previous?.modal?.key !== layout.modal?.key || moved) {
      this.reset();
    }
    this.layout = layout;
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
        const x = point.x - this.stick.center.x;
        const y = point.y - this.stick.center.y;
        const range = Math.max(JOYSTICK_RADIUS, Math.hypot(x, y));
        this.stick = { ...this.stick, movement: { x: x / range, y: y / range } };
      }
      return undefined;
    }

    if (this.stick?.pointerId === pointerId || this.pressed.has(pointerId)) return undefined;
    const action = controlAt(layout, point);
    if (action) {
      this.pressed.set(pointerId, action);
    } else if (!layout.modal && !this.stick &&
        pointInRect(point, layout.joystickArea) &&
        !layout.skills.some((button) => pointInSkill(point, button))) {
      this.stick = { pointerId, center: point, movement: ZERO_MOVEMENT };
    }
    return undefined;
  }
}

function controlAt(layout: UiLayout, point: UiPoint): UiAction | undefined {
  if (layout.modal) {
    return layout.modal.buttons.find(({ rect }) => pointInRect(point, rect))?.action;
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
