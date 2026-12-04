import { describe, expect, it } from "vitest";
import { talents } from "../../../src/config";
import { createDefaultSave } from "../../../src/core/meta";
import { MetaInputController } from "../../../src/renderer/meta/MetaInputController";
import { calculateMetaLayout } from "../../../src/renderer/meta/MetaLayout";
import { MetaRenderer } from "../../../src/renderer/meta/MetaRenderer";
import type { UiViewport } from "../../../src/renderer/ui/UiLayout";
import { createMockContext } from "../ui/testSupport";

const viewport: UiViewport = {
  width: 667,
  height: 375,
  dpr: 2,
  safeAreaTop: 20,
  menuButtonRect: { x: 550, y: 8, width: 105, height: 32 },
};

describe("MetaRenderer layout and input", () => {
  it("keeps the title, menu controls, talent rows, and back button inside the safe screen", () => {
    const save = createDefaultSave();
    const menu = calculateMetaLayout("menu", viewport, save);
    const talentPage = calculateMetaLayout("talents", viewport, save);
    const capsuleBottom = viewport.menuButtonRect!.y + viewport.menuButtonRect!.height;

    expect(menu.titleY).toBeGreaterThan(capsuleBottom);
    expect(menu.buttons.filter(({ action }) => action.type !== "open_age_rating")
      .every(({ rect }) => rect.y > capsuleBottom && rect.y + rect.height <= menu.height)).toBe(true);
    expect(menu.ageBadge).toBeDefined();
    expect(rectanglesOverlap(menu.ageBadge!, viewport.menuButtonRect!)).toBe(false);
    expect(menu.healthNotice).toBeDefined();
    expect(menu.buttons.filter(({ action }) => action.type !== "open_age_rating")
      .every(({ rect }) => !rectanglesOverlap(rect, menu.healthNotice!))).toBe(true);
    const talentButton = menu.buttons.find(({ action }) => action.type === "open_talents")!;
    const settingsButton = menu.buttons.find(({ action }) => action.type === "open_settings")!;
    expect(settingsButton.rect.y - (talentButton.rect.y + talentButton.rect.height)).toBe(12);
    expect(menu.buttons.some(({ action }) => action.type === "toggle_setting")).toBe(false);
    expect(menu.healthNotice!.y + menu.healthNotice!.height).toBeLessThanOrEqual(menu.height);
    expect(talentPage.talentRows).toHaveLength(6);
    expect(talentPage.talentRows.every(({ rect }) =>
      rect.y >= capsuleBottom && rect.y + rect.height <= talentPage.height)).toBe(true);
    expect(talentPage.talentRows[5]!.rect.y).toBe(talentPage.talentRows[3]!.rect.y);
    expect(talentPage.talentRows[5]!.rect.x).toBeGreaterThan(talentPage.talentRows[4]!.rect.x);
    const back = talentPage.buttons.at(-1)!;
    expect(back.rect.y + back.rect.height).toBeLessThanOrEqual(talentPage.height);
  });

  it("keeps landscape menu and talent controls clear of the capsule at both target sizes", () => {
    for (const size of [
      { width: 667, height: 375 },
      { width: 844, height: 390 },
    ]) {
      const nextViewport: UiViewport = {
        ...viewport,
        ...size,
        menuButtonRect: { x: size.width - 108, y: 12, width: 96, height: 32 },
        ...(size.width > 667 && { safeAreaInsets: { left: 47, right: 47, bottom: 21 } }),
      };
      const capsule = {
        x: nextViewport.menuButtonRect!.x,
        y: nextViewport.menuButtonRect!.y,
        width: nextViewport.menuButtonRect!.width,
        height: nextViewport.menuButtonRect!.height,
      };
      const menu = calculateMetaLayout("menu", nextViewport, createDefaultSave());
      const talentPage = calculateMetaLayout("talents", nextViewport, createDefaultSave());
      const capsuleLogical = {
        x: capsule.x / menu.scale,
        y: capsule.y / menu.scale,
        width: capsule.width / menu.scale,
        height: capsule.height / menu.scale,
      };
      expect(rectanglesOverlap(menu.ageBadge!, capsuleLogical)).toBe(false);
      expect(menu.buttons.every(({ rect }) =>
        rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= menu.width && rect.y + rect.height <= menu.height &&
        !rectanglesOverlap(rect, capsuleLogical),
      )).toBe(true);
      expect(menu.healthNotice!.y + menu.healthNotice!.height).toBeLessThanOrEqual(menu.height);
      expect(talentPage.talentRows.every(({ rect }) =>
        rect.x + 0.01 >= (nextViewport.safeAreaInsets?.left ?? 0) / talentPage.scale &&
        rect.x + rect.width <= talentPage.width - (nextViewport.safeAreaInsets?.right ?? 0) / talentPage.scale + 0.01 &&
        rect.y >= 0 && rect.y + rect.height <= talentPage.height - (nextViewport.safeAreaInsets?.bottom ?? 0) / talentPage.scale,
      )).toBe(true);
      expect(talentPage.talentRows).toHaveLength(6);
      expect(talentPage.buttons.every(({ rect }) =>
        rect.y >= 0 && rect.y + rect.height <= talentPage.height,
      )).toBe(true);
    }
  });

  it("routes enabled menu and talent actions, blocking unaffordable upgrades", () => {
    const input = new MetaInputController();
    const save = { ...createDefaultSave(), gold: 50 };
    const layout = calculateMetaLayout("talents", viewport, save);
    input.setLayout(layout);
    const firstButton = layout.buttons[0]!;
    const x = (firstButton.rect.x + firstButton.rect.width / 2) * layout.scale;
    const y = (firstButton.rect.y + firstButton.rect.height / 2) * layout.scale;
    input.handle({ type: "down", pointerId: 1, x, y });
    expect(input.handle({ type: "up", pointerId: 1, x, y })).toEqual({ type: "upgrade_talent", talentId: "t_hp" });

    const poorLayout = calculateMetaLayout("talents", viewport, createDefaultSave());
    input.setLayout(poorLayout);
    const unaffordable = poorLayout.buttons[0]!;
    const poorX = (unaffordable.rect.x + unaffordable.rect.width / 2) * poorLayout.scale;
    const poorY = (unaffordable.rect.y + unaffordable.rect.height / 2) * poorLayout.scale;
    input.handle({ type: "down", pointerId: 2, x: poorX, y: poorY });
    expect(input.handle({ type: "up", pointerId: 2, x: poorX, y: poorY })).toBeUndefined();

    const wealthyLayout = calculateMetaLayout("talents", viewport, {
      ...createDefaultSave(),
      gold: talents.upgradeCostGoldPerLevel[0]!,
    });
    input.setLayout(wealthyLayout);
    const lifestealButton = wealthyLayout.buttons.find(({ action }) =>
      action.type === "upgrade_talent" && action.talentId === "t_lifesteal",
    )!;
    const lifestealX = (lifestealButton.rect.x + lifestealButton.rect.width / 2) * wealthyLayout.scale;
    const lifestealY = (lifestealButton.rect.y + lifestealButton.rect.height / 2) * wealthyLayout.scale;
    input.handle({ type: "down", pointerId: 3, x: lifestealX, y: lifestealY });
    expect(input.handle({ type: "up", pointerId: 3, x: lifestealX, y: lifestealY }))
      .toEqual({ type: "upgrade_talent", talentId: "t_lifesteal" });
  });

  it("draws meta screens without writing shadowBlur", () => {
    const labels: string[] = [];
    const main = createMockContext((method, args) => {
      if (method === "fillText") labels.push(String(args[0]));
    });
    const renderer = new MetaRenderer(main.context, viewport);
    renderer.render("menu", createDefaultSave());
    renderer.render("talents", createDefaultSave());
    renderer.render("settings", createDefaultSave(), { statusMessage: "存档码已复制到剪贴板。" });
    renderer.render("settings", createDefaultSave(), {
      pendingImport: {
        current: { gold: 0, talents: createDefaultSave().talents, bestSurvivalSec: 0, totalClears: 0 },
        incoming: { gold: 500, talents: { t_hp: 2, t_atk: 1, t_spd: 0, t_pickup: 0, t_luck: 0, t_lifesteal: 0 }, bestSurvivalSec: 300, totalClears: 1 },
      },
    });

    const lifestealSave = {
      ...createDefaultSave(),
      talents: { ...createDefaultSave().talents, t_lifesteal: 5 },
    };
    const wideViewport: UiViewport = {
      ...viewport,
      width: 844,
      height: 390,
      safeAreaTop: 0,
      menuButtonRect: { x: 844 - 47 - 96, y: 10, width: 87, height: 32 },
      safeAreaInsets: { left: 47, right: 47, bottom: 21 },
    };
    renderer.resize(wideViewport);
    const wideLayout = renderer.render("talents", lifestealSave);

    expect(wideLayout.talentRows).toHaveLength(6);
    expect(labels).toContain("鲜血汲取");
    expect(labels).toContain("累计 +0.8%");
    expect(main.shadowBlurWrites).toBe(0);
  });
});

function rectanglesOverlap(
  first: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  second: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): boolean {
  return first.x < second.x + second.width && first.x + first.width > second.x &&
    first.y < second.y + second.height && first.y + first.height > second.y;
}
