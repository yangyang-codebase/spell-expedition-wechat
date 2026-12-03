import { afterEach, describe, expect, it, vi } from "vitest";
import { WebAdapter } from "../../src/platform/WebAdapter";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WebAdapter keyboard attributes peek", () => {
  it("holds the Tab peek until keyup and releases it on blur or page hide", () => {
    const windowListeners = new Map<string, (event: KeyboardEvent) => void>();
    const documentListeners = new Map<string, (event: Event) => void>();
    const context = { setTransform: vi.fn() };
    const canvas = {
      width: 0,
      height: 0,
      style: {} as Record<string, string>,
      setAttribute: vi.fn(),
      getContext: vi.fn(() => context),
      addEventListener: vi.fn(),
    };
    const documentStub = {
      hidden: false,
      body: { style: {} as Record<string, string>, append: vi.fn() },
      createElement: vi.fn(() => canvas),
      addEventListener: vi.fn((type: string, listener: (event: Event) => void) => {
        documentListeners.set(type, listener);
      }),
    };
    const windowStub = {
      innerWidth: 1200,
      innerHeight: 675,
      devicePixelRatio: 1,
      location: { search: "" },
      addEventListener: vi.fn((type: string, listener: (event: KeyboardEvent) => void) => {
        windowListeners.set(type, listener);
      }),
    };
    vi.stubGlobal("document", documentStub);
    vi.stubGlobal("window", windowStub);
    vi.stubGlobal("PointerEvent", undefined);

    const adapter = new WebAdapter();
    const events: Array<{ readonly type: string; readonly active?: boolean }> = [];
    adapter.onDebugInput((event) => events.push(event));
    const keyDown = (repeat = false) => {
      const preventDefault = vi.fn();
      windowListeners.get("keydown")!({ key: "Tab", repeat, preventDefault } as unknown as KeyboardEvent);
      return preventDefault;
    };
    const keyUp = () => {
      const preventDefault = vi.fn();
      windowListeners.get("keyup")!({ key: "Tab", repeat: false, preventDefault } as unknown as KeyboardEvent);
      return preventDefault;
    };

    expect(keyDown()).toHaveBeenCalledOnce();
    expect(keyDown(true)).toHaveBeenCalledOnce();
    expect(events).toEqual([{ type: "attributes_peek", active: true }]);
    expect(keyUp()).toHaveBeenCalledOnce();
    expect(events).toEqual([
      { type: "attributes_peek", active: true },
      { type: "attributes_peek", active: false },
    ]);

    keyDown();
    windowListeners.get("blur")!({} as KeyboardEvent);
    keyDown();
    documentStub.hidden = true;
    documentListeners.get("visibilitychange")!({} as Event);
    expect(events.map(({ active }) => active)).toEqual([true, false, true, false, true, false]);
  });
});
