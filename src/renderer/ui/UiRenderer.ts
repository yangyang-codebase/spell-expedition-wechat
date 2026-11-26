import { buffs, game, skills, weapons } from "../../config";
import type { BattleModal, BattleSnapshot, BattleWeaponSnapshot } from "../../core/battle";
import type { UpgradeCard } from "../../core/progression";
import type { UiLayout, UiPoint, UiRect, UiSkillButton, UiViewport } from "./UiLayout";
import { calculateUiLayout } from "./UiLayout";
import type { UiInputController } from "./UiInputController";

const EDGE = 12;
const RARITY_COLORS = {
  common: "#e5edf8",
  rare: "#63c8ff",
  epic: "#c895ff",
  legendary: "#ffd36b",
} as const;
const SKILL_COLORS: Readonly<Record<string, string>> = {
  s_demon: "#ff62dc",
  s_holy: "#ffe178",
  s_life: "#9bff62",
};
const WEAPON_COLORS: Readonly<Record<string, string>> = {
  w_missile: "#ff67d7",
  w_fireball: "#ff7a36",
  w_pulse: "#bb73ff",
  w_meteor: "#ff9860",
  w_sword: "#b4edff",
  w_beam: "#f3fbff",
};
const SKILL_SUMMARIES: Readonly<Record<string, (level: number) => string>> = {
  s_demon: (level) => {
    const values = skills.skills.find((skill) => skill.id === "s_demon")?.effectsPerPlayerLevelPct;
    return values
      ? `Lv.${level} 按等级强化攻速、伤害、暴击与移速`
      : "";
  },
  s_holy: (level) => {
    const skill = skills.skills.find((entry) => entry.id === "s_holy");
    return skill
      ? `${skill.damageReductionPct}% 减伤 · 每级吸血 ${skill.lifestealPctPerPlayerLevel}% · 反伤 ${skill.reflection?.maxLayers} 层`
      : "";
  },
  s_life: (level) => {
    const skill = skills.skills.find((entry) => entry.id === "s_life");
    return skill
      ? `经验 ×${skill.experienceGainMultiplierPct ? skill.experienceGainMultiplierPct / 100 : 1} · 召唤 ${Math.min(level, skill.carnivorousPlant?.maxRenderedEntities ?? 0)} 棵食人花`
      : "";
  },
};

export interface UiRenderOptions {
  /** Supply the live count from the battle owner until it becomes part of BattleSnapshot. */
  readonly killCount?: number;
}

export class UiRenderer {
  private viewport: UiViewport;
  private lastSnapshot: BattleSnapshot | undefined;

  constructor(
    private readonly context: CanvasRenderingContext2D,
    viewport: UiViewport,
  ) {
    this.viewport = viewport;
  }

  resize(viewport: UiViewport): void {
    this.viewport = viewport;
  }

  getLayout(snapshot: BattleSnapshot): UiLayout {
    return calculateUiLayout(this.viewport, snapshot);
  }

  render(
    snapshot: BattleSnapshot,
    input: UiInputController,
    options: UiRenderOptions = {},
  ): UiLayout {
    const layout = this.getLayout(snapshot);
    input.setLayout(layout);
    const context = this.context;
    context.save();
    context.setTransform(layout.pixelScale, 0, 0, layout.pixelScale, 0, 0);
    context.globalAlpha = 1;
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.font = "12px system-ui, sans-serif";
    this.lastSnapshot = snapshot;
    this.drawHud(snapshot, layout, options.killCount ?? snapshot.result?.killCount);
    if (layout.modal) this.drawModal(layout.modal.modal, layout.modal.rect, layout);
    if (!layout.modal && input.joystick) this.drawJoystick(input.joystick);
    context.restore();
    return layout;
  }

  private drawHud(snapshot: BattleSnapshot, layout: UiLayout, killCount: number | undefined): void {
    const context = this.context;
    const { x, y, width } = layout.hud;
    roundedRect(context, x, y, width, layout.hud.height, 10);
    context.fillStyle = "rgba(13, 17, 31, 0.93)";
    context.fill();
    context.strokeStyle = "rgba(86, 121, 177, 0.62)";
    context.lineWidth = 1;
    context.stroke();

    context.fillStyle = "#ecf5ff";
    context.font = "600 11px system-ui, sans-serif";
    context.fillText(`HP ${Math.ceil(snapshot.player.currentHp)} / ${Math.ceil(snapshot.player.maxHp)}`, x + EDGE, y + 10);
    context.textAlign = "right";
    context.fillStyle = "#9bb4d9";
    const timeLabel = snapshot.elapsedSeconds < game.finalBossSpawnSec
      ? `Boss ${formatTime(game.finalBossSpawnSec - snapshot.elapsedSeconds)}`
      : "BOSS 战";
    context.fillText(timeLabel, x + width - EDGE, y + 10);
    context.textAlign = "left";
    drawBar(
      context,
      x + EDGE,
      y + 19,
      width - EDGE * 2,
      6,
      snapshot.player.currentHp / snapshot.player.maxHp,
      "#ff547a",
      "rgba(55, 27, 48, 0.95)",
    );

    context.fillStyle = "#c6d6f2";
    context.fillText(`Lv.${snapshot.player.level}`, x + EDGE, y + 39);
    context.fillStyle = "#8899bb";
    context.font = "10px system-ui, sans-serif";
    context.fillText(
      `击杀 ${killCount ?? "—"}   生存 ${formatTime(snapshot.elapsedSeconds)}`,
      x + 55,
      y + 39,
    );
    drawBar(
      context,
      x + EDGE,
      y + 48,
      width - EDGE * 2,
      5,
      snapshot.player.experience / snapshot.player.experienceToNextLevel,
      "#5ee8d2",
      "rgba(27, 55, 60, 0.95)",
    );

    let chipX = x + EDGE;
    for (const weapon of snapshot.weapons) {
      if (chipX + 42 > x + width - EDGE) break;
      this.drawWeaponChip(weapon, chipX, y + 60);
      chipX += 44;
    }

    this.drawPauseButton(layout);
    if (layout.task) this.drawTaskBanner(snapshot, layout.task);
    for (const button of layout.skills) this.drawSkillButton(button);
  }

  private drawWeaponChip(weapon: BattleWeaponSnapshot, x: number, y: number): void {
    const context = this.context;
    context.save();
    roundedRect(context, x, y, 40, 23, 5);
    context.fillStyle = "rgba(33, 40, 62, 0.82)";
    context.fill();
    context.strokeStyle = WEAPON_COLORS[weapon.weaponId] ?? "#b7c6dd";
    context.globalAlpha = 0.75;
    context.stroke();
    context.globalAlpha = 1;
    context.fillStyle = WEAPON_COLORS[weapon.weaponId] ?? "#dce8fa";
    context.fillRect(x + 3, y + 4, 3, 15);
    context.fillStyle = "#e4eafb";
    context.font = "9px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(weaponShortName(weapon.weaponId) + weapon.level, x + 22, y + 11.5);
    context.restore();
  }

  private drawPauseButton(layout: UiLayout): void {
    const context = this.context;
    const { rect } = layout.pause;
    roundedRect(context, rect.x, rect.y, rect.width, rect.height, 9);
    context.fillStyle = "rgba(26, 35, 55, 0.96)";
    context.fill();
    context.strokeStyle = "#8aaddc";
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = "#e9f4ff";
    context.font = "12px system-ui, sans-serif";
    context.textAlign = "center";
    context.fillText("Ⅱ", rect.x + rect.width / 2, rect.y + rect.height / 2);
    context.textAlign = "left";
  }

  private drawTaskBanner(snapshot: BattleSnapshot, rect: UiRect): void {
    const task = snapshot.task;
    if (!task) return;
    const context = this.context;
    roundedRect(context, rect.x, rect.y, rect.width, rect.height, 8);
    context.fillStyle = "rgba(19, 15, 35, 0.92)";
    context.fill();
    context.strokeStyle = task.currentHealth !== undefined ? "#7d9cff" : "#ac78e8";
    context.stroke();
    context.fillStyle = "#f0e9ff";
    context.font = "600 10px system-ui, sans-serif";
    context.fillText(task.name, rect.x + EDGE, rect.y + 12);
    context.textAlign = "right";
    context.fillStyle = "#c2b7df";
    context.font = "10px system-ui, sans-serif";
    const progress = task.currentHealth !== undefined && task.maxHealth !== undefined
      ? `HP ${Math.ceil(task.currentHealth)} / ${Math.ceil(task.maxHealth)}`
      : task.currentKills !== undefined && task.requiredKills !== undefined
        ? `${task.currentKills} / ${task.requiredKills}`
        : `${Math.round(taskProgressRatio(task) * 100)}%`;
    context.fillText(formatTime(task.secondsRemaining), rect.x + rect.width - EDGE, rect.y + 12);
    context.textAlign = "left";
    context.fillText(progress, rect.x + EDGE + 88, rect.y + 12);
    drawBar(
      context,
      rect.x + EDGE,
      rect.y + 25,
      rect.width - EDGE * 2,
      5,
      taskProgressRatio(task),
      "#ad7aff",
      "rgba(49, 34, 70, 0.9)",
    );
  }

  private drawSkillButton(button: UiSkillButton): void {
    const context = this.context;
    const { center, radius, skill } = button;
    const color = SKILL_COLORS[skill.skillId] ?? "#84c9ff";
    context.save();
    context.globalAlpha = skill.phase === "cooldown" ? 0.56 : 1;
    context.fillStyle = "rgba(12, 17, 31, 0.95)";
    context.beginPath();
    context.arc(center.x, center.y, radius, 0, Math.PI * 2);
    context.fill();
    context.lineWidth = skill.phase === "ready" ? 2.5 : 1.5;
    context.strokeStyle = color;
    context.beginPath();
    context.arc(center.x, center.y, radius - 1, -Math.PI / 2, Math.PI * 1.5);
    context.stroke();
    if (skill.phase === "active") {
      const definition = skills.skills.find((entry) => entry.id === skill.skillId);
      const ratio = definition
        ? skill.durationRemainingSec / definition.durationSec
        : 0;
      context.lineWidth = 3;
      context.beginPath();
      context.arc(center.x, center.y, radius - 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(ratio, 0, 1));
      context.stroke();
      context.fillStyle = color;
      context.font = "600 11px system-ui, sans-serif";
      context.textAlign = "center";
      context.fillText(formatTime(skill.durationRemainingSec), center.x, center.y + 3);
    } else if (skill.phase === "cooldown") {
      context.fillStyle = "rgba(5, 8, 17, 0.62)";
      context.beginPath();
      context.arc(center.x, center.y, radius - 3, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#b5c1d6";
      context.font = "600 10px system-ui, sans-serif";
      context.textAlign = "center";
      context.fillText(formatTime(skill.cooldownRemainingSec), center.x, center.y + 2);
    } else {
      const name = skills.skills.find((entry) => entry.id === skill.skillId)?.name ?? skill.skillId;
      context.fillStyle = "#f5f7ff";
      context.font = "600 10px system-ui, sans-serif";
      context.textAlign = "center";
      context.fillText(name, center.x, center.y + 3);
    }
    if (skill.skillId === "s_holy" && skill.phase === "active" && skill.reflectionLayers > 0) {
      context.fillStyle = "#fff1ae";
      context.font = "700 9px system-ui, sans-serif";
      context.textAlign = "center";
      context.fillText(String(skill.reflectionLayers), center.x + radius - 4, center.y - radius + 4);
    }
    context.restore();
    context.textAlign = "left";
  }

  private drawJoystick(joystick: { readonly center: UiPoint; readonly movement: UiPoint }): void {
    const context = this.context;
    context.save();
    context.globalAlpha = 0.28;
    context.fillStyle = "rgba(102, 189, 255, 0.08)";
    context.strokeStyle = "#86dcff";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(joystick.center.x, joystick.center.y, 38, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.globalAlpha = 0.48;
    context.fillStyle = "rgba(196, 241, 255, 0.72)";
    context.beginPath();
    context.arc(
      joystick.center.x + joystick.movement.x * 24,
      joystick.center.y + joystick.movement.y * 24,
      14,
      0,
      Math.PI * 2,
    );
    context.fill();
    context.restore();
  }

  private drawModal(modal: BattleModal, rect: UiRect, layout: UiLayout): void {
    const context = this.context;
    context.fillStyle = "rgba(1, 3, 10, 0.78)";
    context.fillRect(0, 0, layout.width, layout.height);
    roundedRect(context, rect.x, rect.y, rect.width, rect.height, 14);
    context.fillStyle = "rgba(13, 17, 34, 0.98)";
    context.fill();
    context.lineWidth = 1.5;
    context.strokeStyle = modal.type === "treasure_choice" ? "#f0c86f" : "#91aaff";
    context.stroke();
    context.textAlign = "center";
    context.fillStyle = "#f4f6ff";
    context.font = "700 16px system-ui, sans-serif";

    switch (modal.type) {
      case "upgrade_choice":
      case "treasure_choice":
        context.fillText(
          modal.type === "treasure_choice" ? "暗金宝箱 · 任选其一" : "升级 · 任选其一",
          rect.x + rect.width / 2,
          rect.y + 30,
        );
        modal.cards.forEach((card, index) => {
          const y = rect.y + 62 + index * 78;
          this.drawUpgradeCard(card, y, rect);
        });
        break;
      case "skill_choice":
        context.fillText(`Lv.${modal.playerLevel} · 选择主动技能`, rect.x + rect.width / 2, rect.y + 30);
        modal.availableSkillIds.slice(0, modal.choiceCount).forEach((skillId, index) => {
          this.drawSkillCard(skillId, index, rect);
        });
        break;
      case "pause":
        context.fillText("已暂停", rect.x + rect.width / 2, rect.y + 30);
        this.drawActionLabels(["继续游戏", "重新开始", "返回主菜单"], rect);
        break;
      case "settlement":
        this.drawSettlement(modal, rect);
        break;
    }
    context.textAlign = "left";
  }

  private drawUpgradeCard(
    card: UpgradeCard,
    y: number,
    modalRect: { readonly x: number; readonly width: number },
  ): void {
    const context = this.context;
    const cardRect = { x: modalRect.x + EDGE, y, width: modalRect.width - EDGE * 2, height: 70 };
    roundedRect(context, cardRect.x, cardRect.y, cardRect.width, cardRect.height, 8);
    const color = card.type === "weapon"
      ? WEAPON_COLORS[card.weaponId] ?? "#d7e5ff"
      : RARITY_COLORS[card.rarity];
    context.fillStyle = "rgba(28, 35, 57, 0.95)";
    context.fill();
    context.strokeStyle = color;
    context.lineWidth = card.type === "weapon" ? 2 : 1.2;
    context.stroke();
    context.textAlign = "left";
    context.fillStyle = color;
    context.font = "600 12px system-ui, sans-serif";
    context.fillText(card.name, cardRect.x + 10, cardRect.y + 19);
    context.fillStyle = "#aab8d2";
    context.font = "10px system-ui, sans-serif";
    const description = card.type === "weapon" ? this.weaponUpgradeDescription(card.weaponId) : buffDescription(card.buffId, card.rarity);
    context.fillText(description, cardRect.x + 10, cardRect.y + 43);
  }

  private weaponUpgradeDescription(weaponId: string): string {
    const current = this.lastSnapshot?.weapons.find((weapon) => weapon.weaponId === weaponId)?.level;
    const initialLevel = weapons.weapons.find((weapon) => weapon.id === weaponId)?.startsAtLevel ?? 1;
    return current
      ? `Lv.${current} → Lv.${current + 1} · 伤害×${weapons.growth.damageMultiplierPerLevel}  面积×${weapons.growth.areaMultiplierPerLevel}`
      : `获得武器 · Lv.${initialLevel}`;
  }

  private drawSkillCard(skillId: string, index: number, rect: { readonly x: number; readonly width: number; readonly y: number }): void {
    const definition = skills.skills.find((skill) => skill.id === skillId);
    if (!definition) return;
    const context = this.context;
    const y = rect.y + 62 + index * 90;
    roundedRect(context, rect.x + EDGE, y, rect.width - EDGE * 2, 82, 8);
    context.fillStyle = "rgba(28, 35, 57, 0.95)";
    context.fill();
    context.strokeStyle = SKILL_COLORS[skillId] ?? "#a9d8ff";
    context.stroke();
    context.textAlign = "left";
    context.fillStyle = SKILL_COLORS[skillId] ?? "#e4edff";
    context.font = "600 13px system-ui, sans-serif";
    context.fillText(definition.name, rect.x + EDGE + 10, y + 20);
    context.fillStyle = "#bdc8dc";
    context.font = "10px system-ui, sans-serif";
    context.fillText(
      `持续 ${definition.durationSec}s · 冷却 ${this.lastSnapshot?.player.stats.activeSkillCooldownSec ?? skills.cooldown.baseSec}s`,
      rect.x + EDGE + 10,
      y + 41,
    );
    context.fillText(SKILL_SUMMARIES[skillId]?.(this.lastSnapshot?.player.level ?? 1) ?? "", rect.x + EDGE + 10, y + 62);
  }

  private drawActionLabels(labels: readonly string[], rect: { readonly x: number; readonly y: number; readonly width: number }): void {
    const context = this.context;
    labels.forEach((label, index) => {
      const y = rect.y + 62 + index * 56;
      roundedRect(context, rect.x + EDGE, y, rect.width - EDGE * 2, 48, 7);
      context.fillStyle = "rgba(31, 41, 68, 0.96)";
      context.fill();
      context.strokeStyle = "#7997c6";
      context.stroke();
      context.fillStyle = "#e9efff";
      context.font = "600 12px system-ui, sans-serif";
      context.textAlign = "center";
      context.fillText(label, rect.x + rect.width / 2, y + 24);
    });
  }

  private drawSettlement(
    modal: Extract<BattleModal, { type: "settlement" }>,
    rect: { readonly x: number; readonly y: number; readonly width: number },
  ): void {
    const context = this.context;
    const result = modal.result;
    context.fillStyle = result.outcome === "victory" ? "#ffe38a" : "#ff8197";
    context.textAlign = "center";
    context.font = "700 16px system-ui, sans-serif";
    context.fillText(result.outcome === "victory" ? "胜利" : "本局结束", rect.x + rect.width / 2, rect.y + 30);
    context.fillStyle = "#c8d4eb";
    context.font = "10px system-ui, sans-serif";
    context.fillText(
      `生存 ${formatTime(result.survivalSeconds)} · Lv.${result.finalLevel} · 击杀 ${result.killCount} · 金币 +${result.metaGoldEarned}`,
      rect.x + rect.width / 2,
      rect.y + 60,
    );

    const sourceRows = [
      ["武器总伤害", result.damageSharePct.weapon, "#7ce7ff"],
      ["圣御反伤", result.damageSharePct.reflection, "#ffe28a"],
      ["食人花", result.damageSharePct.plant, "#a6ff76"],
    ] as const;
    let row = 0;
    for (const [label, share, color] of sourceRows) {
      this.drawDamageRow(label, share, color, rect, rect.y + 88 + row * 22);
      row += 1;
    }
    for (const weapon of weapons.weapons) {
      const share = result.weaponDamageSharePct[weapon.id];
      if (share === undefined || share <= 0) continue;
      this.drawDamageRow(weapon.name, share, WEAPON_COLORS[weapon.id] ?? "#bcd2f1", rect, rect.y + 88 + row * 22);
      row += 1;
    }
    this.drawActionLabels(["再来一局", "返回主菜单"], { ...rect, y: rect.y + 232 });
  }

  private drawDamageRow(
    label: string,
    share: number,
    color: string,
    rect: { readonly x: number; readonly width: number },
    y: number,
  ): void {
    const context = this.context;
    context.textAlign = "left";
    context.fillStyle = "#cbd6e9";
    context.font = "9px system-ui, sans-serif";
    context.fillText(label, rect.x + EDGE, y);
    context.textAlign = "right";
    context.fillText(`${Math.round(share)}%`, rect.x + rect.width - EDGE, y);
    drawBar(context, rect.x + EDGE, y + 7, rect.width - EDGE * 2, 4, share / 100, color, "rgba(34, 42, 61, 0.9)");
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

function drawBar(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  ratio: number,
  fill: string,
  background: string,
): void {
  roundedRect(context, x, y, width, height, height / 2);
  context.fillStyle = background;
  context.fill();
  roundedRect(context, x, y, Math.max(0, width * clamp(ratio, 0, 1)), height, height / 2);
  context.fillStyle = fill;
  context.fill();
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

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r);
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function formatTime(seconds: number): string {
  const remaining = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(remaining / 60);
  return `${minutes}:${String(remaining % 60).padStart(2, "0")}`;
}
