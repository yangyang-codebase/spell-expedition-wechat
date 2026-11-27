import type { UiPointerEvent } from "../../platform/IPlatformAdapter";
import { pointInMetaRect } from "../meta/MetaLayout";
import type { ComplianceAction, ComplianceLayout } from "./ComplianceLayout";

export class ComplianceInputController {
  private layout: ComplianceLayout | undefined;
  private readonly pressed = new Map<number, ComplianceAction>();

  setLayout(layout: ComplianceLayout | undefined): void {
    if (this.layout?.scale !== layout?.scale || this.layout?.panel.y !== layout?.panel.y) {
      this.reset();
    }
    this.layout = layout;
  }

  reset(): void {
    this.pressed.clear();
  }

  handle(event: UiPointerEvent): ComplianceAction | undefined {
    const layout = this.layout;
    if (!layout) return undefined;
    const point = { x: event.x / layout.scale, y: event.y / layout.scale };
    if (event.type === "cancel") {
      this.pressed.delete(event.pointerId);
      return undefined;
    }
    if (event.type === "down") {
      const button = layout.buttons.find(({ rect }) => pointInMetaRect(point, rect));
      if (button) this.pressed.set(event.pointerId, button.action);
      return undefined;
    }
    if (event.type !== "up") return undefined;
    const previous = this.pressed.get(event.pointerId);
    this.pressed.delete(event.pointerId);
    if (!previous) return undefined;
    return layout.buttons.find(({ rect, action }) =>
      action === previous && pointInMetaRect(point, rect))?.action;
  }
}
