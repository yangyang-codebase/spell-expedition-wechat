export interface AudioContextPort {
  readonly currentTime: number;
  readonly destination: AudioNode;
  createGain(): GainNode;
  createOscillator(): OscillatorNode;
  resume(): Promise<void> | void;
  suspend?(): Promise<void> | void;
}
