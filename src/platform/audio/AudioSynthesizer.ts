import type { AudioContextPort } from "./AudioContextPort";
import { waves } from "../../config";

const bossSkillAudio = waves.boss.skills.audio;

export type SoundCue =
  | "click"
  | "upgrade"
  | "chest"
  | "skill"
  | "fireball"
  | "explosion"
  | "player_hit"
  | "boss_warning"
  | "boss_fissure"
  | "boss_meteor"
  | "boss_collapse"
  | "boss_phase"
  | "boss_kill"
  | "victory"
  | "defeat";

interface Tone {
  readonly frequency: number;
  readonly durationSec: number;
  readonly waveform: OscillatorType;
}

const SOUND_CUES: Readonly<Record<SoundCue, readonly Tone[]>> = {
  click: [{ frequency: 560, durationSec: 0.045, waveform: "sine" }],
  upgrade: [
    { frequency: 520, durationSec: 0.07, waveform: "triangle" },
    { frequency: 760, durationSec: 0.1, waveform: "triangle" },
  ],
  chest: [
    { frequency: 390, durationSec: 0.08, waveform: "triangle" },
    { frequency: 620, durationSec: 0.12, waveform: "sine" },
  ],
  skill: [{ frequency: 240, durationSec: 0.16, waveform: "sawtooth" }],
  fireball: [{ frequency: 330, durationSec: 0.12, waveform: "triangle" }],
  explosion: [{ frequency: 95, durationSec: 0.24, waveform: "sawtooth" }],
  player_hit: [{ frequency: 140, durationSec: 0.13, waveform: "square" }],
  boss_warning: [{ frequency: 165, durationSec: 0.28, waveform: "sawtooth" }],
  boss_fissure: [{ frequency: bossSkillAudio.fissureFrequencyHz, durationSec: bossSkillAudio.fissureDurationSec, waveform: "triangle" }],
  boss_meteor: [{ frequency: bossSkillAudio.meteorFrequencyHz, durationSec: bossSkillAudio.meteorDurationSec, waveform: "sawtooth" }],
  boss_collapse: [
    { frequency: bossSkillAudio.collapseLowFrequencyHz, durationSec: bossSkillAudio.collapseLowDurationSec, waveform: "sine" },
    { frequency: bossSkillAudio.collapseHighFrequencyHz, durationSec: bossSkillAudio.collapseHighDurationSec, waveform: "triangle" },
  ],
  boss_phase: [
    { frequency: 70, durationSec: 0.42, waveform: "sawtooth" },
    { frequency: 110, durationSec: 0.3, waveform: "square" },
    { frequency: 220, durationSec: 0.36, waveform: "sawtooth" },
  ],
  boss_kill: [
    { frequency: 440, durationSec: 0.12, waveform: "triangle" },
    { frequency: 660, durationSec: 0.18, waveform: "triangle" },
  ],
  victory: [
    { frequency: 523, durationSec: 0.16, waveform: "sine" },
    { frequency: 659, durationSec: 0.18, waveform: "sine" },
    { frequency: 784, durationSec: 0.24, waveform: "sine" },
  ],
  defeat: [{ frequency: 185, durationSec: 0.32, waveform: "triangle" }],
};

export class AudioSynthesizer {
  private context: AudioContextPort | null | undefined;

  constructor(private readonly createContext: () => AudioContextPort | null) {}

  unlock(enabled: boolean): void {
    if (!enabled) return;
    const context = this.getContext();
    if (!context) return;
    try {
      void Promise.resolve(context.resume()).catch(() => undefined);
    } catch {
      this.context = null;
    }
  }

  suspend(): void {
    if (!this.context?.suspend) return;
    try {
      void Promise.resolve(this.context.suspend()).catch(() => undefined);
    } catch {
      this.context = null;
    }
  }

  play(cue: SoundCue, enabled: boolean): void {
    if (!enabled) return;
    const context = this.getContext();
    if (!context) return;
    try {
      void Promise.resolve(context.resume()).catch(() => undefined);
      const tones = SOUND_CUES[cue];
      let offset = 0;
      for (const tone of tones) {
        const start = context.currentTime + offset;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = tone.waveform;
        oscillator.frequency.setValueAtTime(tone.frequency, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.055, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.durationSec);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + tone.durationSec);
        offset += tone.durationSec * 0.68;
      }
    } catch {
      this.context = null;
    }
  }

  private getContext(): AudioContextPort | null {
    if (this.context !== undefined) return this.context;
    try {
      this.context = this.createContext();
    } catch {
      this.context = null;
    }
    return this.context;
  }
}
