import { describe, expect, it } from "vitest";
import { createDefaultSave } from "../../../src/core/meta";
import { calculateComplianceLayout } from "../../../src/renderer/compliance";
import { calculateMetaLayout } from "../../../src/renderer/meta";
import { calculateUiLayout } from "../../../src/renderer/ui/UiLayout";
import { UiInputController } from "../../../src/renderer/ui/UiInputController";
import { createSnapshot, createViewport, rectanglesOverlap } from "./testSupport";

const NOTCH_VIEWPORT = {
  ...createViewport(),
  width: 844,
  height: 390,
  safeAreaTop: 0,
  menuButtonRect: { x: 844 - 47 - 96, y: 10, width: 87, height: 32 },
  safeAreaInsets: { left: 47, right: 47, bottom: 21 },
};

const TASK = {
  id: "t_zone",
  name: "占领暗影法阵",
  position: { x: 1400, y: 1200 },
  radiusPx: 90,
  round: 1,
  directionFromPlayer: { x: 1, y: 0 },
  secondsRemaining: 50,
  progress: 0,
  requiredProgress: 12,
};

describe("four-sided safe area", () => {
  it("keeps battle HUD, controls, and modals out of the landscape notch and home indicator", () => {
    const skills = [
      { skillId: "s_holy", phase: "ready" as const, durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
      { skillId: "s_life", phase: "ready" as const, durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
    ];
    const layout = calculateUiLayout(NOTCH_VIEWPORT, createSnapshot({
      player: { ...createSnapshot().player, skills },
    }));
    const left = 47 / layout.scale;
    const right = layout.width - 47 / layout.scale;
    const bottom = layout.height - 21 / layout.scale;
    expect(layout.hud.x).toBeGreaterThanOrEqual(left);
    expect(layout.pause.rect.x + layout.pause.rect.width).toBeLessThanOrEqual(right);
    expect(layout.joystickGuide.x - 38).toBeGreaterThanOrEqual(left);
    expect(layout.joystickGuide.y + 38).toBeLessThanOrEqual(bottom);
    for (const button of layout.skills) {
      expect(button.center.x + button.radius).toBeLessThanOrEqual(right);
      expect(button.center.y + button.radius).toBeLessThanOrEqual(bottom);
    }
    const pause = calculateUiLayout(NOTCH_VIEWPORT, createSnapshot({ pendingModal: { type: "pause" } }));
    expect(pause.modal!.rect.x).toBeGreaterThanOrEqual(left);
    expect(pause.modal!.rect.x + pause.modal!.rect.width).toBeLessThanOrEqual(right);
  });

  it("keeps the menu, talent page, and compliance panels inside the safe area", () => {
    for (const view of ["menu", "talents", "settings"] as const) {
      const layout = calculateMetaLayout(view, NOTCH_VIEWPORT, createDefaultSave());
      const left = 47 / layout.scale;
      const right = layout.width - 47 / layout.scale;
      const bottom = layout.height - 21 / layout.scale;
      for (const button of layout.buttons) {
        expect(button.rect.x).toBeGreaterThanOrEqual(left - 1e-9);
        expect(button.rect.x + button.rect.width).toBeLessThanOrEqual(right + 1e-9);
        expect(button.rect.y + button.rect.height).toBeLessThanOrEqual(bottom + 1e-9);
      }
      for (const row of layout.talentRows) {
        expect(row.rect.x).toBeGreaterThanOrEqual(left - 1e-9);
        expect(row.rect.x + row.rect.width).toBeLessThanOrEqual(right + 1e-9);
      }
      if (layout.healthNotice) {
        expect(layout.healthNotice.x).toBeGreaterThanOrEqual(left - 1e-9);
        expect(layout.healthNotice.y + layout.healthNotice.height).toBeLessThanOrEqual(bottom + 1e-9);
      }
    }
    for (const kind of ["privacy", "age_rating"] as const) {
      const layout = calculateComplianceLayout(kind, NOTCH_VIEWPORT);
      expect(layout.panel.x).toBeGreaterThanOrEqual(47 / layout.scale);
      expect(layout.panel.x + layout.panel.width).toBeLessThanOrEqual(layout.width - 47 / layout.scale);
      expect(layout.panel.y + layout.panel.height).toBeLessThanOrEqual(layout.height - 21 / layout.scale);
    }
  });
});

describe("joystick continuity", () => {
  it("keeps a held joystick when the task banner appears and disappears", () => {
    const viewport = createViewport();
    const idle = calculateUiLayout(viewport, createSnapshot());
    const withTask = calculateUiLayout(viewport, createSnapshot({ task: TASK }));
    expect(withTask.topInset).not.toBe(idle.topInset);
    const controller = new UiInputController();
    controller.setLayout(idle);
    const x = (idle.joystickArea.x + 80) * idle.scale;
    const y = (idle.joystickArea.y + idle.joystickArea.height - 60) * idle.scale;
    controller.handle({ type: "down", pointerId: 1, x, y });
    controller.handle({ type: "move", pointerId: 1, x: x + 60, y });
    expect(controller.movement.x).toBeCloseTo(1);
    controller.setLayout(withTask);
    expect(controller.movement.x).toBeCloseTo(1);
    controller.setLayout(idle);
    expect(controller.movement.x).toBeCloseTo(1);
  });

  it("still clears the joystick when a modal opens or the screen scale changes", () => {
    const viewport = createViewport();
    const idle = calculateUiLayout(viewport, createSnapshot());
    const controller = new UiInputController();
    controller.setLayout(idle);
    const x = (idle.joystickArea.x + 80) * idle.scale;
    const y = (idle.joystickArea.y + idle.joystickArea.height - 60) * idle.scale;
    controller.handle({ type: "down", pointerId: 1, x, y });
    controller.setLayout(calculateUiLayout(viewport, createSnapshot({ pendingModal: { type: "pause" } })));
    expect(controller.joystick).toBeUndefined();

    controller.setLayout(idle);
    controller.handle({ type: "down", pointerId: 2, x, y });
    expect(controller.joystick).toBeDefined();
    controller.setLayout(calculateUiLayout({ ...viewport, width: 844, height: 390 }, createSnapshot()));
    expect(controller.joystick).toBeUndefined();
  });

  it("centers a fixed joystick on the guide ring wherever the thumb lands", () => {
    const layout = calculateUiLayout(createViewport(), createSnapshot());
    const controller = new UiInputController();
    controller.setJoystickMode("fixed");
    controller.setLayout(layout);
    const guide = layout.joystickGuide;
    const touch = { x: guide.x + 76, y: guide.y };
    controller.handle({ type: "down", pointerId: 5, x: touch.x * layout.scale, y: touch.y * layout.scale });
    expect(controller.joystick?.center).toEqual(guide);
    expect(controller.movement.x).toBeCloseTo(1);
    expect(controller.movement.y).toBeCloseTo(0);
  });

  it("keeps the joystick area clear of the safe-area skill buttons", () => {
    const layout = calculateUiLayout(NOTCH_VIEWPORT, createSnapshot());
    expect(layout.skills.every(({ center, radius }) => !rectanglesOverlap(layout.joystickArea, {
      x: center.x - radius,
      y: center.y - radius,
      width: radius * 2,
      height: radius * 2,
    }))).toBe(true);
  });
});
