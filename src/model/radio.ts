/** From sticks to tail halves and throttle: mixing, the radio's delay, the servos. */
import type { Bird } from "./bird.ts";
import { clamp } from "./math.ts";

/** What the pilot asks for. Sticks from -1 to 1: roll right, nose up, yaw right; throttle 0 to 1. */
export interface Command {
  roll: number;
  pitch: number;
  yaw: number;
  throttle: number;
}
/** The two tail channels as the radio mixes them, -1 (full down) to 1 (full up), and the throttle. */
export interface Mixed {
  right: number;
  left: number;
  throttle: number;
}

export const RADIO_DELAY = 0.04;

/** Tail angles, degrees, for the sticks: both halves for the nose, opposite ways for the turn. */
export function mixTail(bird: Bird, c: Command): [number, number] {
  const t = bird.throws;
  const nose = t.middle + (c.pitch > 0 ? c.pitch * (t.up - t.middle) : c.pitch * (t.middle - t.down));
  const turn = clamp(c.roll + c.yaw, -1, 1) * t.roll;
  return [clamp(nose + turn, t.down, t.up), clamp(nose - turn, t.down, t.up)];
}

/** Tail angle of one half for a channel that was mixed in the radio. */
export function channelToTail(bird: Bird, channel: number): number {
  const t = bird.throws;
  return t.middle + (channel > 0 ? channel * (t.up - t.middle) : channel * (t.middle - t.down));
}

/** Radio delay, then a servo that turns at its own speed and ignores very small changes. */
export class Servos {
  readonly angle: [number, number];
  throttle = 0;
  private readonly line: { t: number; right: number; left: number; throttle: number }[] = [];
  private readonly goal: [number, number];
  private t = 0;
  private readonly bird: Bird;
  private readonly delay: number;

  constructor(bird: Bird, delay = RADIO_DELAY) {
    this.bird = bird;
    this.delay = delay;
    this.angle = [bird.throws.middle, bird.throws.middle];
    this.goal = [...this.angle];
  }
  set(right: number, left: number, throttle: number): void {
    this.angle[0] = this.goal[0] = right;
    this.angle[1] = this.goal[1] = left;
    this.throttle = throttle;
    this.line.length = 0;
  }
  step(dt: number, right: number, left: number, throttle: number): void {
    this.t += dt;
    this.line.push({ t: this.t + this.delay, right, left, throttle });
    while (this.line.length && this.line[0].t <= this.t + 1e-9) {
      const a = this.line.shift()!;
      const { gap } = this.bird.servo;
      if (Math.abs(a.right - this.goal[0]) >= gap) this.goal[0] = a.right;
      if (Math.abs(a.left - this.goal[1]) >= gap) this.goal[1] = a.left;
      this.throttle = a.throttle;
    }
    const most = this.bird.servo.speed * dt;
    for (const k of [0, 1] as const) this.angle[k] += clamp(this.goal[k] - this.angle[k], -most, most);
  }
}
