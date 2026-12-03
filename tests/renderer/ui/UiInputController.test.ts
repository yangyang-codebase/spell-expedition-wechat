import { describe, expect, it } from "vitest";
import { calculateUiLayout } from "../../../src/renderer/ui/UiLayout";
import { UiInputController } from "../../../src/renderer/ui/UiInputController";
import { createSnapshot, createViewport } from "./testSupport";

describe("UI input controller", () => {
  it("keeps left-hand joystick movement while the right hand activates a skill", () => {
    const snapshot = createSnapshot({
      player: {
        ...createSnapshot().player,
        skills: [
          { skillId: "s_holy", phase: "ready", durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
          { skillId: "s_life", phase: "ready", durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
        ],
      },
    });
    const controller = new UiInputController();
    const layout = calculateUiLayout(createViewport(), snapshot);
    controller.setLayout(layout);
    controller.handle({ type: "down", pointerId: 1, x: 100, y: 250 });
    controller.handle({ type: "move", pointerId: 1, x: 150, y: 250 });
    expect(controller.movement.x).toBeCloseTo(1);

    const skill = layout.skills[0]!;
    controller.handle({
      type: "down",
      pointerId: 2,
      x: skill.center.x * layout.scale,
      y: skill.center.y * layout.scale,
    });
    expect(controller.handle({
      type: "up",
      pointerId: 2,
      x: skill.center.x * layout.scale,
      y: skill.center.y * layout.scale,
    })).toEqual({ type: "activate_skill", skillId: "s_holy" });
    expect(controller.movement.x).toBeCloseTo(1);
    controller.handle({ type: "up", pointerId: 1, x: 150, y: 250 });
    expect(controller.movement).toEqual({ x: 0, y: 0 });
  });

  it("routes only modal buttons while a modal is open", () => {
    const snapshot = createSnapshot({
      pendingModal: {
        type: "upgrade_choice",
        cards: [
          { type: "buff", cardId: "card-1", buffId: "b_dmg", name: "全局伤害", rarity: "rare" },
          { type: "buff", cardId: "card-2", buffId: "b_spd", name: "移动速度", rarity: "common" },
          { type: "buff", cardId: "card-3", buffId: "b_hp", name: "最大生命", rarity: "epic" },
        ],
      },
    });
    const controller = new UiInputController();
    const layout = calculateUiLayout(createViewport(), snapshot);
    controller.setLayout(layout);
    const cardButton = layout.modal!.buttons[1]!;
    const point = {
      x: (cardButton.rect.x + cardButton.rect.width / 2) * layout.scale,
      y: (cardButton.rect.y + cardButton.rect.height / 2) * layout.scale,
    };
    controller.handle({ type: "down", pointerId: 1, ...point });
    expect(controller.joystick).toBeUndefined();
    expect(controller.handle({ type: "up", pointerId: 1, ...point }))
      .toEqual({ type: "select_upgrade_card", cardId: "card-2" });

    const pause = calculateUiLayout(createViewport(), createSnapshot({
      pendingModal: { type: "pause" },
    }));
    controller.setLayout(pause);
    const button = pause.modal!.buttons[0]!;
    const resumePoint = {
      x: (button.rect.x + button.rect.width / 2) * pause.scale,
      y: (button.rect.y + button.rect.height / 2) * pause.scale,
    };
    controller.handle({ type: "down", pointerId: 2, x: 80, y: 250 });
    controller.handle({ type: "down", pointerId: 3, ...resumePoint });
    expect(controller.joystick).toBeUndefined();
    expect(controller.handle({ type: "up", pointerId: 3, ...resumePoint }))
      .toEqual({ type: "resume" });
  });

  it("cancels pointer state and clamps joystick output to a unit vector", () => {
    const controller = new UiInputController();
    const layout = calculateUiLayout(createViewport(), createSnapshot());
    controller.setLayout(layout);
    controller.handle({ type: "down", pointerId: 10, x: 100, y: 500 });
    controller.handle({ type: "move", pointerId: 10, x: 200, y: 500 });
    expect(Math.hypot(controller.movement.x, controller.movement.y)).toBeLessThanOrEqual(1);
    controller.handle({ type: "cancel", pointerId: 10, x: 200, y: 500 });
    expect(controller.joystick).toBeUndefined();
  });

  it("keeps left-stick movement and lower-right skills isolated at both landscape sizes", () => {
    for (const viewport of [
      createViewport(),
      {
        ...createViewport(),
        width: 844,
        height: 390,
        menuButtonRect: { x: 736, y: 12, width: 96, height: 32 },
      },
    ]) {
      const snapshot = createSnapshot({
        player: {
          ...createSnapshot().player,
          skills: [
            { skillId: "s_holy", phase: "ready", durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
            { skillId: "s_life", phase: "ready", durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
          ],
        },
      });
      const controller = new UiInputController();
      const layout = calculateUiLayout(viewport, snapshot);
      controller.setLayout(layout);
      const joystickPoint = { x: layout.width * layout.scale * 0.2, y: 250 * layout.scale };
      controller.handle({ type: "down", pointerId: 1, ...joystickPoint });
      controller.handle({ type: "move", pointerId: 1, x: joystickPoint.x + 30 * layout.scale, y: joystickPoint.y });
      expect(controller.movement.x).toBeGreaterThan(0);

      const skill = layout.skills[0]!;
      const skillPoint = { x: skill.center.x * layout.scale, y: skill.center.y * layout.scale };
      controller.handle({ type: "down", pointerId: 2, ...skillPoint });
      expect(controller.handle({ type: "up", pointerId: 2, ...skillPoint }))
        .toEqual({ type: "activate_skill", skillId: "s_holy" });
      expect(controller.movement.x).toBeGreaterThan(0);
      controller.handle({ type: "up", pointerId: 1, x: joystickPoint.x + 30 * layout.scale, y: joystickPoint.y });
      expect(controller.movement).toEqual({ x: 0, y: 0 });
    }
  });

  it("routes skill selection and pause panel buttons as distinct action intents", () => {
    const gameplayController = new UiInputController();
    const gameplayLayout = calculateUiLayout(createViewport(), createSnapshot());
    gameplayController.setLayout(gameplayLayout);
    const pausePoint = {
      x: (gameplayLayout.pause.rect.x + gameplayLayout.pause.rect.width / 2) * gameplayLayout.scale,
      y: (gameplayLayout.pause.rect.y + gameplayLayout.pause.rect.height / 2) * gameplayLayout.scale,
    };
    gameplayController.handle({ type: "down", pointerId: 19, ...pausePoint });
    expect(gameplayController.handle({ type: "up", pointerId: 19, ...pausePoint }))
      .toEqual({ type: "pause" });

    const controller = new UiInputController();
    const skillLayout = calculateUiLayout(createViewport(), createSnapshot({
      pendingModal: {
        type: "skill_choice",
        availableSkillIds: ["s_demon", "s_holy", "s_life"],
        choiceCount: 2,
        playerLevel: 4,
      },
    }));
    controller.setLayout(skillLayout);
    const skillChoice = skillLayout.modal!.buttons[1]!;
    const skillPoint = {
      x: (skillChoice.rect.x + skillChoice.rect.width / 2) * skillLayout.scale,
      y: (skillChoice.rect.y + skillChoice.rect.height / 2) * skillLayout.scale,
    };
    controller.handle({ type: "down", pointerId: 20, ...skillPoint });
    expect(controller.handle({ type: "up", pointerId: 20, ...skillPoint }))
      .toEqual({ type: "select_skill", skillId: "s_holy" });

    const pauseLayout = calculateUiLayout(createViewport(), createSnapshot({
      pendingModal: { type: "pause" },
    }));
    controller.setLayout(pauseLayout);
    for (const [index, action] of [
      [1, { type: "restart" }],
      [2, { type: "return_menu" }],
    ] as const) {
      const button = pauseLayout.modal!.buttons[index]!;
      const point = {
        x: (button.rect.x + button.rect.width / 2) * pauseLayout.scale,
        y: (button.rect.y + button.rect.height / 2) * pauseLayout.scale,
      };
      controller.handle({ type: "down", pointerId: 30 + index, ...point });
      expect(controller.handle({ type: "up", pointerId: 30 + index, ...point })).toEqual(action);
    }
  });

  it("routes the attribute entry and blocks joystick and skill input while the panel is open", () => {
    const viewport = createViewport();
    const snapshot = createSnapshot({
      player: {
        ...createSnapshot().player,
        skills: [
          { skillId: "s_holy", phase: "ready", durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
        ],
      },
    });
    const controller = new UiInputController();
    const idle = calculateUiLayout(viewport, snapshot);
    controller.setLayout(idle);
    const openPoint = {
      x: (idle.attributesButton!.rect.x + idle.attributesButton!.rect.width / 2) * idle.scale,
      y: (idle.attributesButton!.rect.y + idle.attributesButton!.rect.height / 2) * idle.scale,
    };
    controller.handle({ type: "down", pointerId: 1, ...openPoint });
    expect(controller.handle({ type: "up", pointerId: 1, ...openPoint }))
      .toEqual({ type: "open_attributes" });

    const open = calculateUiLayout(viewport, snapshot, true);
    controller.setLayout(open);
    controller.handle({ type: "down", pointerId: 2, x: 100, y: 250 });
    const skill = open.skills[0]!;
    controller.handle({
      type: "down",
      pointerId: 3,
      x: skill.center.x * open.scale,
      y: skill.center.y * open.scale,
    });
    expect(controller.movement).toEqual({ x: 0, y: 0 });
    expect(controller.joystick).toBeUndefined();
    expect(controller.handle({
      type: "up",
      pointerId: 3,
      x: skill.center.x * open.scale,
      y: skill.center.y * open.scale,
    })).toBeUndefined();

    const close = open.attributesPanel!.close!.rect;
    const closePoint = {
      x: (close.x + close.width / 2) * open.scale,
      y: (close.y + close.height / 2) * open.scale,
    };
    controller.handle({ type: "down", pointerId: 4, ...closePoint });
    expect(controller.handle({ type: "up", pointerId: 4, ...closePoint }))
      .toEqual({ type: "close_attributes" });
  });

  it("keeps joystick, skill, and pause inputs live while the Tab peek is visible", () => {
    const snapshot = createSnapshot({
      player: {
        ...createSnapshot().player,
        skills: [
          { skillId: "s_holy", phase: "ready", durationRemainingSec: 0, cooldownRemainingSec: 0, reflectionLayers: 0 },
        ],
      },
    });
    const controller = new UiInputController();
    const idle = calculateUiLayout(createViewport(), snapshot);
    controller.setLayout(idle);
    controller.handle({ type: "down", pointerId: 1, x: 100, y: 250 });
    controller.handle({ type: "move", pointerId: 1, x: 140, y: 250 });
    expect(controller.movement.x).toBeGreaterThan(0);

    const peek = calculateUiLayout(createViewport(), snapshot, "peek");
    controller.setLayout(peek);
    expect(controller.movement.x).toBeGreaterThan(0);
    const skill = peek.skills[0]!;
    const skillPoint = {
      x: skill.center.x * peek.scale,
      y: skill.center.y * peek.scale,
    };
    controller.handle({ type: "down", pointerId: 2, ...skillPoint });
    expect(controller.handle({ type: "up", pointerId: 2, ...skillPoint }))
      .toEqual({ type: "activate_skill", skillId: "s_holy" });

    const pausePoint = {
      x: (peek.pause.rect.x + peek.pause.rect.width / 2) * peek.scale,
      y: (peek.pause.rect.y + peek.pause.rect.height / 2) * peek.scale,
    };
    controller.handle({ type: "down", pointerId: 3, ...pausePoint });
    expect(controller.handle({ type: "up", pointerId: 3, ...pausePoint })).toEqual({ type: "pause" });

    const hidden = calculateUiLayout(createViewport(), snapshot);
    controller.setLayout(hidden);
    expect(controller.movement.x).toBeGreaterThan(0);
    controller.handle({ type: "up", pointerId: 1, x: 140, y: 250 });
    expect(controller.movement).toEqual({ x: 0, y: 0 });
  });
});
