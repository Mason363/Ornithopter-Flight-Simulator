/** Pilots made of code: one who can fly, for tests, and a beginner who is late and does too much. */
import { stickAt, type Command } from "../model/radio.ts";
import { clamp } from "../model/math.ts";
import type { Session } from "./session.ts";

export interface Wish {
  /** degrees: bank to fly, nose to hold */
  bank: number;
  /** null: the nose stick is left alone */
  pitch: number | null;
  /** the motor's, not the stick's */
  throttle: number;
  /** motor switch off */
  off?: boolean;
  /** height to hold: the pilot finds the throttle that does it */
  height?: number;
  /** turn and nose stick let go */
  free?: boolean;
}
export interface Skill {
  /** seconds between seeing and moving */
  late: number;
  /** degrees of tail for one degree off, and for one degree a second */
  turn: number;
  turnRate: number;
  nose: number;
  noseRate: number;
  /** degrees of tail against the bank for each degree of it, so that a turn does not steepen */
  against: number;
  /** moves the sticks only this often, s */
  every: number;
}
/** Gains with which pilots fly the slow solver well: small ones, the nose is mostly left alone. */
export const STEADY: Skill = {
  late: 0.3,
  turn: 0.4,
  turnRate: 0.08,
  nose: 0.25,
  noseRate: 0.05,
  against: 0.15,
  every: 0.05,
};
/** Half a second late as well, but with small corrections: what a beginner has to learn. */
export const CALM: Skill = { late: 0.5, turn: 0.35, turnRate: 0, nose: 0.1, noseRate: 0, against: 0, every: 0.25 };
/** Half a second late, twice the stick, in jerks, and no feeling for how fast it already turns. */
export const BEGINNER: Skill = { late: 0.5, turn: 0.8, turnRate: 0, nose: 0.6, noseRate: 0, against: 0, every: 0.25 };

interface Seen {
  t: number;
  pitch: number;
  bank: number;
  rolling: number;
  pitching: number;
}

export class Pilot {
  private readonly seen: Seen[] = [];
  private readonly skill: Skill;
  private next = 0;
  private throttle = 0;
  private found = 0;
  private hands: Command = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  constructor(skill: Skill) {
    this.skill = skill;
  }
  /** Sticks for this moment. Pilots see the bird's swing over a beat, not the shake within it. */
  fly(s: Session, wish: Wish): Command {
    const f = s.flight;
    const [pitch, bank] = f.angles();
    const old = this.seen[this.seen.length - 1];
    const dt = old ? f.t - old.t : 0;
    if (!old || dt > 0) {
      const a = clamp(dt / 0.15, 0, 1);
      const p = old ? old.pitch + a * (pitch - old.pitch) : pitch;
      const b = old ? old.bank + a * (bank - old.bank) : bank;
      this.seen.push({
        t: f.t,
        pitch: p,
        bank: b,
        pitching: old && dt ? (p - old.pitch) / dt : 0,
        rolling: old && dt ? (b - old.bank) / dt : 0,
      });
    }
    while (this.seen.length > 2 && this.seen[1].t <= f.t - this.skill.late) this.seen.shift();
    // the throttle thumb is slow, except to shut it
    const slow = old && wish.throttle > 0 ? clamp(dt / 0.8, 0, 1) : 1;
    if (wish.height !== undefined)
      this.found = clamp(this.found + 0.015 * dt * clamp(wish.height - f.p[2], -5, 5), -0.4, 0.2);
    this.throttle += slow * (clamp(wish.throttle + this.found, 0, 1) - this.throttle);
    if (f.t >= this.next) {
      this.next = f.t + this.skill.every;
      const q = this.seen[0];
      const k = this.skill;
      const t = s.bird.throws;
      const nose = wish.pitch === null ? 0 : k.nose * (wish.pitch - q.pitch) - k.noseRate * q.pitching;
      this.hands = {
        roll: clamp((k.turn * (wish.bank - q.bank) - k.turnRate * q.rolling - k.against * q.bank) / t.roll, -1, 1),
        pitch: clamp(nose / t.nose, -1, 1),
        yaw: 0,
        throttle: stickAt(s.bird, this.throttle),
      };
    }
    s.run = !wish.off;
    return wish.free ? { ...this.hands, roll: 0, pitch: 0 } : this.hands;
  }
}

/** Shortest way from one heading to another, degrees. */
export const turnTo = (from: number, to: number): number => {
  const d = (to - from) % 360;
  return d > 180 ? d - 360 : d < -180 ? d + 360 : d;
};
/** Heading from a place to another place ahead / to the right of the pilot. */
export function headingTo(s: Session, ahead: number, right: number): number {
  const { p } = s.flight;
  return (Math.atan2(right - p[1], p[0] + ahead) * 180) / Math.PI;
}
/** Bank that turns to a heading, throttle that keeps a height. */
export function steer(s: Session, heading: number, height: number, level: number, most = 25): Wish {
  const f = s.flight;
  const off = turnTo(f.angles()[2], heading);
  const bank = clamp(off * 0.6, -most, most);
  const low = height - f.p[2];
  const throttle = clamp(level + 0.05 * low - 0.08 * f.v[2] + 0.004 * Math.abs(bank), 0.35, 1);
  return { bank, pitch: 14 + 0.2 * Math.abs(bank) + clamp(low, -3, 4), throttle, height };
}
