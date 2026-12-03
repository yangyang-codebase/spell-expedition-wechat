import { describe, expect, it, vi } from "vitest";
import { game as gameConfig } from "../../src/config";
import { GameController } from "../../src/game";
import { createRenderContext, FakePlatformAdapter } from "./testSupport";

describe("GameController resilience", () => {
  it("keeps the frame loop alive after a rendering error", () => {
    const platform = new FakePlatformAdapter(createRenderContext().context);
    const controller = new GameController(platform, { seed: 31 });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    enterBattle(platform, controller);
    const world = (controller as unknown as { worldRenderer: { render: () => void } }).worldRenderer;
    const render = vi.spyOn(world, "render").mockImplementationOnce(() => {
      throw new Error("synthetic render failure");
    });
    platform.stepFrame(0);
    expect(platform.frameCallbacks.size).toBe(1);
    platform.stepFrame(100);
    expect(render).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledOnce();
    expect(controller.currentView).toBe("battle");
    error.mockRestore();
    controller.destroy();
  });

  it("returns to the menu after the configured number of consecutive battle frame errors", () => {
    const platform = new FakePlatformAdapter(createRenderContext().context);
    const controller = new GameController(platform, { seed: 32 });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    enterBattle(platform, controller);
    const world = (controller as unknown as { worldRenderer: { render: () => void } }).worldRenderer;
    vi.spyOn(world, "render").mockImplementation(() => {
      throw new Error("persistent render failure");
    });
    const limit = gameConfig.presentation.runtimeGuard.maxConsecutiveFrameErrors;
    for (let frame = 0; frame < limit; frame += 1) platform.stepFrame(frame * 16);
    expect(controller.currentView).toBe("menu");
    expect(error).toHaveBeenCalledTimes(gameConfig.presentation.runtimeGuard.maxLoggedErrors);
    expect(controller.saveData.gold).toBe(0);
    error.mockRestore();
    controller.destroy();
  });

  it("throttles hit sounds and vibration within the configured intervals", () => {
    const platform = new FakePlatformAdapter(createRenderContext().context);
    const controller = new GameController(platform, { seed: 33 });
    const audio = (controller as unknown as { audio: { play: (cue: string, enabled: boolean) => void } }).audio;
    const play = vi.spyOn(audio, "play");
    const vibrate = vi.spyOn(platform, "vibrateShort");
    const internals = controller as unknown as {
      lastFrameTimestampMs: number;
      observeBattleEffects(previous: unknown, current: unknown): void;
    };
    const snapshot = controller.snapshot;
    const hurt = { ...snapshot, player: { ...snapshot.player, currentHp: snapshot.player.currentHp - 5 } };
    const hitCount = () => play.mock.calls.filter(([cue]) => cue === "player_hit").length;
    for (const timestamp of [1000, 1050, 1100, 1150]) {
      internals.lastFrameTimestampMs = timestamp;
      internals.observeBattleEffects(snapshot, hurt);
    }
    expect(hitCount()).toBe(1);
    expect(vibrate).toHaveBeenCalledTimes(1);
    internals.lastFrameTimestampMs = 1000 + gameConfig.presentation.feedback.playerHitCueMinIntervalSec * 1000;
    internals.observeBattleEffects(snapshot, hurt);
    expect(hitCount()).toBe(2);
    expect(vibrate).toHaveBeenCalledTimes(1);
    internals.lastFrameTimestampMs = 1000 + (gameConfig.presentation.feedback.playerHitCueMinIntervalSec +
      gameConfig.presentation.feedback.vibrationMinIntervalSec) * 1000;
    internals.observeBattleEffects(snapshot, hurt);
    expect(hitCount()).toBe(3);
    expect(vibrate).toHaveBeenCalledTimes(2);
    controller.destroy();
  });
});

function enterBattle(platform: FakePlatformAdapter, controller: GameController): void {
  controller.start();
  const compliance = controller.complianceLayout;
  if (compliance) press(platform, compliance.buttons[0]!.rect, compliance.scale);
  const start = controller.metaLayout.buttons.find(({ action }) => action.type === "start_battle")!;
  press(platform, start.rect, controller.metaLayout.scale);
  expect(controller.currentView).toBe("battle");
}

function press(
  platform: FakePlatformAdapter,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  scale: number,
): void {
  const x = (rect.x + rect.width / 2) * scale;
  const y = (rect.y + rect.height / 2) * scale;
  platform.emitPointer({ type: "down", pointerId: 40, x, y });
  platform.emitPointer({ type: "up", pointerId: 40, x, y });
}
