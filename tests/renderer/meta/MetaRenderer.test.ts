import { describe, expect, it } from "vitest";
import { talents } from "../../../src/config";
import { MetaInputController } from "../../../src/renderer/meta/MetaInputController";
import { calculateMetaLayout } from "../../../src/renderer/meta/MetaLayout";
import { MetaRenderer } from "../../../src/renderer/meta/MetaRenderer";
import type { UiViewport } from "../../../src/renderer/ui/UiLayout";

const viewport: UiViewport = {
  width: 375,
  height: 667,
  dpr: 2,
  safeAreaTop: 16,
  menuButtonRect: { x: 267, y: 12, width: 96, height: 32 },
};

describe("MetaRenderer layout and input", () => {
  it("keeps the title, menu controls, talent rows, and back button inside the safe screen", () => {
    const save = talents.save.defaultValue;
    const menu = calculateMetaLayout("menu", viewport, save);
    const talentPage = calculateMetaLayout("talents", viewport, save);
    const capsuleBottom = viewport.menuButtonRect!.y + viewport.menuButtonRect!.height;

    expect(menu.titleY).toBeGreaterThan(capsuleBottom);
    expect(menu.buttons.every(({ rect }) => rect.y > capsuleBottom && rect.y + rect.height <= menu.height)).toBe(true);
    expect(talentPage.talentRows).toHaveLength(5);
    expect(talentPage.talentRows[0]!.rect.y).toBeGreaterThan(capsuleBottom);
    const back = talentPage.buttons.at(-1)!;
    expect(back.rect.y + back.rect.height).toBeLessThanOrEqual(talentPage.height);
  });

  it("routes enabled menu and talent actions, blocking unaffordable upgrades", () => {
    const input = new MetaInputController();
    const save = { ...talents.save.defaultValue, gold: 50 };
    const layout = calculateMetaLayout("talents", viewport, save);
    input.setLayout(layout);
    const firstButton = layout.buttons[0]!;
    const x = (firstButton.rect.x + firstButton.rect.width / 2) * layout.scale;
    const y = (firstButton.rect.y + firstButton.rect.height / 2) * layout.scale;
    input.handle({ type: "down", pointerId: 1, x, y });
    expect(input.handle({ type: "up", pointerId: 1, x, y })).toEqual({ type: "upgrade_talent", talentId: "t_hp" });

    const poorLayout = calculateMetaLayout("talents", viewport, talents.save.defaultValue);
    input.setLayout(poorLayout);
    const unaffordable = poorLayout.buttons[0]!;
    const poorX = (unaffordable.rect.x + unaffordable.rect.width / 2) * poorLayout.scale;
    const poorY = (unaffordable.rect.y + unaffordable.rect.height / 2) * poorLayout.scale;
    input.handle({ type: "down", pointerId: 2, x: poorX, y: poorY });
    expect(input.handle({ type: "up", pointerId: 2, x: poorX, y: poorY })).toBeUndefined();
  });

  it("draws meta screens without writing shadowBlur", () => {
    let shadowBlurWrites = 0;
    const gradient = { addColorStop: () => undefined };
    const context = new Proxy({} as Record<string, unknown>, {
      get(_target, property) {
        if (property === "createRadialGradient") return () => gradient;
        if (property === "shadowBlur") return 0;
        return () => undefined;
      },
      set(target, property, value) {
        if (property === "shadowBlur") shadowBlurWrites += 1;
        target[String(property)] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const renderer = new MetaRenderer(context, viewport);
    renderer.render("menu", talents.save.defaultValue);
    renderer.render("talents", talents.save.defaultValue);
    expect(shadowBlurWrites).toBe(0);
  });
});
