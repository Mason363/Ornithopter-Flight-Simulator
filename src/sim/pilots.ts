/** Pilots made of code: one who can fly, for tests, and a beginner who is late and does too much. */
import type { Command } from "../model/radio.ts";
import { clamp } from "../model/math.ts";
import type { Session } from "./session.ts";

export interface Wish {
  /** degrees: bank to fly, nose to hold */
  bank: number;
  pitch: number;
  throttle: number;
}
export interface Skill {
  /** seconds between seeing and moving */
  late: number;
  /** stick for one degree off, and for one degree a second */
  turn: number;
  turnRate: number;
  nose: number;
  noseRate: number;
  /** moves the sticks only this often, s */
  every: number;
}
export const STEADY: Skill = { late: 0.25, turn: 0.022, turnRate: 0.006, nose: 0.03, noseRate: 0.006, every: 0.05 };
/** Half a second late, twice the stick, in jerks. */
export const BEGINNER: Skill = { late: 0.5, turn: 0.045, turnRate: 0.002, nose: 0.05, noseRate: 0.002, every: 0.25 };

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
    if (f.t >= this.next) {
      this.next = f.t + this.skill.every;
      const q = this.seen[0];
      const k = this.skill;
      this.hands = {
        roll: clamp(k.turn * (wish.bank - q.bank) - k.turnRate * q.rolling, -1, 1),
        pitch: clamp(k.nose * (wish.pitch - q.pitch) - k.noseRate * q.pitching, -1, 1),
        yaw: 0,
        throttle: clamp(wish.throttle, 0, 1),
      };
    }
    return this.hands;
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
  const throttle = clamp(level + 0.08 * low - 0.1 * f.v[2] + 0.004 * Math.abs(bank), 0.3, 1);
  return { bank, pitch: 14 + 0.2 * Math.abs(bank) + clamp(low, -3, 5), throttle };
}
