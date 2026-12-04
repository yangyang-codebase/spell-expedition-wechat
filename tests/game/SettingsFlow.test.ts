import { describe, expect, it, vi } from "vitest";
import { game as gameConfig } from "../../src/config";
import { decodeSaveCode, encodeSaveCode } from "../../src/core/meta";
import { GameController } from "../../src/game";
import { createRenderContext, FakePlatformAdapter } from "./testSupport";

class SettingsPlatform extends FakePlatformAdapter {
  clipboard: string | undefined;
  clipboardWorks = true;
  nextInput: string | null = null;
  maxDpr: number | undefined;

  copyText(text: string): Promise<boolean> {
    if (this.clipboardWorks) this.clipboard = text;
    return Promise.resolve(this.clipboardWorks);
  }

  requestTextInput(): Promise<string | null> {
    return Promise.resolve(this.nextInput);
  }

  setMaxDevicePixelRatio(maximum: number): void {
    this.maxDpr = maximum;
    this.screen = { ...this.screen, dpr: Math.min(2, maximum) };
  }
}

describe("settings page flows", () => {
  it("applies quality, screen shake, damage numbers, and joystick mode immediately", () => {
    const platform = new SettingsPlatform(createRenderContext().context);
    const controller = openSettings(platform);
    expect(platform.maxDpr).toBe(gameConfig.presentation.quality.high.maxDevicePixelRatio);
    click(platform, controller, "cycle_setting", "quality");
    expect(platform.maxDpr).toBe(gameConfig.presentation.quality.low.maxDevicePixelRatio);
    click(platform, controller, "toggle_setting", "screenShake");
    click(platform, controller, "toggle_setting", "damageNumbers");
    click(platform, controller, "cycle_setting", "joystickMode");
    const world = (controller as unknown as { worldRenderer: { currentPresentation: unknown } }).worldRenderer;
    expect(world.currentPresentation).toEqual({
      screenShake: false,
      damageNumbers: false,
      particleBudget: gameConfig.presentation.quality.low.particleBudget,
      ambientParticles: false,
    });
    const input = (controller as unknown as { uiInput: { joystickMode: string } }).uiInput;
    expect(input.joystickMode).toBe("fixed");
    expect(controller.saveData.settings).toMatchObject({
      quality: "low", screenShake: false, damageNumbers: false, joystickMode: "fixed",
    });
    controller.destroy();
  });

  it("exports the current progress to the clipboard", async () => {
    const platform = new SettingsPlatform(createRenderContext().context);
    const controller = openSettings(platform);
    click(platform, controller, "export_save_code");
    await flush();
    expect(decodeSaveCode(platform.clipboard!)).toMatchObject({ ok: true, progress: { gold: 0 } });
    expect(controller.settingsStatus.statusMessage).toBe("存档码已复制到剪贴板。");
    controller.destroy();
  });

  it("shows the code on screen when the clipboard is unavailable", async () => {
    const platform = new SettingsPlatform(createRenderContext().context);
    platform.clipboardWorks = false;
    const controller = openSettings(platform);
    click(platform, controller, "export_save_code");
    await flush();
    expect(controller.settingsStatus.exportedCode).toMatch(/^BR2-/);
    controller.destroy();
  });

  it("asks for confirmation before importing and only then replaces progress", async () => {
    const platform = new SettingsPlatform(createRenderContext().context);
    const controller = openSettings(platform);
    platform.nextInput = encodeSaveCode({
      gold: 999,
      talents: { t_hp: 1, t_atk: 1, t_spd: 1, t_pickup: 1, t_luck: 1, t_lifesteal: 0 },
      bestSurvivalSec: 333,
      totalClears: 4,
    });
    click(platform, controller, "import_save_code");
    await flush();
    expect(controller.metaLayout.confirm?.lines[0]).toBe("金币  0 → 999");
    expect(controller.saveData.gold).toBe(0);
    click(platform, controller, "cancel_import");
    expect(controller.saveData.gold).toBe(0);
    expect(controller.metaLayout.confirm).toBeUndefined();

    click(platform, controller, "import_save_code");
    await flush();
    click(platform, controller, "confirm_import");
    expect(controller.saveData).toMatchObject({ gold: 999, totalClears: 4, bestSurvivalSec: 333 });
    expect(controller.settingsStatus.statusMessage).toBe("存档已导入。");
    controller.destroy();
  });

  it("rejects a damaged code and leaves progress untouched", async () => {
    const platform = new SettingsPlatform(createRenderContext().context);
    const controller = openSettings(platform);
    platform.nextInput = "BR2-abc-00000000";
    click(platform, controller, "import_save_code");
    await flush();
    expect(controller.metaLayout.confirm).toBeUndefined();
    expect(controller.settingsStatus.statusMessage).toBe("存档码校验失败，可能没有复制完整。");
    expect(controller.saveData.gold).toBe(0);
    controller.destroy();
  });

  it("explains when the platform cannot copy or accept text input", () => {
    const platform = new FakePlatformAdapter(createRenderContext().context);
    const controller = openSettings(platform);
    click(platform, controller, "import_save_code");
    expect(controller.settingsStatus.statusMessage).toBe("当前环境不支持输入存档码。");
    click(platform, controller, "export_save_code");
    expect(controller.settingsStatus.exportedCode).toMatch(/^BR2-/);
    controller.destroy();
  });
});

function openSettings(platform: FakePlatformAdapter): GameController {
  const controller = new GameController(platform, { seed: 51 });
  controller.start();
  const compliance = controller.complianceLayout;
  if (compliance) press(platform, compliance.buttons[0]!.rect, compliance.scale);
  click(platform, controller, "open_settings");
  expect(controller.currentView).toBe("settings");
  return controller;
}

function click(platform: FakePlatformAdapter, controller: GameController, type: string, setting?: string): void {
  const layout = controller.metaLayout;
  const button = layout.buttons.find(({ action }) =>
    action.type === type && (setting === undefined || ("setting" in action && action.setting === setting)));
  if (!button) throw new Error(`No ${type} ${setting ?? ""} button`);
  press(platform, button.rect, layout.scale);
}

function press(
  platform: FakePlatformAdapter,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  scale: number,
): void {
  const x = (rect.x + rect.width / 2) * scale;
  const y = (rect.y + rect.height / 2) * scale;
  platform.emitPointer({ type: "down", pointerId: 60, x, y });
  platform.emitPointer({ type: "up", pointerId: 60, x, y });
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await vi.waitFor(() => undefined);
}
