import { waves } from "../config";
import { BattleEngine, type BattleSnapshot } from "../core/battle";
import type { SkillId } from "../core/skills";
import type {
  DebugInputEvent,
  IPlatformAdapter,
  ScreenInfo,
} from "../platform/IPlatformAdapter";
import { UiInputController } from "../renderer/ui/UiInputController";
import type { UiLayout, UiPoint, UiViewport } from "../renderer/ui/UiLayout";
import { UiRenderer } from "../renderer/ui/UiRenderer";
import { WorldRenderer } from "../renderer/world/WorldRenderer";

const ZERO_MOVEMENT: UiPoint = Object.freeze({ x: 0, y: 0 });

export interface GameControllerOptions {
  readonly seed?: number;
}

export class GameController {
  private battle: BattleEngine;
  private readonly worldRenderer: WorldRenderer;
  private readonly uiRenderer: UiRenderer;
  private readonly uiInput = new UiInputController();
  private readonly fixedSeed: number | undefined;
  private nextRunSeed = Date.now();
  private readonly unsubscribePointer: () => void;
  private readonly unsubscribeDebugInput: () => void;
  private readonly unsubscribeHide: () => void;
  private readonly unsubscribeShow: () => void;
  private screenInfo: ScreenInfo;
  private latestSnapshot: BattleSnapshot;
  private keyboardMovement: UiPoint = ZERO_MOVEMENT;
  private previousFrameTimestamp: number | undefined;
  private animationFrameId: number | undefined;
  private running = false;
  private hidden = false;

  constructor(
    private readonly platform: IPlatformAdapter,
    options: GameControllerOptions = {},
  ) {
    this.fixedSeed = options.seed;
    this.screenInfo = platform.getScreenInfo();
    this.battle = this.createBattle();
    this.latestSnapshot = this.battle.getSnapshot();
    const context = platform.getContext();
    this.worldRenderer = new WorldRenderer(context, {
      viewportWidthPx: this.screenInfo.width,
      viewportHeightPx: this.screenInfo.height,
      devicePixelRatio: this.screenInfo.dpr,
      createOffscreenCanvas: (width, height) => platform.createOffscreenCanvas(width, height),
    });
    this.uiRenderer = new UiRenderer(context, toUiViewport(this.screenInfo));
    this.syncInputLayout(this.latestSnapshot);

    this.unsubscribePointer = platform.onPointerEvent((event) => {
      this.handleAction(this.uiInput.handle(event));
    });
    this.unsubscribeDebugInput = platform.onDebugInput((event) => this.handleDebugInput(event));
    this.unsubscribeHide = platform.onHide(() => this.handleHide());
    this.unsubscribeShow = platform.onShow(() => this.handleShow());
  }

  get battleEngine(): BattleEngine {
    return this.battle;
  }

  get snapshot(): BattleSnapshot {
    this.latestSnapshot = this.battle.getSnapshot();
    return this.latestSnapshot;
  }

  get layout(): UiLayout {
    return this.uiRenderer.getLayout(this.battle.getSnapshot());
  }

  get movement(): UiPoint {
    return this.uiInput.movement;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.previousFrameTimestamp = undefined;
    this.animationFrameId = this.platform.requestAnimationFrame(this.renderFrame);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.animationFrameId !== undefined) {
      this.platform.cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = undefined;
    }
  }

  destroy(): void {
    this.stop();
    this.unsubscribePointer();
    this.unsubscribeDebugInput();
    this.unsubscribeHide();
    this.unsubscribeShow();
    this.uiInput.reset();
  }

  private readonly renderFrame: FrameRequestCallback = (timestamp) => {
    if (!this.running) return;
    const deltaSeconds = this.getFrameDelta(timestamp);
    this.refreshScreenInfo();

    const elapsedBeforeAdvance = this.battle.elapsed;
    const beforeAdvance = this.latestSnapshot;
    const hasJoystick = this.uiInput.joystick !== undefined;
    const movement = beforeAdvance.pendingModal || this.hidden
      ? ZERO_MOVEMENT
      : hasJoystick
        ? this.uiInput.movement
        : this.keyboardMovement;
    this.battle.setMovementDirection(movement.x, movement.y);
    if (!this.hidden && beforeAdvance.outcome === "running" && !beforeAdvance.pendingModal) {
      this.battle.advance(deltaSeconds);
    }

    const snapshot = this.battle.getSnapshot();
    this.latestSnapshot = snapshot;
    const layout = this.syncInputLayout(snapshot);
    const taskBottom = layout.task
      ? layout.task.y + layout.task.height
      : layout.hud.y + layout.hud.height;
    this.worldRenderer.resize(
      this.screenInfo.width,
      this.screenInfo.height,
      this.screenInfo.dpr,
      taskBottom,
    );
    this.worldRenderer.render(snapshot, Math.max(0, this.battle.elapsed - elapsedBeforeAdvance));
    this.uiRenderer.render(snapshot, this.uiInput, { killCount: snapshot.killCount ?? 0 });
    this.animationFrameId = this.platform.requestAnimationFrame(this.renderFrame);
  };

  private getFrameDelta(timestamp: number): number {
    const previous = this.previousFrameTimestamp;
    this.previousFrameTimestamp = timestamp;
    return previous === undefined ? 0 : Math.max(0, (timestamp - previous) / 1000);
  }

  private refreshScreenInfo(): void {
    const next = this.platform.getScreenInfo();
    if (!sameScreenInfo(this.screenInfo, next)) {
      this.screenInfo = next;
      this.uiRenderer.resize(toUiViewport(next));
      this.battle.setViewportHeight(logicalHeight(next));
    }
  }

  private syncInputLayout(snapshot: BattleSnapshot): UiLayout {
    const layout = this.uiRenderer.getLayout(snapshot);
    this.uiInput.setLayout(layout);
    return layout;
  }

  private handleAction(action: ReturnType<UiInputController["handle"]>): void {
    if (!action || this.hidden) return;
    switch (action.type) {
      case "activate_skill":
        this.battle.activateSkill(action.skillId as SkillId);
        break;
      case "select_upgrade_card":
        this.battle.chooseCard(action.cardId);
        break;
      case "select_skill":
        this.battle.selectSkill(action.skillId as SkillId);
        break;
      case "pause":
        this.battle.pause();
        break;
      case "resume":
        this.battle.resume();
        break;
      case "restart":
      case "return_menu":
        this.restart();
        return;
    }
    this.latestSnapshot = this.battle.getSnapshot();
  }

  private handleDebugInput(event: DebugInputEvent): void {
    if (event.type === "movement") {
      this.keyboardMovement = { x: event.x, y: event.y };
      return;
    }
    if (event.type === "activate_skill") {
      const skill = this.battle.getSnapshot().player.skills[event.slot];
      if (skill) this.battle.activateSkill(skill.skillId);
      this.latestSnapshot = this.battle.getSnapshot();
      return;
    }

    const modal = this.battle.getSnapshot().pendingModal;
    if (modal?.type === "pause") {
      this.battle.resume();
    } else if (this.battle.currentOutcome === "running") {
      this.battle.pause();
    }
    this.latestSnapshot = this.battle.getSnapshot();
  }

  private handleHide(): void {
    this.hidden = true;
    this.previousFrameTimestamp = undefined;
    this.keyboardMovement = ZERO_MOVEMENT;
    this.uiInput.reset();
    if (this.battle.currentOutcome === "running") this.battle.pause();
    this.latestSnapshot = this.battle.getSnapshot();
  }

  private handleShow(): void {
    this.hidden = false;
    this.previousFrameTimestamp = undefined;
  }

  private createBattle(): BattleEngine {
    const battle = new BattleEngine({ seed: this.fixedSeed ?? this.nextRunSeed++ });
    battle.setViewportHeight(logicalHeight(this.screenInfo));
    return battle;
  }

  private restart(): void {
    this.battle = this.createBattle();
    this.latestSnapshot = this.battle.getSnapshot();
    this.worldRenderer.reset();
    this.uiInput.reset();
    this.keyboardMovement = ZERO_MOVEMENT;
    this.previousFrameTimestamp = undefined;
  }
}

function logicalHeight(screen: ScreenInfo): number {
  return screen.height * waves.simulation.viewportWidthPx / screen.width;
}

function toUiViewport(screen: ScreenInfo): UiViewport {
  return {
    width: screen.width,
    height: screen.height,
    dpr: screen.dpr,
    safeAreaTop: screen.safeAreaTop,
    menuButtonRect: screen.menuButtonRect,
  };
}

function sameScreenInfo(first: ScreenInfo, second: ScreenInfo): boolean {
  const firstMenu = first.menuButtonRect;
  const secondMenu = second.menuButtonRect;
  return first.width === second.width && first.height === second.height && first.dpr === second.dpr &&
    first.safeAreaTop === second.safeAreaTop &&
    firstMenu?.x === secondMenu?.x && firstMenu?.y === secondMenu?.y &&
    firstMenu?.width === secondMenu?.width && firstMenu?.height === secondMenu?.height;
}
