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
  /** the radio raises the tail itself when the left stick goes down */
  lifts?: boolean;
}

/** The left stick counts as at its bottom or top: trims and worn sticks do not always reach the ends. */
export const BOTTOM = 0.1;
export const TOP = 0.9;

export const RADIO_DELAY = 0.04;

/** Motor, 0 to 1, for the left stick, and the other way round. */
export function motorAt(bird: Bird, stick: number): number {
  const c = bird.radio.throttle;
  const at = clamp(stick, 0, 1) * (c.length - 1);
  const i = Math.min(Math.floor(at), c.length - 2);
  return c[i] + (c[i + 1] - c[i]) * (at - i);
}
export function stickAt(bird: Bird, motor: number): number {
  const c = bird.radio.throttle;
  if (motor <= c[0]) return 0;
  const i = c.findIndex((v) => v >= motor);
  return i < 0 ? 1 : (i - 1 + (motor - c[i - 1]) / (c[i] - c[i - 1])) / (c.length - 1);
}
/** Degrees both halves rise with the left stick in its lower half. */
const liftAt = (bird: Bird, stick: number) => bird.radio.lift * clamp(1 - 2 * stick, 0, 1);

/** Tail angles, degrees, for the sticks: both halves for the nose, opposite ways for the turn. */
export function mixTail(bird: Bird, c: Command): [number, number] {
  const t = bird.throws;
  const nose = t.middle + c.pitch * t.nose + liftAt(bird, c.throttle);
  const turn = clamp(c.roll + c.yaw, -1, 1) * t.roll;
  return [clamp(nose + turn, t.down, t.up), clamp(nose - turn, t.down, t.up)];
}

/** Tail angles for channels that were mixed in the radio: their ends are both sticks full over. */
export function channelsToTail(bird: Bird, m: Mixed): [number, number] {
  const t = bird.throws;
  const lift = m.lifts ? 0 : liftAt(bird, m.throttle);
  const one = (channel: number) => clamp(t.middle + channel * (t.nose + t.roll) + lift, t.down, t.up);
  return [one(m.right), one(m.left)];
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
