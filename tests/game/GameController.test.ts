import { describe, expect, it, vi } from "vitest";
import { GameController } from "../../src/game";
import type { UiLayout } from "../../src/renderer/ui/UiLayout";
import type { WorldRenderer } from "../../src/renderer/world/WorldRenderer";
import { createRenderContext, FakePlatformAdapter } from "./testSupport";

describe("GameController", () => {
  it("runs a complete frame loop and passes the live kill count to the HUD", () => {
    const render = createRenderContext();
    const platform = new FakePlatformAdapter(render.context);
    const game = new GameController(platform, { seed: 91 });

    game.start();
    platform.stepFrame(0);
    platform.stepFrame(1000);

    expect(game.snapshot.elapsedSeconds).toBeGreaterThan(0);
    expect(game.snapshot.killCount).toBe(0);
    expect(render.counters.text.some((text) => text.startsWith("击杀 0"))).toBe(true);
    expect(render.counters.fillRectCalls).toBeGreaterThan(0);
    expect(platform.offscreenCanvases.length).toBeGreaterThan(0);
    game.destroy();
  });

  it("freezes on an upgrade modal and resumes after the selected card", () => {
    const platform = new FakePlatformAdapter(createRenderContext().context);
    const game = new GameController(platform, { seed: 92 });
    game.start();
    platform.stepFrame(0);
    game.battleEngine.grantExperience(game.snapshot.player.experienceToNextLevel);
    platform.stepFrame(16);

    expect(game.snapshot.pendingModal?.type).toBe("upgrade_choice");
    const pausedAt = game.snapshot.elapsedSeconds;
    platform.stepFrame(1000);
    expect(game.snapshot.elapsedSeconds).toBe(pausedAt);

    clickButton(platform, game.layout, 0);
    expect(game.snapshot.pendingModal).toBeUndefined();
    platform.stepFrame(2000);
    expect(game.snapshot.elapsedSeconds).toBeGreaterThan(pausedAt);
    game.destroy();
  });

  it("routes a skill-button click to the selected active skill", () => {
    const platform = new FakePlatformAdapter(createRenderContext().context);
    const game = new GameController(platform, { seed: 93 });
    selectSkillsAtLevelFour(game);
    game.start();
    platform.stepFrame(0);

    const skillButton = game.layout.skills[0];
    expect(skillButton?.skill.phase).toBe("ready");
    if (!skillButton) throw new Error("Level four should expose an unlocked skill slot");
    const x = skillButton.center.x * game.layout.scale;
    const y = skillButton.center.y * game.layout.scale;
    platform.emitPointer({ type: "down", pointerId: 20, x, y });
    platform.emitPointer({ type: "up", pointerId: 20, x, y });

    expect(game.snapshot.player.skills[0]?.phase).toBe("active");
    game.destroy();
  });

  it("pauses on hide and discards the first resumed frame delta", () => {
    const platform = new FakePlatformAdapter(createRenderContext().context);
    const game = new GameController(platform, { seed: 94 });
    game.start();
    platform.stepFrame(0);
    platform.stepFrame(1000);
    platform.hide();

    expect(game.snapshot.pendingModal?.type).toBe("pause");
    const pausedAt = game.snapshot.elapsedSeconds;
    platform.stepFrame(5000);
    platform.show();
    platform.stepFrame(6000);
    expect(game.snapshot.elapsedSeconds).toBe(pausedAt);

    clickButton(platform, game.layout, 0);
    platform.stepFrame(7000);
    expect(game.snapshot.elapsedSeconds).toBeGreaterThan(pausedAt);
    game.destroy();
  });

  it("uses a fresh deterministic stream after restarting without a fixed seed", () => {
    const platform = new FakePlatformAdapter(createRenderContext().context);
    const game = new GameController(platform);
    game.start();
    platform.stepFrame(0);
    for (let timestamp = 100; timestamp <= 1000; timestamp += 100) {
      platform.stepFrame(timestamp);
    }
    const firstPack = game.snapshot.enemies.map(({ typeId, position }) => [typeId, position.x, position.y]);

    game.battleEngine.pause();
    platform.stepFrame(116);
    clickButton(platform, game.layout, 1);
    for (let timestamp = 200; timestamp <= 1300; timestamp += 100) {
      platform.stepFrame(timestamp);
    }
    const secondPack = game.snapshot.enemies.map(({ typeId, position }) => [typeId, position.x, position.y]);

    expect(firstPack.length).toBeGreaterThan(0);
    expect(secondPack.length).toBeGreaterThan(0);
    expect(secondPack).not.toEqual(firstPack);
    game.destroy();
  });

  it("restarts the engine and clears renderer and touch state", () => {
    const platform = new FakePlatformAdapter(createRenderContext().context);
    const game = new GameController(platform, { seed: 95 });
    const renderer = (game as unknown as { worldRenderer: WorldRenderer }).worldRenderer;
    const input = (game as unknown as { uiInput: { reset(): void } }).uiInput;
    const reset = vi.spyOn(renderer, "reset");
    const resetInput = vi.spyOn(input, "reset");
    game.start();
    platform.stepFrame(0);
    platform.stepFrame(1000);
    game.battleEngine.pause();
    platform.stepFrame(1100);
    const resetsBeforeRestart = resetInput.mock.calls.length;

    clickButton(platform, game.layout, 1);

    expect(reset).toHaveBeenCalledOnce();
    expect(resetInput).toHaveBeenCalledTimes(resetsBeforeRestart + 1);
    expect(game.snapshot.elapsedSeconds).toBe(0);
    expect(game.snapshot.killCount).toBe(0);
    expect(game.movement).toEqual({ x: 0, y: 0 });
    expect(game.snapshot.pendingModal).toBeUndefined();
    game.destroy();
  });
});

function selectSkillsAtLevelFour(game: GameController): void {
  while (game.snapshot.player.level < 4) {
    game.battleEngine.grantExperience(game.snapshot.player.experienceToNextLevel);
    resolveSelectionModal(game);
  }
  resolveSelectionModal(game);
}

function resolveSelectionModal(game: GameController): void {
  let modal = game.snapshot.pendingModal;
  while (modal) {
    if (modal.type === "skill_choice") {
      const skillId = modal.availableSkillIds[0];
      if (!skillId || !game.battleEngine.selectSkill(skillId)) {
        throw new Error("Unable to resolve the skill-selection modal");
      }
    } else if (modal.type === "upgrade_choice" || modal.type === "treasure_choice") {
      const cardId = modal.cards[0]?.cardId;
      if (!cardId || !game.battleEngine.chooseCard(cardId)) {
        throw new Error("Unable to resolve the upgrade modal");
      }
    } else {
      throw new Error(`Unexpected modal ${modal.type}`);
    }
    modal = game.snapshot.pendingModal;
  }
}

function clickButton(platform: FakePlatformAdapter, layout: UiLayout, index: number): void {
  const button = layout.modal?.buttons[index];
  if (!button) throw new Error(`Modal button ${index} does not exist`);
  const x = (button.rect.x + button.rect.width / 2) * layout.scale;
  const y = (button.rect.y + button.rect.height / 2) * layout.scale;
  platform.emitPointer({ type: "down", pointerId: 21, x, y });
  platform.emitPointer({ type: "up", pointerId: 21, x, y });
}
