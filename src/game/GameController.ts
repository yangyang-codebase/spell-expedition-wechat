import { game, talents, waves } from "../config";
import {
  decodeSaveCode,
  encodeSaveCode,
  MetaProgression,
  nextCycleValue,
  type SaveCodeError,
} from "../core/meta";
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
import {
  MetaInputController,
  MetaRenderer,
  type MetaAction,
  type MetaLayout,
  type MetaSettingsState,
  type MetaView,
} from "../renderer/meta";
import { UiInputController } from "../renderer/ui/UiInputController";
import type { UiLayout, UiPoint, UiViewport } from "../renderer/ui/UiLayout";
import { UiRenderer } from "../renderer/ui/UiRenderer";
import { WorldRenderer } from "../renderer/world/WorldRenderer";

const ZERO_MOVEMENT: UiPoint = Object.freeze({ x: 0, y: 0 });
const SAVE_CODE_ERROR_MESSAGES: Readonly<Record<SaveCodeError, string>> = {
  empty: "没有输入存档码。",
  too_long: "存档码过长，请只粘贴一段存档码。",
  format: "存档码格式不对，应以 BR2- 开头。",
  checksum: "存档码校验失败，可能没有复制完整。",
  payload: "存档码里的数据无法识别。",
};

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
  private attributesModalOpen = false;
  private attributesPeekActive = false;
  private attributesReturnToPause = false;
  private lastFrameTimestampMs = Number.NEGATIVE_INFINITY;
  private lastHitCueAtMs = Number.NEGATIVE_INFINITY;
  private lastVibrationAtMs = Number.NEGATIVE_INFINITY;
  private lastBossSkillCueAtMs = Number.NEGATIVE_INFINITY;
  private consecutiveFrameErrors = 0;
  private loggedFrameErrors = 0;
  private settingsState: MetaSettingsState = {};
  private metaTimeSeconds = 0;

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
    this.applyPresentationSettings();
    this.syncInputLayout(this.latestSnapshot);
    this.syncMetaLayout();
    this.syncComplianceLayout();

    this.unsubscribePointer = platform.onPointerEvent((event) => {
      if (this.hidden) return;
      if (event.type === "down") this.audio.unlock(this.meta.save.settings.sfx);
      if (this.complianceState.panel) {
        this.handleComplianceAction(this.complianceInput.handle(event));
      } else if (this.view !== "battle") {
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
    return this.metaRenderer.getLayout(this.metaView, this.meta.save, this.settingsState);
  }

  get settingsStatus(): MetaSettingsState {
    return this.settingsState;
  }

  private get metaView(): MetaView {
    return this.view === "battle" ? "menu" : this.view;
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
    try {
      this.runFrame(timestamp);
      this.consecutiveFrameErrors = 0;
    } catch (error) {
      this.handleFrameError(error);
    }
    if (this.running) {
      this.animationFrameId = this.platform.requestAnimationFrame(this.renderFrame);
    }
  };

  private runFrame(timestamp: number): void {
    const deltaSeconds = this.getFrameDelta(timestamp);
    this.lastFrameTimestampMs = timestamp;
    this.refreshScreenInfo();

    if (!this.hidden) this.metaTimeSeconds += Math.min(deltaSeconds, waves.simulation.maxFrameDeltaSeconds);
    if (this.view !== "battle") {
      this.syncMetaLayout();
      this.metaRenderer.render(this.view, this.meta.save, this.settingsState, this.metaTimeSeconds);
      if (this.complianceState.panel) this.complianceRenderer.render(this.complianceState.panel);
      return;
    }

    this.advanceBattle(deltaSeconds);
  }

  /** Keeps the loop alive after a frame error; repeated battle errors end the run without settlement. */
  private handleFrameError(error: unknown): void {
    this.consecutiveFrameErrors += 1;
    const guard = game.presentation.runtimeGuard;
    if (this.loggedFrameErrors < guard.maxLoggedErrors) {
      this.loggedFrameErrors += 1;
      console.error("黑色肉鸽帧循环异常", error);
    }
    if (this.view === "battle" && this.consecutiveFrameErrors >= guard.maxConsecutiveFrameErrors) {
      this.consecutiveFrameErrors = 0;
      this.returnToMenu();
    }
  }

  private advanceBattle(deltaSeconds: number): void {
    const beforeAdvance = this.latestSnapshot;
    const hasJoystick = this.uiInput.joystick !== undefined;
    const movement = beforeAdvance.pendingModal || this.hidden
      ? ZERO_MOVEMENT
      : hasJoystick
        ? this.uiInput.movement
        : this.keyboardMovement;
    this.battle.setMovementDirection(movement.x, movement.y);
    const advancing = !this.hidden && beforeAdvance.outcome === "running" && !beforeAdvance.pendingModal;
    if (advancing) {
      this.battle.advance(deltaSeconds);
    }

    const snapshot = this.battle.getSnapshot({ interpolate: true });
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
    const animationSeconds = advancing && !snapshot.pendingModal
      ? Math.min(deltaSeconds, waves.simulation.maxFrameDeltaSeconds)
      : 0;
    this.worldRenderer.render(snapshot, animationSeconds);
    this.uiRenderer.render(snapshot, this.uiInput, {
      killCount: snapshot.killCount ?? 0,
      timeSeconds: this.metaTimeSeconds,
    });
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
    const canShowPeek = this.view === "battle" && !this.hidden && snapshot.outcome === "running" &&
      !snapshot.pendingModal && !snapshot.result;
    if (this.attributesPeekActive && !canShowPeek) this.attributesPeekActive = false;
    const attributesMode = this.attributesModalOpen
      ? "modal"
      : this.attributesPeekActive ? "peek" : undefined;
    this.uiRenderer.setAttributesOpen(attributesMode !== undefined, attributesMode ?? "modal");
    const layout = this.uiRenderer.getLayout(snapshot);
    this.uiInput.setLayout(layout);
    return layout;
  }

  private syncMetaLayout(): void {
    this.metaInput.setLayout(this.metaRenderer.getLayout(this.metaView, this.meta.save, this.settingsState));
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
      case "open_attributes":
        this.openAttributes();
        return;
      case "close_attributes":
        this.closeAttributes();
        return;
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
      case "open_settings":
        this.view = "settings";
        this.settingsState = {};
        this.metaInput.reset();
        this.syncMetaLayout();
        break;
      case "cycle_setting": {
        const current = this.meta.save.settings[action.setting];
        this.meta.updateSetting(action.setting, nextCycleValue(action.setting, current));
        this.applyPresentationSettings();
        this.syncMetaLayout();
        break;
      }
      case "export_save_code":
        this.exportSaveCode();
        break;
      case "import_save_code":
        this.importSaveCode();
        break;
      case "confirm_import": {
        const pending = this.settingsState.pendingImport;
        if (pending) this.meta.replaceProgress(pending.incoming);
        this.settingsState = { statusMessage: pending ? "存档已导入。" : "没有待导入的存档码。" };
        this.syncMetaLayout();
        break;
      }
      case "cancel_import":
        this.settingsState = { statusMessage: "已取消导入，当前进度未改变。" };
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
        this.settingsState = {};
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
        this.applyPresentationSettings();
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
    if (event.type === "attributes_peek") {
      if (event.active) {
        const snapshot = this.battle.getSnapshot();
        if (!this.attributesModalOpen && snapshot.outcome === "running" &&
            !snapshot.pendingModal && !snapshot.result) {
          this.attributesPeekActive = true;
          this.syncInputLayout(snapshot);
        }
      } else if (this.attributesPeekActive) {
        this.attributesPeekActive = false;
        this.syncInputLayout(this.battle.getSnapshot());
      }
      return;
    }
    if (this.attributesModalOpen) return;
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
    this.syncInputLayout(this.latestSnapshot);
  }

  private openAttributes(): void {
    if (this.view !== "battle" || this.hidden || this.attributesModalOpen) return;
    const snapshot = this.battle.getSnapshot();
    const returnToPause = snapshot.pendingModal?.type === "pause";
    if (!returnToPause) {
      if (snapshot.outcome !== "running" || snapshot.pendingModal) return;
      this.battle.pause();
    }
    this.attributesPeekActive = false;
    this.attributesReturnToPause = returnToPause;
    this.attributesModalOpen = true;
    this.keyboardMovement = ZERO_MOVEMENT;
    this.latestSnapshot = this.battle.getSnapshot();
    this.syncInputLayout(this.latestSnapshot);
  }

  private closeAttributes(): void {
    if (!this.attributesModalOpen) return;
    this.attributesModalOpen = false;
    this.latestSnapshot = this.battle.getSnapshot();
    if (!this.attributesReturnToPause && this.latestSnapshot.pendingModal?.type === "pause") {
      this.battle.resume();
    }
    this.attributesReturnToPause = false;
    this.latestSnapshot = this.battle.getSnapshot();
    this.syncInputLayout(this.latestSnapshot);
  }

  private handleHide(): void {
    this.hidden = true;
    this.previousFrameTimestamp = undefined;
    this.keyboardMovement = ZERO_MOVEMENT;
    this.attributesPeekActive = false;
    this.uiInput.reset();
    this.metaInput.reset();
    this.complianceInput.reset();
    this.audio.suspend();
    if (this.view === "battle" && this.battle.currentOutcome === "running") this.battle.pause();
    this.latestSnapshot = this.battle.getSnapshot();
    this.syncInputLayout(this.latestSnapshot);
  }

  private handleShow(): void {
    this.hidden = false;
    this.previousFrameTimestamp = undefined;
  }

  /** Pushes quality, screen shake, damage numbers, and joystick mode to the platform and renderers. */
  private applyPresentationSettings(): void {
    const settings = this.meta.save.settings;
    const preset = game.presentation.quality[settings.quality];
    try {
      this.platform.setMaxDevicePixelRatio?.(preset.maxDevicePixelRatio);
    } catch {
      // A platform that cannot resize keeps its current pixel ratio.
    }
    this.worldRenderer?.setPresentation({
      screenShake: settings.screenShake,
      damageNumbers: settings.damageNumbers,
      particleBudget: preset.particleBudget,
      ambientParticles: preset.ambientParticles,
    });
    this.uiInput.setJoystickMode(settings.joystickMode);
  }

  private exportSaveCode(): void {
    const code = encodeSaveCode(this.meta.progress);
    this.settingsState = { statusMessage: "正在复制存档码…" };
    const copy = this.platform.copyText;
    const fallback = (): void => {
      this.settingsState = { statusMessage: "无法写入剪贴板，请手动抄下存档码：", exportedCode: code };
      this.syncMetaLayout();
    };
    if (!copy) {
      fallback();
      return;
    }
    copy.call(this.platform, code).then((copied) => {
      if (!copied) {
        fallback();
        return;
      }
      this.settingsState = { statusMessage: "存档码已复制到剪贴板。" };
      this.syncMetaLayout();
    }, fallback);
  }

  private importSaveCode(): void {
    const request = this.platform.requestTextInput;
    if (!request) {
      this.settingsState = { statusMessage: "当前环境不支持输入存档码。" };
      this.syncMetaLayout();
      return;
    }
    request.call(this.platform, { title: "粘贴存档码", maxLength: talents.saveCode.maxLength }).then((text) => {
      if (text === null) {
        this.settingsState = { statusMessage: "已取消导入，当前进度未改变。" };
      } else {
        const decoded = decodeSaveCode(text);
        this.settingsState = decoded.ok
          ? { pendingImport: { current: this.meta.progress, incoming: decoded.progress } }
          : { statusMessage: SAVE_CODE_ERROR_MESSAGES[decoded.error] };
      }
      this.metaInput.reset();
      this.syncMetaLayout();
    }, () => {
      this.settingsState = { statusMessage: "无法打开输入框，请重试。" };
      this.syncMetaLayout();
    });
  }

  private createBattle(): BattleEngine {
    const battle = new BattleEngine({
      seed: this.fixedSeed ?? this.nextRunSeed++,
      talentLevels: this.meta.save.talents,
      numericGuard: "report",
      onNumericFault: (description) => {
        if (this.loggedFrameErrors < game.presentation.runtimeGuard.maxLoggedErrors) {
          this.loggedFrameErrors += 1;
          console.warn("黑色肉鸽战斗数值已修复", description);
        }
      },
    });
    this.activeRunId = this.nextRunId++;
    const logicalViewport = toLogicalViewport(this.screenInfo);
    battle.setViewportSize(logicalViewport.width, logicalViewport.height);
    return battle;
  }

  private startBattle(): void {
    this.resetAttributePanelState();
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
    this.resetAttributePanelState();
    this.view = "menu";
    this.uiInput.reset();
    this.metaInput.reset();
    this.keyboardMovement = ZERO_MOVEMENT;
    this.previousFrameTimestamp = undefined;
    this.syncInputLayout(this.latestSnapshot);
    this.syncMetaLayout();
  }

  private resetAttributePanelState(): void {
    this.attributesModalOpen = false;
    this.attributesPeekActive = false;
    this.attributesReturnToPause = false;
    this.uiRenderer.setAttributesOpen(false);
  }

  private observeBattleEffects(previous: BattleSnapshot, current: BattleSnapshot): void {
    const settings = this.meta.save.settings;
    const expectedHpAfterMaxHpChange = previous.player.maxHp !== current.player.maxHp
      ? Math.ceil(previous.player.currentHp / previous.player.maxHp * current.player.maxHp)
      : previous.player.currentHp;
    if (current.player.currentHp < expectedHpAfterMaxHpChange) {
      const minimumIntervalMs = game.presentation.feedback.playerHitCueMinIntervalSec * 1000;
      if (this.lastFrameTimestampMs - this.lastHitCueAtMs >= minimumIntervalMs) {
        this.lastHitCueAtMs = this.lastFrameTimestampMs;
        this.audio.play("player_hit", settings.sfx);
        if (settings.vibrate) this.vibrate("heavy");
      }
    }
    const previousWarning = previous.enemies.some((enemy) => enemy.bossWarning !== undefined);
    const currentWarning = current.enemies.some((enemy) => enemy.bossWarning !== undefined);
    if (!previousWarning && currentWarning) this.audio.play("boss_warning", settings.sfx);
    const previousBoss = previous.enemies.find((enemy) => enemy.boss)?.boss;
    const currentBoss = current.enemies.find((enemy) => enemy.boss)?.boss;
    if (currentBoss?.phase === 2 && previousBoss?.phase === 1) {
      this.audio.play("boss_phase", settings.sfx);
      if (settings.vibrate) this.vibrate("heavy");
    }
    if (currentBoss?.charge?.state === "windup" && previousBoss?.charge === undefined) {
      this.audio.play("boss_warning", settings.sfx);
    }

    const previousHazards = new Map((previous.bossHazards ?? []).map((hazard) => [hazard.id, hazard]));
    for (const hazard of current.bossHazards ?? []) {
      const prior = previousHazards.get(hazard.id);
      if (!prior && hazard.phase === "warning") {
        const minimumIntervalMs = waves.boss.skills.cueMinIntervalSec * 1000;
        if (this.lastFrameTimestampMs - this.lastBossSkillCueAtMs < minimumIntervalMs) continue;
        this.lastBossSkillCueAtMs = this.lastFrameTimestampMs;
        const cue = hazard.kind === "fissure" ? "boss_fissure"
          : hazard.kind === "meteor" ? "boss_meteor" : "boss_collapse";
        this.audio.play(cue, settings.sfx);
      } else if (prior?.phase === "warning" && hazard.phase === "impact") {
        this.audio.play("explosion", settings.sfx);
      }
    }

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
    const minimumIntervalMs = game.presentation.feedback.vibrationMinIntervalSec * 1000;
    if (this.lastFrameTimestampMs - this.lastVibrationAtMs < minimumIntervalMs) return;
    this.lastVibrationAtMs = this.lastFrameTimestampMs;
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
    ...(screen.safeAreaInsets && { safeAreaInsets: screen.safeAreaInsets }),
  };
}

function sameScreenInfo(first: ScreenInfo, second: ScreenInfo): boolean {
  const firstMenu = first.menuButtonRect;
  const secondMenu = second.menuButtonRect;
  const firstInsets = first.safeAreaInsets;
  const secondInsets = second.safeAreaInsets;
  return first.width === second.width && first.height === second.height && first.dpr === second.dpr &&
    first.safeAreaTop === second.safeAreaTop &&
    firstInsets?.left === secondInsets?.left && firstInsets?.right === secondInsets?.right &&
    firstInsets?.bottom === secondInsets?.bottom &&
    firstMenu?.x === secondMenu?.x && firstMenu?.y === secondMenu?.y &&
    firstMenu?.width === secondMenu?.width && firstMenu?.height === secondMenu?.height;
}
