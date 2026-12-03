import type { UiPointerEvent } from "../../platform/IPlatformAdapter";
import { pointInMetaRect, type MetaAction, type MetaLayout } from "./MetaLayout";

export class MetaInputController {
  private layout: MetaLayout | undefined;
  private readonly pressed = new Map<number, MetaAction>();

  setLayout(layout: MetaLayout): void {
    if (this.layout?.view !== layout.view || this.layout?.scale !== layout.scale ||
      Boolean(this.layout?.confirm) !== Boolean(layout.confirm)) this.reset();
    this.layout = layout;
  }

  reset(): void {
    this.pressed.clear();
  }

  handle(event: UiPointerEvent): MetaAction | undefined {
    if (!this.layout) return undefined;
    const { type, pointerId } = event;
    const point = { x: event.x / this.layout.scale, y: event.y / this.layout.scale };
    if (type === "cancel") {
      this.pressed.delete(pointerId);
      return undefined;
    }
    if (type === "down") {
      const button = this.layout.buttons.find(({ rect, disabled }) =>
        !disabled && pointInMetaRect(point, rect));
      if (button) this.pressed.set(pointerId, button.action);
      return undefined;
    }
    if (type !== "up") return undefined;
    const action = this.pressed.get(pointerId);
    this.pressed.delete(pointerId);
    if (!action) return undefined;
    const button = this.layout.buttons.find(({ rect, disabled }) =>
      !disabled && pointInMetaRect(point, rect));
    return button && sameAction(action, button.action) ? action : undefined;
  }
}

function sameAction(first: MetaAction, second: MetaAction): boolean {
  return first.type === second.type &&
    (!("talentId" in first) || ("talentId" in second && first.talentId === second.talentId)) &&
    (!("setting" in first) || ("setting" in second && first.setting === second.setting));
}
