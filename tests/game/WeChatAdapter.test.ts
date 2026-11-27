import { describe, expect, it } from "vitest";
import { WeChatAdapter } from "../../src/platform/WeChatAdapter";
import type { UiPointerEvent } from "../../src/platform/IPlatformAdapter";
import type { AudioContextPort } from "../../src/platform/audio";
import { createCanvasSurface, createRenderContext } from "./testSupport";

describe("WeChatAdapter touch input", () => {
  it("maps each changed touch and unregisters listeners", () => {
    const context = createRenderContext().context;
    type TouchEventData = { readonly changedTouches?: readonly {
      readonly identifier?: number;
      readonly clientX?: number;
      readonly clientY?: number;
    }[] };
    const touchHandlers: Partial<Record<"start" | "move" | "end" | "cancel", (event: TouchEventData) => void>> = {};
    const adapter = new WeChatAdapter({
      createCanvas: () => createCanvasSurface(context),
      getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2 }),
      onTouchStart: (listener) => { touchHandlers.start = listener; },
      onTouchMove: (listener) => { touchHandlers.move = listener; },
      onTouchEnd: (listener) => { touchHandlers.end = listener; },
      onTouchCancel: (listener) => { touchHandlers.cancel = listener; },
    });
    expect(adapter.createAudioContext()).toBeNull();
    const events: UiPointerEvent[] = [];
    const unsubscribe = adapter.onPointerEvent((event) => events.push(event));
    const dispatch = (type: "start" | "move" | "end" | "cancel", event: TouchEventData): void => {
      const handler = touchHandlers[type];
      if (!handler) throw new Error(`WeChat ${type} listener was not registered`);
      handler(event);
    };

    dispatch("start", { changedTouches: [
      { identifier: 7, clientX: 34, clientY: 82 },
      { identifier: 8, clientX: 290, clientY: 612 },
    ] });
    dispatch("move", { changedTouches: [{ identifier: 8, clientX: 298, clientY: 620 }] });
    dispatch("end", { changedTouches: [{ identifier: 7, clientX: 40, clientY: 90 }] });
    dispatch("cancel", { changedTouches: [{ identifier: 8, clientX: 300, clientY: 622 }] });
    expect(events).toEqual([
      { type: "down", pointerId: 7, x: 34, y: 82 },
      { type: "down", pointerId: 8, x: 290, y: 612 },
      { type: "move", pointerId: 8, x: 298, y: 620 },
      { type: "up", pointerId: 7, x: 40, y: 90 },
      { type: "cancel", pointerId: 8, x: 300, y: 622 },
    ]);

    unsubscribe();
    dispatch("start", { changedTouches: [{ identifier: 7, clientX: 40, clientY: 90 }] });
    expect(events).toHaveLength(5);
  });
});

describe("WeChatAdapter audio capability", () => {
  it("uses createWebAudioContext when available and silently returns null otherwise", () => {
    const context = {} as AudioContextPort;
    const withAudio = new WeChatAdapter({
      createCanvas: () => createCanvasSurface(createRenderContext().context),
      createWebAudioContext: () => context,
    });
    const withoutAudio = new WeChatAdapter({
      createCanvas: () => createCanvasSurface(createRenderContext().context),
    });
    expect(withAudio.createAudioContext()).toBe(context);
    expect(withoutAudio.createAudioContext()).toBeNull();
  });
});
