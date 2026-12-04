import { buffs, game, skills, waves, weapons } from "../../config";
import type { BattleModal, BattleSnapshot, BattleWeaponSnapshot } from "../../core/battle";
import type { UpgradeCard } from "../../core/progression";
import {
  RARITY_COLORS,
  RUIN,
  SKILL_COLORS,
  WEAPON_COLORS,
  bodyFont,
  chamferPath,
  drawBar,
  drawButton,
  drawDiamond,
  drawPanel,
  drawRuneDivider,
  drawRuneRing,
  drawWrappedText,
  titleFont,
  withAlpha,
} from "../theme";
import type { UiAttributesMode, UiLayout, UiModalLayout, UiPoint, UiRect, UiSkillButton, UiViewport } from "./UiLayout";
import { calculateUiLayout, JOYSTICK_RADIUS } from "./UiLayout";
import type { UiInputController } from "./UiInputController";

const EDGE = 12;
const ATTRIBUTE_COLUMNS = ["生存", "输出", "功能"] as const;
const ATTRIBUTE_ROW_HEIGHT = 29;
const ATTRIBUTE_COLUMN_GAP = 12;
const ATTRIBUTE_CARD_TOP_INSET = 44;
const ATTRIBUTE_CARD_BOTTOM_INSET = 14;
const ATTRIBUTE_CARD_CONTENT_TOP = 38;
const ATTRIBUTE_CARD_INSET = 10;
const JOYSTICK_KNOB_TRAVEL = 24;
const MAX_WEAPON_LEVEL = 4;
const BOSS_NAME = "熔岩巨像";
const CARD_GLYPHS: Readonly<Record<string, string>> = {
  b_dmg: "伤", b_atk: "攻", b_aspd: "速", b_crit: "暴", b_cdmg: "裂", b_hp: "血",
  b_regen: "愈", b_spd: "疾", b_pickup: "引", b_luck: "运", b_cdr: "迅",
  w_missile: "影", w_fireball: "焰", w_pulse: "星", w_meteor: "陨", w_sword: "剑", w_beam: "虚",
  s_demon: "魔", s_holy: "圣", s_life: "生",
};
const SKILL_SUMMARIES: Readonly<Record<string, (level: number) => string>> = {
  s_demon: (level) => {
    const skill = skills.skills.find((entry) => entry.id === "s_demon");
    if (!skill?.effectsPerPlayerLevelPct) return "";
    const lifestealSummary = skill.lifestealPct === undefined
      ? ""
      : `，吸血 +${skill.lifestealPct}%`;
    return `按当前等级 Lv.${level} 强化攻速、伤害、暴击与移速${lifestealSummary}`;
  },
  s_holy: () => {
    const skill = skills.skills.find((entry) => entry.id === "s_holy");
    return skill
      ? `受到伤害降低 ${skill.damageReductionPct}%，每级吸血 ${skill.lifestealPctPerPlayerLevel}%，命中叠加反伤最多 ${skill.reflection?.maxLayers} 层`
      : "";
  },
  s_life: (level) => {
    const skill = skills.skills.find((entry) => entry.id === "s_life");
    return skill
      ? `经验 ×${skill.experienceGainMultiplierPct ? skill.experienceGainMultiplierPct / 100 : 1}，召唤 ${Math.min(level, skill.carnivorousPlant?.maxRenderedEntities ?? 0)} 棵食人花并吸引全图经验`
      : "";
  },
};

export interface UiRenderOptions {
  /** Supply the live count from the battle owner until it becomes part of BattleSnapshot. */
  readonly killCount?: number;
  /** Seconds used for small idle animations (ready-skill glow). */
  readonly timeSeconds?: number;
}

/** Battle HUD, touch controls, and modal panels in the "暗黑遗迹符文" style. */
export class UiRenderer {
  private viewport: UiViewport;
  private lastSnapshot: BattleSnapshot | undefined;
  private timeSeconds = 0;
  private attributesMode: UiAttributesMode | undefined;

  constructor(
    private readonly context: CanvasRenderingContext2D,
    viewport: UiViewport,
  ) {
    this.viewport = viewport;
  }

  resize(viewport: UiViewport): void {
    this.viewport = viewport;
  }

  setAttributesOpen(open: boolean, mode: UiAttributesMode = "modal"): void {
    this.attributesMode = open ? mode : undefined;
  }

  getLayout(snapshot: BattleSnapshot): UiLayout {
    return calculateUiLayout(this.viewport, snapshot, this.attributesMode ?? false);
  }

  render(
    snapshot: BattleSnapshot,
    input: UiInputController,
    options: UiRenderOptions = {},
  ): UiLayout {
    const layout = this.getLayout(snapshot);
    input.setLayout(layout);
    this.timeSeconds = options.timeSeconds ?? this.timeSeconds;
    const context = this.context;
    context.save();
    context.setTransform(layout.pixelScale, 0, 0, layout.pixelScale, 0, 0);
    context.globalAlpha = 1;
    context.textAlign = "left";
    context.textBaseline = "middle";
    this.lastSnapshot = snapshot;
    this.drawHud(snapshot, layout, options.killCount ?? snapshot.result?.killCount);
    if (!layout.modal && layout.attributesMode === undefined) this.drawJoystick(layout.joystickGuide, input.joystick);
    if (layout.attributesPanel) this.drawAttributesPanel(snapshot, layout);
    else if (layout.modal) this.drawModal(layout.modal, layout);
    if (layout.attributesMode === "peek") {
      this.drawJoystick(layout.joystickGuide, input.joystick);
      for (const skill of layout.skills) this.drawSkillButton(skill);
    }
    context.restore();
    return layout;
  }

  private drawHud(snapshot: BattleSnapshot, layout: UiLayout, killCount: number | undefined): void {
    const context = this.context;
    const { x, y, width, height } = layout.hud;
    if (width > 0 && height > 0) {
      drawPanel(context, layout.hud, { chamfer: 5, fill: withAlpha(RUIN.soot, 0.82), studs: false });
      const innerX = x + 9;
      const innerWidth = Math.max(0, width - 18);
      context.font = bodyFont(9, 700);
      context.textAlign = "left";
      context.fillStyle = RUIN.bone;
      context.fillText(`生命 ${Math.ceil(snapshot.player.currentHp)}/${Math.ceil(snapshot.player.maxHp)}`, x + 9, y + 9, innerWidth * 0.7);
      drawBar(context, innerX, y + 15, innerWidth, 5, snapshot.player.currentHp / snapshot.player.maxHp,
        RUIN.bloodBright, { endColor: RUIN.blood });
      context.font = titleFont(11);
      context.fillStyle = RUIN.goldBright;
      context.fillText(`Lv.${snapshot.player.level}`, x + 9, y + 29);
      context.textAlign = "right";
      context.font = bodyFont(9, 600);
      context.fillStyle = RUIN.boneMuted;
      context.fillText(`击杀 ${killCount ?? "—"}`, x + width - 9, y + 29);
      context.textAlign = "left";
      drawBar(context, innerX, y + 37, innerWidth, 3, snapshot.player.experience / snapshot.player.experienceToNextLevel,
        RUIN.soul, { endColor: "#3E8C7F" });
    }

    this.drawCenterTimer(snapshot, layout.timer);
    snapshot.weapons.slice(0, layout.weaponChips.length).forEach((weapon, index) => {
      const rect = layout.weaponChips[index]!;
      if (rect.width > 0 && rect.height > 0) this.drawWeaponChip(weapon, rect);
    });
    this.drawPauseButton(layout);
    if (layout.attributesButton) this.drawAttributesButton(layout.attributesButton.rect);
    if (layout.task) this.drawTaskBanner(snapshot, layout.task);
    if (layout.bossBar) this.drawBossBar(snapshot, layout.bossBar);
    for (const button of layout.skills) this.drawSkillButton(button);
  }

  private drawCenterTimer(snapshot: BattleSnapshot, rect: UiRect): void {
    if (rect.width <= 0 || rect.height <= 0) return;
    const context = this.context;
    context.save();
    chamferPath(context, rect.x, rect.y, rect.width, rect.height, 5);
    context.fillStyle = withAlpha(RUIN.soot, 0.82);
    context.fill();
    context.strokeStyle = withAlpha(RUIN.ironEdge, 0.8);
    context.lineWidth = 1;
    context.stroke();
    const bossFight = snapshot.elapsedSeconds >= game.finalBossSpawnSec;
    const left = bossFight ? "BOSS 战" : `Boss ${formatTime(game.finalBossSpawnSec - snapshot.elapsedSeconds)}`;
    const right = `生存 ${formatTime(snapshot.elapsedSeconds)}`;
    const middle = rect.x + rect.width / 2;
    context.font = bodyFont(9, 700);
    context.textAlign = "right";
    context.fillStyle = bossFight ? RUIN.bloodBright : RUIN.ember;
    context.fillText(left, middle - 6, rect.y + rect.height / 2 + 0.5, rect.width / 2 - 10);
    drawDiamond(context, middle, rect.y + rect.height / 2, 2, withAlpha(RUIN.gold, 0.8));
    context.textAlign = "left";
    context.fillStyle = RUIN.bone;
    context.fillText(right, middle + 6, rect.y + rect.height / 2 + 0.5, rect.width / 2 - 10);
    context.restore();
  }

  private drawWeaponChip(weapon: BattleWeaponSnapshot, rect: UiRect): void {
    const context = this.context;
    const color = WEAPON_COLORS[weapon.weaponId] ?? RUIN.bone;
    const awakened = weapon.level >= MAX_WEAPON_LEVEL;
    context.save();
    chamferPath(context, rect.x, rect.y, rect.width, rect.height, 2.5);
    context.fillStyle = withAlpha(RUIN.soot, 0.78);
    context.fill();
    context.strokeStyle = awakened ? RUIN.goldBright : withAlpha(color, 0.7);
    context.lineWidth = awakened ? 1.2 : 0.8;
    context.stroke();
    context.fillStyle = color;
    context.fillRect(rect.x + 1.5, rect.y + 2.5, Math.min(2, rect.width), Math.max(0, rect.height - 5));
    context.fillStyle = awakened ? RUIN.goldBright : RUIN.bone;
    context.font = bodyFont(8, 700);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(
      weaponShortName(weapon.weaponId) + weapon.level,
      rect.x + rect.width / 2 + 1.5,
      rect.y + rect.height / 2 + 0.5,
      Math.max(0, rect.width - 5),
    );
    context.restore();
  }

  private drawPauseButton(layout: UiLayout): void {
    const context = this.context;
    const { rect } = layout.pause;
    if (rect.width <= 0 || rect.height <= 0) return;
    context.save();
    chamferPath(context, rect.x, rect.y, rect.width, rect.height, 5);
    context.fillStyle = withAlpha(RUIN.soot, 0.9);
    context.fill();
    context.strokeStyle = RUIN.ironEdge;
    context.lineWidth = 1.2;
    context.stroke();
    // Two bars instead of the "Ⅱ" glyph, which some system fonts lack.
    const barHeight = rect.height * 0.42;
    const barWidth = 3.4;
    const centerX = rect.x + rect.width / 2;
    const top = rect.y + (rect.height - barHeight) / 2;
    context.fillStyle = RUIN.bone;
    context.fillRect(centerX - barWidth - 2, top, barWidth, barHeight);
    context.fillRect(centerX + 2, top, barWidth, barHeight);
    context.restore();
  }

  private drawAttributesButton(rect: UiRect): void {
    drawButton(this.context, rect, "属性", { fontSize: 10, serif: false });
  }

  private drawAttributesPanel(snapshot: BattleSnapshot, layout: UiLayout): void {
    const panel = layout.attributesPanel;
    if (!panel) return;
    const { rect } = panel;
    const context = this.context;
    const peek = layout.attributesMode === "peek";
    if (!peek) {
      context.fillStyle = "rgba(5, 4, 7, 0.76)";
      context.fillRect(0, 0, layout.width, layout.height);
    }
    drawPanel(context, rect, {
      chamfer: 10,
      fill: withAlpha(RUIN.soot, peek ? 0.88 : 0.98),
      edge: peek ? withAlpha(RUIN.gold, 0.82) : RUIN.gold,
    });

    context.textAlign = "left";
    context.textBaseline = "middle";
    context.font = titleFont(16);
    context.fillStyle = RUIN.goldBright;
    context.fillText("角色属性", rect.x + 18, rect.y + 19);
    context.font = bodyFont(9, 500);
    context.fillStyle = RUIN.boneMuted;
    context.textAlign = "right";
    const summaryRight = panel.close ? panel.close.rect.x - 8 : rect.x + rect.width - 14;
    const summaryLeft = rect.x + 112;
    context.fillText(
      unlockedLoadoutSummary(snapshot),
      summaryRight,
      rect.y + 19,
      Math.max(0, summaryRight - summaryLeft),
    );
    if (panel.close) drawButton(context, panel.close.rect, "关闭", { fontSize: 9, serif: false });

    const innerX = rect.x + 14;
    const innerWidth = Math.max(0, rect.width - 28);
    const columnWidth = Math.max(0, (innerWidth - ATTRIBUTE_COLUMN_GAP * 2) / ATTRIBUTE_COLUMNS.length);
    const columns = createAttributeColumns(snapshot);
    const cardY = rect.y + ATTRIBUTE_CARD_TOP_INSET;
    const cardHeight = Math.max(0, rect.height - ATTRIBUTE_CARD_TOP_INSET - ATTRIBUTE_CARD_BOTTOM_INSET);
    const rowsY = cardY + ATTRIBUTE_CARD_CONTENT_TOP;

    ATTRIBUTE_COLUMNS.forEach((title, index) => {
      const columnX = innerX + index * (columnWidth + ATTRIBUTE_COLUMN_GAP);
      const cardRect = { x: columnX, y: cardY, width: columnWidth, height: cardHeight };
      drawPanel(context, cardRect, {
        chamfer: 5,
        fill: withAlpha(RUIN.abyss, 0.97),
        edge: withAlpha(RUIN.ironEdge, 0.72),
        trim: withAlpha(RUIN.gold, 0.18),
        studs: false,
      });
      context.font = titleFont(12);
      context.fillStyle = index === 1 ? RUIN.emberHot : index === 2 ? RUIN.soul : RUIN.bone;
      context.textAlign = "left";
      context.fillText(title, columnX + ATTRIBUTE_CARD_INSET, cardY + 16);
      context.strokeStyle = withAlpha(index === 1 ? RUIN.ember : RUIN.gold, 0.34);
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(columnX + ATTRIBUTE_CARD_INSET, cardY + 27);
      context.lineTo(columnX + columnWidth - ATTRIBUTE_CARD_INSET, cardY + 27);
      context.stroke();
      columns[index]!.forEach((row, rowIndex) => {
        drawAttributeRow(
          context,
          row,
          columnX + ATTRIBUTE_CARD_INSET,
          rowsY + rowIndex * ATTRIBUTE_ROW_HEIGHT,
          Math.max(0, columnWidth - ATTRIBUTE_CARD_INSET * 2),
          peek,
        );
      });
    });
  }

  private drawTaskBanner(snapshot: BattleSnapshot, rect: UiRect): void {
    const task = snapshot.task;
    if (!task || rect.width <= 0 || rect.height <= 0) return;
    const context = this.context;
    context.save();
    chamferPath(context, rect.x, rect.y, rect.width, rect.height, 5);
    context.fillStyle = withAlpha(RUIN.soot, 0.84);
    context.fill();
    context.strokeStyle = withAlpha(RUIN.gold, 0.6);
    context.lineWidth = 1;
    context.stroke();
    const progress = task.currentHealth !== undefined && task.maxHealth !== undefined
      ? `${Math.ceil(task.currentHealth)}/${Math.ceil(task.maxHealth)}`
      : task.currentKills !== undefined && task.requiredKills !== undefined
        ? `${task.currentKills}/${task.requiredKills}`
        : `${Math.round(taskProgressRatio(task) * 100)}%`;
    context.font = bodyFont(9, 700);
    context.textAlign = "left";
    context.fillStyle = RUIN.goldBright;
    context.fillText(task.name, rect.x + 8, rect.y + 10, Math.min(78, Math.max(0, rect.width - 16)));
    context.textAlign = "center";
    context.fillStyle = RUIN.bone;
    context.fillText(progress, rect.x + rect.width / 2 + 16, rect.y + 10, Math.min(80, Math.max(0, rect.width - 110)));
    context.textAlign = "right";
    context.fillStyle = task.secondsRemaining <= 10 ? RUIN.bloodBright : RUIN.boneMuted;
    context.fillText(formatTime(task.secondsRemaining), rect.x + rect.width - 8, rect.y + 10, Math.min(30, Math.max(0, rect.width - 16)));
    drawBar(context, rect.x + 8, rect.y + rect.height - 5, Math.max(0, rect.width - 16), 2.5, taskProgressRatio(task), RUIN.ember);
    context.restore();
  }

  private drawBossBar(snapshot: BattleSnapshot, rect: UiRect): void {
    const boss = snapshot.enemies.find((enemy) => enemy.kind === "boss");
    if (!boss || rect.width <= 0 || rect.height <= 0) return;
    const context = this.context;
    const phase = boss.boss?.phase ?? 1;
    const transitioning = (boss.boss?.transitionSecondsRemaining ?? 0) > 0;
    context.save();
    chamferPath(context, rect.x, rect.y, rect.width, rect.height, 5);
    context.fillStyle = withAlpha("#1C0B09", 0.9);
    context.fill();
    context.strokeStyle = phase === 2 ? RUIN.bloodBright : withAlpha(RUIN.gold, 0.7);
    context.lineWidth = 1.2;
    context.stroke();
    context.font = titleFont(13);
    context.textAlign = "left";
    context.fillStyle = RUIN.bone;
    context.fillText(BOSS_NAME, rect.x + 8, rect.y + 9.5, rect.width * 0.4);
    if (boss.damageReductionPct) {
      context.font = bodyFont(8, 700);
      context.fillStyle = RUIN.boneMuted;
      context.fillText(`免伤 ${boss.damageReductionPct}%`, rect.x + 8 + rect.width * 0.4 + 4, rect.y + 10, rect.width * 0.25);
    }
    context.textAlign = "right";
    context.font = bodyFont(9, 700);
    context.fillStyle = transitioning ? RUIN.emberHot : phase === 2 ? RUIN.bloodBright : RUIN.goldBright;
    context.fillText(transitioning ? "外壳碎裂" : phase === 2 ? "二阶段" : "一阶段", rect.x + rect.width - 8, rect.y + 9.5);
    drawBar(context, rect.x + 8, rect.y + rect.height - 7, Math.max(0, rect.width - 16), 4,
      boss.maxHp > 0 ? boss.currentHp / boss.maxHp : 0, RUIN.bloodBright, { endColor: RUIN.blood });
    const threshold = waves.boss.phaseTwo.triggerHealthPct / 100;
    if (phase === 1) {
      const markX = rect.x + 8 + Math.max(0, rect.width - 16) * threshold;
      context.strokeStyle = RUIN.goldBright;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(markX, rect.y + rect.height - 9);
      context.lineTo(markX, rect.y + rect.height - 1);
      context.stroke();
    }
    context.restore();
  }

  private drawSkillButton(button: UiSkillButton): void {
    const context = this.context;
    const { center, radius, skill } = button;
    const color = SKILL_COLORS[skill.skillId] ?? RUIN.bone;
    const definition = skills.skills.find((entry) => entry.id === skill.skillId);
    context.save();
    context.globalAlpha = skill.phase === "cooldown" ? 0.85 : 1;
    context.fillStyle = "rgba(18, 13, 11, 0.92)";
    context.beginPath();
    context.arc(center.x, center.y, radius, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = RUIN.ironEdge;
    context.lineWidth = 1.5;
    context.stroke();
    drawRuneRing(context, center.x, center.y, radius - 3, {
      color,
      alpha: skill.phase === "cooldown" ? 0.35 : 0.85,
      lineWidth: 1.2,
      ticks: 16,
      glyphs: 4,
      rotation: skill.phase === "active" ? this.timeSeconds * 1.5 : 0,
      innerRatio: 0.84,
    });
    if (skill.phase === "ready") {
      const pulse = (Math.sin(this.timeSeconds * 4) + 1) / 2;
      context.globalAlpha = 0.35 + pulse * 0.45;
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(center.x, center.y, radius + 2, 0, Math.PI * 2);
      context.stroke();
      context.globalAlpha = 1;
      context.fillStyle = RUIN.bone;
      context.font = titleFont(13);
      context.textAlign = "center";
      context.fillText(definition?.name ?? skill.skillId, center.x, center.y + 1, radius * 1.5);
    } else if (skill.phase === "active") {
      const ratio = definition ? skill.durationRemainingSec / definition.durationSec : 0;
      context.strokeStyle = color;
      context.lineWidth = 3.5;
      context.beginPath();
      context.arc(center.x, center.y, radius - 1.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(ratio, 0, 1));
      context.stroke();
      context.fillStyle = color;
      context.font = bodyFont(11, 800);
      context.textAlign = "center";
      context.fillText(formatTime(skill.durationRemainingSec), center.x, center.y + 1);
    } else {
      const total = this.lastSnapshot?.player.stats.activeSkillCooldownSec ?? skills.cooldown.baseSec;
      const ratio = total > 0 ? clamp(skill.cooldownRemainingSec / total, 0, 1) : 0;
      context.fillStyle = "rgba(6, 4, 3, 0.66)";
      context.beginPath();
      context.moveTo(center.x, center.y);
      context.arc(center.x, center.y, radius - 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      context.closePath();
      context.fill();
      context.fillStyle = RUIN.boneMuted;
      context.font = bodyFont(10, 700);
      context.textAlign = "center";
      context.fillText(formatTime(skill.cooldownRemainingSec), center.x, center.y + 1);
    }
    if (skill.skillId === "s_holy" && skill.phase === "active" && skill.reflectionLayers > 0) {
      const badgeX = center.x + radius * 0.72;
      const badgeY = center.y - radius * 0.72;
      context.fillStyle = "#2A2010";
      context.beginPath();
      context.arc(badgeX, badgeY, 7, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = RUIN.goldBright;
      context.lineWidth = 1;
      context.stroke();
      context.fillStyle = RUIN.goldBright;
      context.font = bodyFont(8, 800);
      context.fillText(String(skill.reflectionLayers), badgeX, badgeY + 0.5);
    }
    context.restore();
    context.textAlign = "left";
  }

  private drawJoystick(
    guide: UiPoint,
    joystick?: { readonly center: UiPoint; readonly movement: UiPoint },
  ): void {
    const context = this.context;
    const center = joystick?.center ?? guide;
    context.save();
    context.globalAlpha = joystick ? 0.55 : 0.3;
    context.fillStyle = "rgba(14, 10, 8, 0.45)";
    context.beginPath();
    context.arc(center.x, center.y, JOYSTICK_RADIUS, 0, Math.PI * 2);
    context.fill();
    drawRuneRing(context, center.x, center.y, JOYSTICK_RADIUS, {
      color: RUIN.bone, alpha: 0.8, lineWidth: 1.2, ticks: 16, glyphs: 4, innerRatio: 0.86,
    });
    context.globalAlpha = joystick ? 0.85 : 0.35;
    const knobX = center.x + (joystick?.movement.x ?? 0) * JOYSTICK_KNOB_TRAVEL;
    const knobY = center.y + (joystick?.movement.y ?? 0) * JOYSTICK_KNOB_TRAVEL;
    const knobRadius = joystick ? 14 : 11;
    context.fillStyle = "#2A221D";
    context.beginPath();
    context.arc(knobX, knobY, knobRadius, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = RUIN.bone;
    context.lineWidth = 1.5;
    context.stroke();
    context.fillStyle = RUIN.ember;
    context.beginPath();
    context.arc(knobX, knobY, knobRadius * 0.3, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  private drawModal(modalLayout: UiModalLayout, layout: UiLayout): void {
    const { modal, rect } = modalLayout;
    const context = this.context;
    context.fillStyle = "rgba(6, 4, 3, 0.74)";
    context.fillRect(0, 0, layout.width, layout.height);
    drawPanel(context, rect, {
      chamfer: 8,
      fill: withAlpha(RUIN.soot, 0.97),
      edge: modal.type === "treasure_choice" ? RUIN.goldBright : RUIN.ironEdge,
    });
    context.textAlign = "center";
    context.textBaseline = "middle";

    switch (modal.type) {
      case "upgrade_choice":
      case "treasure_choice":
        this.drawModalTitle(rect, modal.type === "treasure_choice" ? "暗金宝箱" : "升级", modal.type === "treasure_choice"
          ? "必出未满级武器或史诗、传说属性，任选其一"
          : "选择一项强化");
        modal.cards.forEach((card, index) => {
          const button = modalLayout.buttons[index];
          if (button) this.drawUpgradeCard(card, button.rect);
        });
        break;
      case "skill_choice":
        this.drawModalTitle(rect, "选择主动技能", `Lv.${modal.playerLevel} 解锁，点击右下角按键手动释放`);
        modal.availableSkillIds.slice(0, modal.choiceCount).forEach((skillId, index) => {
          const button = modalLayout.buttons[index];
          if (button) this.drawSkillCard(skillId, button.rect);
        });
        break;
      case "pause":
        this.drawModalTitle(rect, "已暂停");
        this.drawActionLabels(
          ["继续游戏", "重新开始", "返回主菜单", "查看属性"],
          modalLayout.buttons.map(({ rect: button }) => button),
          0,
        );
        break;
      case "settlement":
        this.drawSettlement(modal, modalLayout);
        break;
    }
    context.textAlign = "left";
  }

  private drawModalTitle(rect: UiRect, title: string, subtitle?: string): void {
    const context = this.context;
    context.textAlign = "center";
    context.font = titleFont(17);
    context.fillStyle = RUIN.bone;
    context.fillText(title, rect.x + rect.width / 2, rect.y + 22);
    drawRuneDivider(context, rect.x + rect.width / 2, rect.y + 38, Math.min(180, rect.width * 0.4));
    if (subtitle) {
      context.font = bodyFont(9);
      context.fillStyle = RUIN.boneMuted;
      context.fillText(subtitle, rect.x + rect.width / 2, rect.y + 52, rect.width - 40);
    }
  }

  private drawUpgradeCard(card: UpgradeCard, cardRect: UiRect): void {
    const context = this.context;
    const color = card.type === "weapon"
      ? WEAPON_COLORS[card.weaponId] ?? RUIN.bone
      : RARITY_COLORS[card.rarity];
    drawPanel(context, cardRect, { chamfer: 6, fill: "rgba(30, 23, 19, 0.96)", edge: withAlpha(color, 0.85), studs: false });
    this.drawCardGlyph(cardRect, CARD_GLYPHS[card.type === "weapon" ? card.weaponId : card.buffId], color);
    context.fillStyle = color;
    context.fillRect(cardRect.x + 8, cardRect.y + 4, Math.max(0, cardRect.width - 16), 2.5);
    context.textAlign = "left";
    context.font = bodyFont(9, 700);
    context.fillStyle = withAlpha(color, 0.9);
    const tag = card.type === "weapon" ? this.weaponTag(card.weaponId) : rarityLabel(card.rarity);
    context.fillText(tag, cardRect.x + 12, cardRect.y + 18, cardRect.width - 24);
    context.font = titleFont(15);
    context.fillStyle = RUIN.bone;
    context.fillText(card.name, cardRect.x + 12, cardRect.y + 38, cardRect.width - 24);
    if (card.type === "weapon") {
      const current = this.lastSnapshot?.weapons.find((weapon) => weapon.weaponId === card.weaponId)?.level ?? 0;
      for (let level = 1; level <= MAX_WEAPON_LEVEL; level += 1) {
        drawDiamond(
          context,
          cardRect.x + 16 + (level - 1) * 13,
          cardRect.y + 56,
          4,
          level <= current ? color : level === current + 1 ? RUIN.emberHot : withAlpha(RUIN.ironEdge, 0.8),
        );
      }
    }
    context.fillStyle = RUIN.boneMuted;
    context.font = bodyFont(10);
    const description = card.type === "weapon" ? this.weaponUpgradeDescription(card.weaponId) : buffDescription(card.buffId, card.rarity);
    drawWrappedText(context, description, cardRect.x + 12, cardRect.y + (card.type === "weapon" ? 76 : 62), cardRect.width - 24, 10, 4);
  }

  /** Large faded seal character in the lower-right corner of a choice card. */
  private drawCardGlyph(rect: UiRect, glyph: string | undefined, color: string): void {
    if (!glyph || rect.height < 90 || rect.width < 80) return;
    const context = this.context;
    const size = Math.min(56, rect.height * 0.32, rect.width * 0.4);
    const centerX = rect.x + rect.width - size * 0.75 - 6;
    const centerY = rect.y + rect.height - size * 0.75 - 4;
    context.save();
    context.globalAlpha = 0.16;
    context.strokeStyle = color;
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(centerX, centerY, size * 0.68, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = color;
    context.font = titleFont(Math.round(size));
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(glyph, centerX, centerY + size * 0.04);
    context.restore();
  }

  private weaponTag(weaponId: string): string {
    const current = this.lastSnapshot?.weapons.find((weapon) => weapon.weaponId === weaponId)?.level;
    if (!current) return "新武器";
    return current + 1 >= MAX_WEAPON_LEVEL ? "武器觉醒" : "武器升级";
  }

  private weaponUpgradeDescription(weaponId: string): string {
    const current = this.lastSnapshot?.weapons.find((weapon) => weapon.weaponId === weaponId)?.level;
    const initialLevel = weapons.weapons.find((weapon) => weapon.id === weaponId)?.startsAtLevel ?? 1;
    return current
      ? `Lv.${current} → Lv.${current + 1}，伤害×${weapons.growth.damageMultiplierPerLevel}，面积×${weapons.growth.areaMultiplierPerLevel}`
      : `获得武器，初始 Lv.${initialLevel}`;
  }

  private drawSkillCard(skillId: string, rect: UiRect): void {
    const definition = skills.skills.find((skill) => skill.id === skillId);
    if (!definition) return;
    const context = this.context;
    const color = SKILL_COLORS[skillId] ?? RUIN.bone;
    drawPanel(context, rect, { chamfer: 6, fill: "rgba(30, 23, 19, 0.96)", edge: withAlpha(color, 0.85), studs: false });
    this.drawCardGlyph(rect, CARD_GLYPHS[skillId], color);
    drawRuneRing(context, rect.x + 26, rect.y + 30, 15, { color, alpha: 0.9, lineWidth: 1.2, ticks: 12, glyphs: 3, innerRatio: 0.78 });
    context.textAlign = "left";
    context.fillStyle = color;
    context.font = titleFont(16);
    context.fillText(definition.name, rect.x + 50, rect.y + 25, rect.width - 60);
    context.fillStyle = RUIN.boneMuted;
    context.font = bodyFont(9, 600);
    context.fillText(
      `持续 ${definition.durationSec}s  冷却 ${this.lastSnapshot?.player.stats.activeSkillCooldownSec ?? skills.cooldown.baseSec}s`,
      rect.x + 50,
      rect.y + 40,
      rect.width - 60,
    );
    context.fillStyle = RUIN.bone;
    context.font = bodyFont(10);
    drawWrappedText(
      context,
      SKILL_SUMMARIES[skillId]?.(this.lastSnapshot?.player.level ?? 1) ?? "",
      rect.x + 12,
      rect.y + 64,
      rect.width - 24,
      10,
      5,
    );
  }

  private drawActionLabels(labels: readonly string[], buttons: readonly UiRect[], primaryIndex?: number): void {
    labels.forEach((label, index) => {
      const rect = buttons[index];
      if (!rect) return;
      drawButton(this.context, rect, label, {
        style: index === primaryIndex ? "primary" : "secondary",
        fontSize: rect.height >= 40 ? 14 : 13,
      });
    });
  }

  private drawSettlement(
    modal: Extract<BattleModal, { type: "settlement" }>,
    modalLayout: UiModalLayout,
  ): void {
    const context = this.context;
    const result = modal.result;
    const rect = modalLayout.rect;
    const leftWidth = rect.width * 0.42;
    const victory = result.outcome === "victory";
    context.textAlign = "left";
    context.font = titleFont(24);
    context.fillStyle = victory ? RUIN.goldBright : RUIN.bloodBright;
    context.fillText(victory ? "胜利" : "本局结束", rect.x + EDGE + 4, rect.y + 32);
    context.font = bodyFont(10);
    context.fillStyle = RUIN.boneMuted;
    context.fillText(victory ? "熔岩巨像已倒下" : "灯火熄灭，下次再来", rect.x + EDGE + 4, rect.y + 54, leftWidth - EDGE * 2);
    const stats: readonly (readonly [string, string, string])[] = [
      ["生存", formatTime(result.survivalSeconds), RUIN.bone],
      ["等级", `Lv.${result.finalLevel}`, RUIN.bone],
      ["击杀", String(result.killCount), RUIN.bone],
      ["金币", `+${result.metaGoldEarned}`, RUIN.goldBright],
      ["完成任务", `${result.completedTaskCount}/${result.completedTaskCount + result.timedOutTaskCount}`, RUIN.bone],
      ["Boss", bossProgressLabel(result.bossPhaseReached ?? 0, victory), victory ? RUIN.goldBright : RUIN.bone],
    ];
    stats.forEach(([label, value, color], index) => {
      const column = index % 2;
      const row = Math.floor(index / 2);
      const x = rect.x + EDGE + 4 + column * (leftWidth - EDGE * 2) / 2;
      const y = rect.y + 84 + row * 40;
      context.font = bodyFont(9);
      context.fillStyle = RUIN.boneMuted;
      context.fillText(label, x, y);
      context.font = titleFont(17);
      context.fillStyle = color;
      context.fillText(value, x, y + 18, (leftWidth - EDGE * 2) / 2 - 6);
    });

    const sourceRows = [
      ["武器总伤害", result.damageSharePct.weapon, RUIN.ember],
      ["圣御反伤", result.damageSharePct.reflection, RUIN.goldBright],
      ["食人花", result.damageSharePct.plant, RUIN.rotBright],
    ] as const;
    const rows: { readonly label: string; readonly share: number; readonly color: string }[] = [];
    for (const [label, share, color] of sourceRows) rows.push({ label, share, color });
    for (const weapon of weapons.weapons) {
      const share = result.weaponDamageSharePct[weapon.id];
      if (share === undefined || share <= 0) continue;
      rows.push({ label: weapon.name, share, color: WEAPON_COLORS[weapon.id] ?? RUIN.bone });
    }
    rows.slice(0, 9).forEach((row, index) => {
      const rowRect = modalLayout.damageRows?.[index];
      if (rowRect) this.drawDamageRow(row.label, row.share, row.color, rowRect);
    });
    context.save();
    context.strokeStyle = withAlpha(RUIN.gold, 0.35);
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(rect.x + leftWidth, rect.y + 16);
    context.lineTo(rect.x + leftWidth, rect.y + rect.height - 16);
    context.stroke();
    context.restore();
    context.fillStyle = RUIN.goldBright;
    context.textAlign = "left";
    context.font = titleFont(13);
    context.fillText("伤害占比", rect.x + leftWidth + EDGE, rect.y + 27);
    this.drawActionLabels(["再来一局", "返回主菜单"], modalLayout.buttons.map(({ rect: button }) => button), 0);
  }

  private drawDamageRow(
    label: string,
    share: number,
    color: string,
    rect: UiRect,
  ): void {
    const context = this.context;
    context.textAlign = "left";
    context.fillStyle = RUIN.bone;
    context.font = bodyFont(9, 600);
    context.fillText(label, rect.x, rect.y + 7);
    context.textAlign = "right";
    context.fillStyle = RUIN.boneMuted;
    context.fillText(`${Math.round(share)}%`, rect.x + rect.width, rect.y + 7);
    drawBar(context, rect.x, rect.y + 15, rect.width, 4, share / 100, color);
  }
}

function bossProgressLabel(phase: number, victory: boolean): string {
  if (victory) return "已击败";
  if (phase >= 2) return "二阶段";
  if (phase === 1) return "一阶段";
  return "未遭遇";
}

function rarityLabel(rarity: keyof typeof RARITY_COLORS): string {
  switch (rarity) {
    case "common": return "普通";
    case "rare": return "稀有";
    case "epic": return "史诗";
    case "legendary": return "传说";
  }
}

function buffDescription(buffId: string, rarity: keyof typeof RARITY_COLORS): string {
  const definition = buffs.buffs.find((entry) => entry.id === buffId);
  if (!definition) return "属性提升";
  const value = definition.rarityValues[rarity];
  const suffix = definition.valueUnit === "percent"
    ? "%"
    : definition.valueUnit === "hp_per_second" ? " HP/s" : "";
  const signedValue = value < 0 ? String(value) : `+${value}`;
  return `${definition.name} ${signedValue}${suffix}`;
}

function taskProgressRatio(task: NonNullable<BattleSnapshot["task"]>): number {
  if (task.currentHealth !== undefined && task.maxHealth !== undefined) {
    return task.maxHealth > 0 ? 1 - task.currentHealth / task.maxHealth : 0;
  }
  if (task.currentKills !== undefined && task.requiredKills !== undefined) {
    return task.requiredKills > 0 ? task.currentKills / task.requiredKills : 0;
  }
  return task.requiredProgress > 0 ? task.progress / task.requiredProgress : 0;
}

function weaponShortName(weaponId: string): string {
  switch (weaponId) {
    case "w_missile": return "飞弹";
    case "w_fireball": return "火球";
    case "w_pulse": return "脉冲";
    case "w_meteor": return "陨星";
    case "w_sword": return "巨剑";
    case "w_beam": return "射线";
    default: return "武器";
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function formatTime(seconds: number): string {
  const remaining = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(remaining / 60);
  return `${minutes}:${String(remaining % 60).padStart(2, "0")}`;
}

interface AttributeRow {
  readonly label: string;
  readonly peekLabel?: string;
  readonly value: string;
  readonly peekValue?: string;
  readonly details: readonly string[];
  readonly valueColor: string;
}

type AttributeSource = readonly [string, number];

type AttributeColumns = readonly [
  readonly AttributeRow[],
  readonly AttributeRow[],
  readonly AttributeRow[],
];

function createAttributeColumns(snapshot: BattleSnapshot): AttributeColumns {
  const { stats } = snapshot.player;
  const { base, talents, buffs: buffLayer, skills: skillLayer } = stats.layers;
  const rawCritRate = base.critRatePct + buffLayer.critRateBonusPct + skillLayer.critRateBonusPct;
  const critRateOverflow = Math.max(0, rawCritRate - stats.critRatePct);
  const actualMoveBonus = (stats.moveSpeedPxPerSec / base.moveSpeedPxPerSec - 1) * 100;
  const temporaryLuck = Math.max(0, stats.luck - stats.permanentLuck);
  const compactCooldowns = snapshot.player.skills.map((skill) => {
    if (skill.phase === "cooldown") return formatTime(skill.cooldownRemainingSec);
    if (skill.phase === "active") return `生效${formatTime(skill.durationRemainingSec)}`;
    return "就绪";
  });
  const maxHpSources = [
    ["天", talents.maxHpBonusPct],
    ["Buff", buffLayer.maxHpBonusPct],
    ["技", skillLayer.maxHpBonusPct],
  ] as const;
  const damageSources = [
    ["天", talents.damageBonusPct],
    ["Buff", buffLayer.damageBonusPct],
    ["技", skillLayer.damageBonusPct],
  ] as const;
  const attackSpeedSources = [
    ["Buff", buffLayer.attackSpeedBonusPct],
    ["技", skillLayer.attackSpeedBonusPct],
  ] as const;
  const critRateSources = [
    ["Buff", buffLayer.critRateBonusPct],
    ["技", skillLayer.critRateBonusPct],
  ] as const;
  const critDamageSources = [
    ["Buff", buffLayer.critDamageBonusPct],
    ["技", skillLayer.critDamageBonusPct],
  ] as const;
  const moveSpeedSources = [
    ["天", talents.moveSpeedBonusPct],
    ["Buff", buffLayer.moveSpeedBonusPct],
    ["技", skillLayer.moveSpeedBonusPct],
  ] as const;
  const pickupSources = [
    ["天", talents.pickupRadiusBonusPct],
    ["Buff", buffLayer.pickupRadiusBonusPct],
  ] as const;
  const luckSources = [
    ["天", talents.luckBonus],
    ["Buff", buffLayer.luckBonus],
    ["临时", temporaryLuck],
  ] as const;
  const anySource = (sources: readonly (readonly [string, number])[]) =>
    sources.some(([, value]) => isVisibleValue(value));
  const currentSkillsValue = compactCooldowns.join(" / ") || "尚未解锁";
  const compactSkillsValue = compactCooldowns.join("/") || "未解锁";

  return [
    [
      {
        label: "生命",
        value: `${Math.ceil(snapshot.player.currentHp)}/${Math.ceil(snapshot.player.maxHp)}`,
        details: attributeSources(maxHpSources, anySource(maxHpSources) ? `基${formatShort(base.maxHp)}` : undefined),
        valueColor: attributeValueColor(
          anySource(maxHpSources) || snapshot.player.currentHp < snapshot.player.maxHp,
          snapshot,
          ["s_holy", "s_life"],
        ),
      },
      {
        label: "生命回复",
        value: `${formatShort(buffLayer.regenerationHpPerSec)} HP/s`,
        details: attributeSources([["Buff", buffLayer.regenerationHpPerSec]], undefined, " HP/s"),
        valueColor: attributeValueColor(isVisibleValue(buffLayer.regenerationHpPerSec)),
      },
      {
        label: "伤害减免",
        value: `${formatShort(Math.max(0, (1 - stats.incomingDamageMultiplier) * 100))}%`,
        details: attributeSources([["技", skillLayer.damageReductionPct]]),
        valueColor: attributeValueColor(
          isVisibleValue(skillLayer.damageReductionPct),
          snapshot,
          ["s_holy"],
        ),
      },
      {
        label: "实时吸血",
        value: `${formatShort(stats.lifestealPct)}%`,
        details: attributeSources([
          ["天", talents.lifestealPct],
          ["技", skillLayer.lifestealPct],
        ]),
        valueColor: attributeValueColor(
          isVisibleValue(stats.lifestealPct),
          snapshot,
          ["s_demon", "s_holy"],
        ),
      },
    ],
    [
      {
        label: "最终伤害",
        value: `×${formatShort(stats.finalDamageMultiplier)}`,
        details: multiplierSources([
          ["攻", stats.attackPowerMultiplier],
          ["全伤", 1 + stats.damageBonusPct / 100],
          ["溢转", 1 + stats.attackSpeedOverflowPct / 100],
        ]),
        valueColor: attributeValueColor(
          isVisibleValue(stats.finalDamageMultiplier - 1),
          snapshot,
          ["s_demon"],
        ),
      },
      {
        label: "攻击力加成",
        value: formatBonusPercent(buffLayer.attackPowerBonusPct),
        details: attributeSources([["Buff", buffLayer.attackPowerBonusPct]]),
        valueColor: attributeValueColor(isVisibleValue(buffLayer.attackPowerBonusPct)),
      },
      {
        label: "全局伤害",
        value: formatBonusPercent(stats.damageBonusPct),
        details: attributeSources(damageSources),
        valueColor: attributeValueColor(
          isVisibleValue(stats.damageBonusPct),
          snapshot,
          ["s_demon"],
        ),
      },
      {
        label: "攻击速度",
        value: formatBonusPercent(stats.attackSpeedBonusPct),
        details: attributeSources([
          ...attackSpeedSources,
          ["溢速转伤", stats.attackSpeedOverflowPct] as const,
        ]),
        valueColor: attributeValueColor(
          isVisibleValue(stats.attackSpeedBonusPct) || isVisibleValue(stats.attackSpeedOverflowPct),
          snapshot,
          ["s_demon"],
        ),
      },
      {
        label: "暴击率",
        value: `${formatShort(stats.critRatePct)}%`,
        details: attributeSources(critRateSources, anySource(critRateSources) ? `基 ${formatShort(base.critRatePct)}%` : undefined),
        valueColor: attributeValueColor(
          anySource(critRateSources),
          snapshot,
          ["s_demon"],
        ),
      },
      {
        label: "暴击伤害",
        value: `${formatShort(stats.critDamagePct)}%`,
        details: attributeSources([
          ...critDamageSources,
          ["溢转", critRateOverflow] as const,
        ], anySource(critDamageSources) || isVisibleValue(critRateOverflow) ? `基${formatShort(base.critDamagePct)}%` : undefined),
        valueColor: attributeValueColor(
          anySource(critDamageSources) || isVisibleValue(critRateOverflow),
          snapshot,
          ["s_demon"],
        ),
      },
    ],
    [
      {
        label: "移动速度",
        value: `${formatShort(stats.moveSpeedPxPerSec)} px/s · ${formatShort(100 + actualMoveBonus)}%`,
        details: attributeSources(moveSpeedSources, anySource(moveSpeedSources)
          ? `基${formatShort(game.playerBaseStats.moveSpeedBasePct)}%`
          : undefined),
        valueColor: attributeValueColor(
          anySource(moveSpeedSources),
          snapshot,
          ["s_demon"],
        ),
      },
      {
        label: "拾取范围",
        value: `${formatShort(stats.pickupRadiusPx)} px`,
        details: attributeSources(pickupSources, anySource(pickupSources)
          ? `基${formatShort(base.pickupRadiusPx)}px`
          : undefined),
        valueColor: attributeValueColor(anySource(pickupSources)),
      },
      {
        label: "幸运值",
        value: `${formatShort(stats.luck)}/${buffs.limits.maxLuck}`,
        details: attributeSources(luckSources, anySource(luckSources) ? `基${formatShort(base.luck)}` : undefined, ""),
        valueColor: attributeValueColor(anySource(luckSources)),
      },
      {
        label: "技能极速",
        value: stats.cooldownReductionPct === 0
          ? "0%"
          : `-${formatShort(stats.cooldownReductionPct)}%`,
        details: attributeSources([["Buff", buffLayer.cooldownReductionPct]]),
        valueColor: attributeValueColor(isVisibleValue(stats.cooldownReductionPct)),
      },
      {
        label: "当前技能冷却",
        peekLabel: "技能冷却",
        value: currentSkillsValue,
        peekValue: compactSkillsValue,
        details: [],
        valueColor: snapshot.player.skills.length > 0
          ? activeSkillColor(snapshot, snapshot.player.skills.map(({ skillId }) => skillId)) ?? RUIN.bone
          : RUIN.boneMuted,
      },
      {
        label: "经验倍率",
        value: `×${formatShort(stats.experienceGainMultiplier)}`,
        details: multiplierSources([["技", skillLayer.experienceGainMultiplier]]),
        valueColor: attributeValueColor(
          isVisibleValue(stats.experienceGainMultiplier - 1),
          snapshot,
          ["s_life"],
        ),
      },
    ],
  ];
}

function drawAttributeRow(
  context: CanvasRenderingContext2D,
  row: AttributeRow,
  x: number,
  y: number,
  width: number,
  peek: boolean,
): void {
  context.save();
  context.textBaseline = "middle";
  context.textAlign = "left";
  context.font = bodyFont(peek ? 11 : 10, 600);
  context.fillStyle = RUIN.boneMuted;
  context.fillText(peek ? row.peekLabel ?? row.label : row.label, x, y + (peek ? 15 : 8), Math.min(68, width * 0.38));
  context.textAlign = "right";
  context.font = bodyFont(peek ? 13 : 11, 800);
  context.fillStyle = row.valueColor;
  context.fillText(peek ? row.peekValue ?? row.value : row.value, x + width, y + (peek ? 15 : 8), Math.max(0, width - 64));
  if (!peek && row.details.length > 0) {
    context.textAlign = "left";
    context.font = bodyFont(8, 600);
    context.fillStyle = RUIN.goldBright;
    context.fillText(row.details.join(" "), x, y + 20, width);
  }
  context.strokeStyle = withAlpha(RUIN.ironEdge, 0.28);
  context.lineWidth = 0.6;
  context.beginPath();
  context.moveTo(x, y + ATTRIBUTE_ROW_HEIGHT - 1);
  context.lineTo(x + width, y + ATTRIBUTE_ROW_HEIGHT - 1);
  context.stroke();
  context.restore();
}

function unlockedLoadoutSummary(snapshot: BattleSnapshot): string {
  const weaponSummary = snapshot.weapons
    .map((weapon) => `${weaponShortName(weapon.weaponId)}${weapon.level}`)
    .join("·") || "未解锁";
  const skillSummary = snapshot.player.skills.map((skill) => {
    const name = skills.skills.find(({ id }) => id === skill.skillId)?.name ?? skill.skillId;
    const state = skill.phase === "cooldown"
      ? formatTime(skill.cooldownRemainingSec)
      : skill.phase === "active" ? `生效${formatTime(skill.durationRemainingSec)}` : "就绪";
    return `${name}${state}`;
  }).join("·") || "未解锁";
  return `武器：${weaponSummary} | 技能：${skillSummary}`;
}

function attributeSources(
  sources: readonly AttributeSource[],
  base?: string,
  suffix = "%",
): readonly string[] {
  const activeSources = sources
    .filter(([, value]) => isVisibleValue(value))
    .map(([name, value]) => `${name}${formatSigned(value)}${suffix}`);
  if (activeSources.length === 0) return [];
  return base ? [base, ...activeSources] : activeSources;
}

function multiplierSources(sources: readonly AttributeSource[]): readonly string[] {
  return sources
    .filter(([, value]) => formatShort(value) !== "1")
    .map(([name, value]) => `${name}×${formatShort(value)}`);
}

function isVisibleValue(value: number): boolean {
  return formatShort(value) !== "0";
}

function formatBonusPercent(value: number): string {
  return isVisibleValue(value) ? `${formatSigned(value)}%` : "0%";
}

function attributeValueColor(
  changed: boolean,
  snapshot?: BattleSnapshot,
  skillIds: readonly string[] = [],
): string {
  return activeSkillColor(snapshot, skillIds) ?? (changed ? RUIN.bone : RUIN.boneMuted);
}

function activeSkillColor(snapshot: BattleSnapshot | undefined, skillIds: readonly string[]): string | undefined {
  if (!snapshot) return undefined;
  const activeSkill = snapshot.player.skills.find(
    (skill) => skill.phase === "active" && skillIds.includes(skill.skillId),
  );
  return activeSkill ? SKILL_COLORS[activeSkill.skillId] ?? RUIN.emberHot : undefined;
}

function formatShort(value: number): string {
  const magnitude = Math.abs(value);
  const roundedMagnitude = Math.round(
    (magnitude + Number.EPSILON * Math.max(1, magnitude)) * 100,
  ) / 100;
  const rounded = Math.sign(value) * roundedMagnitude;
  return String(rounded === 0 ? 0 : rounded);
}

function formatSigned(value: number): string {
  return `${value >= 0 ? "+" : ""}${formatShort(value)}`;
}
