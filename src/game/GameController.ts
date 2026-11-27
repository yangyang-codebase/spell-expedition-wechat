import { waves } from "../config";
import { MetaProgression } from "../core/meta";
import { BattleEngine, type BattleSnapshot } from "../core/battle";
import type { SkillId } from "../core/skills";
import { AudioSynthesizer } from "../platform/audio/AudioSynthesizer";
import { PlatformSaveStorage } from "../platform/storage/PlatformSaveStorage";
import type {
  DebugInputEvent,
  IPlatformAdapter,
  ScreenInfo,
} from "../platform/IPlatformAdapter";
import {
  ComplianceInputController,
  ComplianceRenderer,
  ComplianceState,
  type ComplianceLayout,
} from "../renderer/compliance";
import { MetaInputController, MetaRenderer, type MetaAction, type MetaLayout, type MetaView } from "../renderer/meta";
import { UiInputController } from "../renderer/ui/UiInputController";
import type { UiLayout, UiPoint, UiViewport } from "../renderer/ui/UiLayout";
import { UiRenderer } from "../renderer/ui/UiRenderer";
import { WorldRenderer } from "../renderer/world/WorldRenderer";

const ZERO_MOVEMENT: UiPoint = Object.freeze({ x: 0, y: 0 });

type GameView = MetaView | "battle";

export interface GameControllerOptions {
  readonly seed?: number;
}

export class GameController {
  private battle: BattleEngine;
  private readonly worldRenderer: WorldRenderer;
  private readonly uiRenderer: UiRenderer;
  private readonly metaRenderer: MetaRenderer;
  private readonly complianceState: ComplianceState;
  private readonly complianceRenderer: ComplianceRenderer;
  private readonly complianceInput = new ComplianceInputController();
  private readonly meta: MetaProgression;
  private readonly metaInput = new MetaInputController();
  private readonly audio: AudioSynthesizer;
  private readonly uiInput = new UiInputController();
  private readonly fixedSeed: number | undefined;
  private nextRunSeed = Date.now();
  private nextRunId = 1;
  private activeRunId = 0;
  private settlementHandledRunId: number | undefined;
  private view: GameView = "menu";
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
    this.meta = new MetaProgression(new PlatformSaveStorage(platform));
    this.complianceState = new ComplianceState(platform);
    this.audio = new AudioSynthesizer(() => platform.createAudioContext());
    this.battle = this.createBattle();
    this.latestSnapshot = this.battle.getSnapshot();
    const context = platform.getContext();
    this.worldRenderer = new WorldRenderer(context, {
      viewportWidthPx: this.screenInfo.width,
      viewportHeightPx: this.screenInfo.height,
      devicePixelRatio: this.screenInfo.dpr,
      createOffscreenCanvas: (width, height) => platform.createOffscreenCanvas(width, height),
    });
    const viewport = toUiViewport(this.screenInfo);
    this.uiRenderer = new UiRenderer(context, viewport);
    this.metaRenderer = new MetaRenderer(context, viewport);
    this.complianceRenderer = new ComplianceRenderer(context, viewport);
    this.syncInputLayout(this.latestSnapshot);
    this.syncMetaLayout();
    this.syncComplianceLayout();

    this.unsubscribePointer = platform.onPointerEvent((event) => {
      if (this.hidden) return;
      if (event.type === "down") this.audio.unlock(this.meta.save.settings.sfx);
      if (this.complianceState.panel) {
        this.handleComplianceAction(this.complianceInput.handle(event));
      } else if (this.view === "menu" || this.view === "talents") {
        this.handleMetaAction(this.metaInput.handle(event));
      } else {
        this.handleAction(this.uiInput.handle(event));
      }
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

  get metaLayout(): MetaLayout {
    return this.metaRenderer.getLayout(this.view === "talents" ? "talents" : "menu", this.meta.save);
  }

  get currentView(): GameView {
    return this.view;
  }

  get saveData() {
    return this.meta.save;
  }

  get compliancePanel(): string | undefined {
    return this.complianceState.panel;
  }

  get complianceLayout(): ComplianceLayout | undefined {
    const panel = this.complianceState.panel;
    return panel ? this.complianceRenderer.getLayout(panel) : undefined;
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
    this.metaInput.reset();
  }

  private readonly renderFrame: FrameRequestCallback = (timestamp) => {
    if (!this.running) return;
    const deltaSeconds = this.getFrameDelta(timestamp);
    this.refreshScreenInfo();

    if (this.view === "menu" || this.view === "talents") {
      this.syncMetaLayout();
      this.metaRenderer.render(this.view, this.meta.save);
      if (this.complianceState.panel) this.complianceRenderer.render(this.complianceState.panel);
      this.animationFrameId = this.platform.requestAnimationFrame(this.renderFrame);
      return;
    }

    this.advanceBattle(deltaSeconds);
    this.animationFrameId = this.platform.requestAnimationFrame(this.renderFrame);
  };

  private advanceBattle(deltaSeconds: number): void {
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
    this.observeBattleEffects(beforeAdvance, snapshot);
    this.recordSettlement(snapshot);
    const layout = this.syncInputLayout(snapshot);
    this.worldRenderer.resize(
      this.screenInfo.width,
      this.screenInfo.height,
      this.screenInfo.dpr,
      layout.topInset,
    );
    this.worldRenderer.render(snapshot, Math.max(0, this.battle.elapsed - elapsedBeforeAdvance));
    this.uiRenderer.render(snapshot, this.uiInput, { killCount: snapshot.killCount ?? 0 });
  }

  private getFrameDelta(timestamp: number): number {
    const previous = this.previousFrameTimestamp;
    this.previousFrameTimestamp = timestamp;
    return previous === undefined ? 0 : Math.max(0, (timestamp - previous) / 1000);
  }

  private refreshScreenInfo(): void {
    const next = this.platform.getScreenInfo();
    if (!sameScreenInfo(this.screenInfo, next)) {
      this.screenInfo = next;
      const viewport = toUiViewport(next);
      this.uiRenderer.resize(viewport);
      this.metaRenderer.resize(viewport);
      this.complianceRenderer.resize(viewport);
      const logicalViewport = toLogicalViewport(next);
      this.battle.setViewportSize(logicalViewport.width, logicalViewport.height);
      this.syncMetaLayout();
      this.syncComplianceLayout();
    }
  }

  private syncInputLayout(snapshot: BattleSnapshot): UiLayout {
    const layout = this.uiRenderer.getLayout(snapshot);
    this.uiInput.setLayout(layout);
    return layout;
  }

  private syncMetaLayout(): void {
    this.metaInput.setLayout(this.metaRenderer.getLayout(
      this.view === "talents" ? "talents" : "menu",
      this.meta.save,
    ));
  }

  private syncComplianceLayout(): void {
    const panel = this.complianceState.panel;
    this.complianceInput.setLayout(panel
      ? this.complianceRenderer.getLayout(panel)
      : undefined);
  }

  private handleAction(action: ReturnType<UiInputController["handle"]>): void {
    if (!action || this.hidden) return;
    const settings = this.meta.save.settings;
    this.audio.play("click", settings.sfx);
    switch (action.type) {
      case "activate_skill":
        if (this.battle.activateSkill(action.skillId as SkillId)) {
          this.audio.play("skill", settings.sfx);
          if (settings.vibrate) this.vibrate("medium");
        }
        break;
      case "select_upgrade_card": {
        const modalType = this.latestSnapshot.pendingModal?.type;
        if (this.battle.chooseCard(action.cardId)) {
          if (modalType === "treasure_choice") {
            this.audio.play("chest", settings.sfx);
            if (settings.vibrate) this.vibrate("medium");
          } else {
            this.audio.play("upgrade", settings.sfx);
          }
        }
        break;
      }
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
        this.startBattle();
        return;
      case "return_menu":
        this.returnToMenu();
        return;
    }
    const previous = this.latestSnapshot;
    this.latestSnapshot = this.battle.getSnapshot();
    this.observeBattleEffects(previous, this.latestSnapshot);
    this.recordSettlement(this.latestSnapshot);
  }

  private handleMetaAction(action: MetaAction | undefined): void {
    if (!action || this.hidden) return;
    const sfxWasEnabled = this.meta.save.settings.sfx;
    this.audio.play("click", sfxWasEnabled);
    switch (action.type) {
      case "start_battle":
        this.startBattle();
        return;
      case "open_talents":
        this.view = "talents";
        this.uiInput.reset();
        this.syncMetaLayout();
        break;
      case "open_age_rating":
        this.complianceState.openAgeRating();
        this.metaInput.reset();
        this.syncComplianceLayout();
        break;
      case "open_privacy":
        this.complianceState.openPrivacy();
        this.metaInput.reset();
        this.syncComplianceLayout();
        break;
      case "return_menu":
        this.view = "menu";
        this.metaInput.reset();
        this.syncMetaLayout();
        break;
      case "upgrade_talent": {
        const purchase = this.meta.purchaseTalent(action.talentId);
        if (purchase.purchased) this.audio.play("upgrade", this.meta.save.settings.sfx);
        this.syncMetaLayout();
        break;
      }
      case "toggle_setting": {
        const current = this.meta.save.settings[action.setting];
        this.meta.updateSetting(action.setting, !current);
        this.syncMetaLayout();
        if (action.setting === "sfx" && !current) {
          this.audio.unlock(true);
          this.audio.play("click", true);
        }
        break;
      }
    }
  }

  private handleComplianceAction(action: "acknowledge_privacy" | "close_compliance" | undefined): void {
    if (!action) return;
    this.audio.play("click", this.meta.save.settings.sfx);
    if (action === "acknowledge_privacy") this.complianceState.acknowledgePrivacy();
    else this.complianceState.closeAgeRating();
    this.syncComplianceLayout();
  }

  private handleDebugInput(event: DebugInputEvent): void {
    if (this.view !== "battle" || this.hidden) return;
    this.audio.unlock(this.meta.save.settings.sfx);
    if (event.type === "movement") {
      this.keyboardMovement = { x: event.x, y: event.y };
      return;
    }
    if (event.type === "activate_skill") {
      const skill = this.battle.getSnapshot().player.skills[event.slot];
      if (skill && this.battle.activateSkill(skill.skillId)) {
        this.audio.play("skill", this.meta.save.settings.sfx);
        if (this.meta.save.settings.vibrate) this.vibrate("medium");
      }
      this.latestSnapshot = this.battle.getSnapshot();
      return;
    }

    const modal = this.battle.getSnapshot().pendingModal;
    if (modal?.type === "pause") this.battle.resume();
    else if (this.battle.currentOutcome === "running") this.battle.pause();
    this.latestSnapshot = this.battle.getSnapshot();
  }

  private handleHide(): void {
    this.hidden = true;
    this.previousFrameTimestamp = undefined;
    this.keyboardMovement = ZERO_MOVEMENT;
    this.uiInput.reset();
    this.metaInput.reset();
    this.complianceInput.reset();
    this.audio.suspend();
    if (this.view === "battle" && this.battle.currentOutcome === "running") this.battle.pause();
    this.latestSnapshot = this.battle.getSnapshot();
  }

  private handleShow(): void {
    this.hidden = false;
    this.previousFrameTimestamp = undefined;
  }

  private createBattle(): BattleEngine {
    const battle = new BattleEngine({
      seed: this.fixedSeed ?? this.nextRunSeed++,
      talentLevels: this.meta.save.talents,
    });
    this.activeRunId = this.nextRunId++;
    const logicalViewport = toLogicalViewport(this.screenInfo);
    battle.setViewportSize(logicalViewport.width, logicalViewport.height);
    return battle;
  }

  private startBattle(): void {
    this.view = "battle";
    this.battle = this.createBattle();
    this.latestSnapshot = this.battle.getSnapshot();
    this.settlementHandledRunId = undefined;
    this.worldRenderer.reset();
    this.uiInput.reset();
    this.metaInput.reset();
    this.keyboardMovement = ZERO_MOVEMENT;
    this.previousFrameTimestamp = undefined;
    this.syncInputLayout(this.latestSnapshot);
    this.syncMetaLayout();
    this.syncComplianceLayout();
  }

  private returnToMenu(): void {
    this.view = "menu";
    this.uiInput.reset();
    this.metaInput.reset();
    this.keyboardMovement = ZERO_MOVEMENT;
    this.previousFrameTimestamp = undefined;
    this.syncMetaLayout();
  }

  private observeBattleEffects(previous: BattleSnapshot, current: BattleSnapshot): void {
    const settings = this.meta.save.settings;
    const expectedHpAfterMaxHpChange = previous.player.maxHp !== current.player.maxHp
      ? Math.ceil(previous.player.currentHp / previous.player.maxHp * current.player.maxHp)
      : previous.player.currentHp;
    if (current.player.currentHp < expectedHpAfterMaxHpChange) {
      this.audio.play("player_hit", settings.sfx);
      if (settings.vibrate) this.vibrate("heavy");
    }
    const previousWarning = previous.enemies.some((enemy) => enemy.bossWarning !== undefined);
    const currentWarning = current.enemies.some((enemy) => enemy.bossWarning !== undefined);
    if (!previousWarning && currentWarning) this.audio.play("boss_warning", settings.sfx);

    const previousAttackIds = new Set(previous.attacks.map(({ id }) => id));
    for (const attack of current.attacks) {
      if (previousAttackIds.has(attack.id)) continue;
      if (attack.kind === "self_destruct") this.audio.play("explosion", settings.sfx);
      else if (attack.weaponId === "w_fireball") this.audio.play("fireball", settings.sfx);
    }
  }

  private recordSettlement(snapshot: BattleSnapshot): void {
    const result = snapshot.result;
    if (!result || this.settlementHandledRunId === this.activeRunId) return;
    this.settlementHandledRunId = this.activeRunId;
    this.meta.settleBattle(this.activeRunId, result);
    const settings = this.meta.save.settings;
    if (result.outcome === "victory") {
      this.audio.play("boss_kill", settings.sfx);
      this.audio.play("victory", settings.sfx);
      if (settings.vibrate) this.vibrate("heavy");
    } else {
      this.audio.play("defeat", settings.sfx);
    }
  }

  private vibrate(type: "heavy" | "medium" | "light"): void {
    try {
      this.platform.vibrateShort(type);
    } catch {
      // Vibration is optional and must not interrupt the game.
    }
  }
}

function toLogicalViewport(screen: ScreenInfo): { readonly width: number; readonly height: number } {
  const scale = screen.height / waves.simulation.viewportHeightPx;
  return {
    width: screen.width / scale,
    height: waves.simulation.viewportHeightPx,
  };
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
