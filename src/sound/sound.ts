/** Motor and wings, made on the spot. Quieter with the distance, as outdoors. */
import type { Flight } from "../model/flight.ts";
import { clamp } from "../model/math.ts";

export class Sound {
  private context: AudioContext | null = null;
  private motor!: OscillatorNode;
  private motorGain!: GainNode;
  private wingGain!: GainNode;
  private wingTone!: BiquadFilterNode;
  private all!: GainNode;

  /** Browsers allow sound only after a click or a key. */
  wake(): void {
    if (this.context) {
      if (this.context.state === "suspended") void this.context.resume();
      return;
    }
    if (typeof AudioContext === "undefined") return;
    const c = (this.context = new AudioContext());
    this.all = c.createGain();
    this.all.gain.value = 0;
    this.all.connect(c.destination);
    this.motor = c.createOscillator();
    this.motor.type = "sawtooth";
    const soft = c.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 2200;
    this.motorGain = c.createGain();
    this.motor.connect(soft).connect(this.motorGain).connect(this.all);
    this.motor.start();
    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noise.getChannelData(0);
    let seed = 1;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 16807) % 2147483647;
      d[i] = (seed / 2147483647) * 2 - 1;
    }
    const air = c.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    this.wingTone = c.createBiquadFilter();
    this.wingTone.type = "bandpass";
    this.wingTone.frequency.value = 220;
    this.wingTone.Q.value = 0.7;
    this.wingGain = c.createGain();
    air.connect(this.wingTone).connect(this.wingGain).connect(this.all);
    air.start();
  }

  update(f: Flight | null, volume: number, silent: boolean): void {
    const c = this.context;
    if (!c) return;
    const t = c.currentTime;
    const set = (p: AudioParam, v: number, slow = 0.03) => p.setTargetAtTime(v, t, slow);
    if (!f || silent || volume <= 0) {
      set(this.all.gain, 0, 0.05);
      return;
    }
    const far = Math.hypot(f.p[0], f.p[1], f.p[2] - 1.7);
    set(this.all.gain, volume * clamp(4 / Math.max(far, 2), 0, 1), 0.05);
    const turns = Math.abs(f.crankSpeed) / 2 / Math.PI;
    // the gears' teeth sing: 15 teeth on the pinion shafts for every quarter turn of the crank
    set(this.motor.frequency, clamp(turns * 60, 20, 4000));
    set(this.motorGain.gain, 0.05 * clamp(turns / 6, 0, 1) + 0.0006 * clamp(f.watts, 0, 200));
    const beat = Math.abs(f.wingAngle(f.crank)[1] * f.crankSpeed);
    set(this.wingGain.gain, clamp(beat / 25, 0, 1) ** 2 * 1.4, 0.01);
    set(this.wingTone.frequency, 160 + 12 * beat, 0.02);
  }
}
