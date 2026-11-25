import buffsJson from "./buffs.json";
import gameJson from "./game.json";
import skillsJson from "./skills.json";
import talentsJson from "./talents.json";
import tasksJson from "./tasks.json";
import wavesJson from "./waves.json";
import weaponsJson from "./weapons.json";
import type { ConfigBundle, ReadonlyConfigBundle } from "./types";

const configData = {
  game: gameJson,
  waves: wavesJson,
  weapons: weaponsJson,
  buffs: buffsJson,
  skills: skillsJson,
  tasks: tasksJson,
  talents: talentsJson,
} satisfies ConfigBundle;

export const config: ReadonlyConfigBundle = configData;

export const {
  game,
  waves,
  weapons,
  buffs,
  skills,
  tasks,
  talents,
} = config;

export type {
  BuffDefinition,
  BattleEnemyTypeConfig,
  BuffsConfig,
  ConfigBundle,
  GameConfig,
  RarityWeights,
  ReadonlyConfigBundle,
  SkillDefinition,
  SkillsConfig,
  TalentDefinition,
  TalentsConfig,
  TaskDefinition,
  TasksConfig,
  WavePhase,
  WavesBossConfig,
  WavesConfig,
  WavesRewardsConfig,
  WavesSimulationConfig,
  WeaponDefinition,
  WeaponsConfig,
} from "./types";
