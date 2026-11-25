import { skills as skillsConfig } from "../../config";
import {
  calculatePlayerStats,
  type PlayerStatsInput,
  type PlayerStatsSnapshot,
} from "./PlayerStats";

export class PlayerStatsState {
  private input: PlayerStatsInput;
  private currentStats: PlayerStatsSnapshot;
  private currentHealth: number;

  constructor(input: PlayerStatsInput, initialCurrentHp?: number) {
    this.input = input;
    this.currentStats = calculatePlayerStats(input);
    this.currentHealth = this.clampHealth(initialCurrentHp ?? this.currentStats.maxHp);
  }

  get playerLevel(): number {
    return this.input.playerLevel;
  }

  get stats(): PlayerStatsSnapshot {
    return this.currentStats;
  }

  get maxHp(): number {
    return this.currentStats.maxHp;
  }

  get currentHp(): number {
    return this.currentHealth;
  }

  get activeSkillIds(): readonly string[] {
    return this.input.activeSkillIds ?? [];
  }

  updateInput(input: PlayerStatsInput): void {
    const previousMaxHp = this.currentStats.maxHp;
    const wasAlive = this.currentHealth > 0;
    const healthRatio = wasAlive ? this.currentHealth / previousMaxHp : 0;
    this.input = input;
    this.currentStats = calculatePlayerStats(input);

    if (this.currentStats.maxHp !== previousMaxHp) {
      if (wasAlive && skillsConfig.healthScaling.preserveCurrentHpRatioOnStateChange) {
        const scaledHealth = healthRatio * this.currentStats.maxHp;
        const minHealth = skillsConfig.healthScaling.minimumCurrentHp;
        this.currentHealth = Math.min(
          this.currentStats.maxHp,
          Math.max(minHealth, Math.ceil(scaledHealth)),
        );
      } else if (!wasAlive) {
        this.currentHealth = 0;
      } else {
        this.currentHealth = this.clampHealth(this.currentHealth);
      }
    }
  }

  setActiveSkills(activeSkillIds: readonly string[]): void {
    this.updateInput({ ...this.input, activeSkillIds: [...activeSkillIds] });
  }

  setCurrentHp(currentHp: number): void {
    if (!Number.isFinite(currentHp) || currentHp < 0) {
      throw new RangeError("currentHp must be a non-negative finite number");
    }
    this.currentHealth = this.clampHealth(currentHp);
  }

  heal(amount: number): number {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new RangeError("healing amount must be a non-negative finite number");
    }
    if (this.currentHealth === 0) {
      return 0;
    }
    const restored = Math.min(amount, this.maxHp - this.currentHealth);
    this.currentHealth += restored;
    return restored;
  }

  applyDamage(amount: number): number {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new RangeError("damage amount must be a non-negative finite number");
    }
    const applied = Math.min(amount, this.currentHealth);
    this.currentHealth -= applied;
    return applied;
  }

  private clampHealth(value: number): number {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError("currentHp must be a non-negative finite number");
    }
    return Math.min(this.currentStats.maxHp, value);
  }
}
