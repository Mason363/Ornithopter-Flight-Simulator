/** Calibration: sticks are found by moving them. Also finds out whether the radio already mixes the tail. */
import { axisMap, type AxisMap, type Profile, type Raw } from "./profile.ts";

export type Step = "rest" | "ends" | "throttle" | "roll" | "pitch" | "yaw" | "done";
export const SAY: Record<Step, string> = {
  rest: "Throttle to the bottom, let go of the other stick, then Next.",
  ends: "Move both sticks round all their ends a few times, then Next.",
  throttle: "Throttle all the way up.",
  roll: "Turn stick all the way to the right.",
  pitch: "Pull the nose stick all the way back, toward you.",
  yaw: "Rudder stick all the way to the right. No rudder: Skip.",
  done: "Done.",
};
const ORDER: Step[] = ["rest", "ends", "throttle", "roll", "pitch", "yaw", "done"];

/** Share of its travel an axis must go, and how long it must stay there. */
const FAR = 0.6;
/** From rest in the middle half the travel is all there is, and half of that when the radio mixes two sticks. */
const FROM_REST = 0.2;
const LONG = 0.35;
/** A second axis that moves this much with the first: the radio mixes. */
const WITH = 0.3;

export class Calibrator {
  step: Step = "rest";
  /** in words, when something went wrong */
  problem = "";
  private readonly name: string;
  private readonly old: Profile;
  private rest: number[] = [];
  private min: number[] = [];
  private max: number[] = [];
  private base: number[] = [];
  private since = 0;
  private waiting = false;
  private readonly found: Partial<Record<"throttle" | "roll" | "pitch" | "yaw", AxisMap>> = {};
  private right: number[] = [];
  private back: number[] = [];

  constructor(old: Profile) {
    this.old = old;
    this.name = old.name;
  }

  /** Every reading, with the seconds since the last. */
  feed(raw: Raw, dt: number): void {
    const a = raw.axes;
    if (this.step === "rest" || this.step === "done") {
      this.rest = [...a];
      return;
    }
    if (this.step === "ends") {
      if (!this.min.length) [this.min, this.max] = [[...a], [...a]];
      a.forEach((v, i) => {
        this.min[i] = Math.min(this.min[i], v);
        this.max[i] = Math.max(this.max[i], v);
      });
      return;
    }
    const share = a.map((v, i) => (v - this.base[i]) / Math.max(this.max[i] - this.min[i], 0.2));
    // the last stick has to come back first, except the throttle, which stays
    if (this.waiting) {
      if (share.every((s, i) => Math.abs(s) < 0.15 || i === this.found.throttle?.axis)) this.waiting = false;
      return;
    }
    const taken = Object.values(this.found).map((m) => m.axis);
    let best = -1;
    share.forEach((s, i) => {
      const used = taken.includes(i) && !(this.step === "pitch" && this.mixedSoFar && i !== this.found.throttle?.axis);
      if (!used && (best < 0 || Math.abs(s) > Math.abs(share[best]))) best = i;
    });
    const need = this.step === "throttle" ? FAR : FROM_REST;
    if (best < 0 || Math.abs(share[best]) < need) {
      this.since = 0;
      return;
    }
    this.since += dt;
    if (this.since < LONG) return;
    this.take(best, share);
  }

  private get mixedSoFar(): boolean {
    const big = Math.max(...this.right.map(Math.abs));
    return this.right.filter((s) => Math.abs(s) > WITH * big && Math.abs(s) > 0.08).length === 2;
  }

  private take(axis: number, share: number[]): void {
    this.since = 0;
    const map = axisMap(axis, share[axis] < 0, {
      min: this.min[axis],
      mid: this.rest[axis],
      max: this.max[axis],
    });
    if (this.step === "throttle") {
      map.mid = (map.min + map.max) / 2;
      map.dead = 0;
    }
    if (this.step === "roll") this.right = share.map((s, i) => (i === this.found.throttle?.axis ? 0 : s));
    if (this.step === "pitch") this.back = share.map((s, i) => (i === this.found.throttle?.axis ? 0 : s));
    if (this.step !== "done" && this.step !== "rest" && this.step !== "ends") this.found[this.step] = map;
    this.waiting = this.step !== "throttle";
    this.go();
  }

  /** Next, or Skip. */
  next(): void {
    this.problem = "";
    if (this.step === "ends") {
      const moved = this.max.filter((v, i) => v - this.min[i] > 0.4).length;
      if (moved < 3) {
        this.problem = `Only ${moved} of the axes moved. Is the radio on, and in its simulator or USB mode?`;
        return;
      }
    }
    if (["throttle", "roll", "pitch"].includes(this.step)) {
      this.problem = "This one is needed.";
      return;
    }
    this.go();
  }

  private go(): void {
    this.step = ORDER[ORDER.indexOf(this.step) + 1];
    if (this.step === "throttle") this.base = [...this.rest];
    if (this.step === "ends") [this.min, this.max] = [[], []];
  }

  /** Where the axes are between their ends, for bars on the screen. */
  bar(raw: Raw): number[] {
    return raw.axes.map((v, i) => {
      const [lo, hi] = this.max.length && this.max[i] - this.min[i] > 0.4 ? [this.min[i], this.max[i]] : [-1, 1];
      return Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    });
  }

  /** The radio mixes when the same two axes move for turn and for nose. */
  get radioMixes(): boolean {
    const both = (s: number[]) => {
      const big = Math.max(0.01, ...s.map(Math.abs));
      return s.flatMap((v, i) => (Math.abs(v) > WITH * big && Math.abs(v) > 0.08 ? [i] : []));
    };
    const [a, b] = [both(this.right), both(this.back)];
    return a.length === 2 && b.length === 2 && a[0] === b[0] && a[1] === b[1];
  }

  result(): Profile {
    const p: Profile = {
      ...this.old,
      name: this.name,
      mixing: "simulator",
      throttle: "stays",
      sticks: { ...this.found },
      calibrated: true,
    };
    delete p.tail;
    if (this.radioMixes) {
      const pair = this.right.flatMap((v, i) => (Math.abs(v) > 0.08 && this.back[i] ? [i] : []));
      const map = (i: number) =>
        axisMap(i, this.back[i] < 0, { min: this.min[i], mid: this.rest[i], max: this.max[i], dead: 0 });
      // pulling lifts both halves; a turn to the right lifts the right half only
      const isRight = (i: number) => this.right[i] * this.back[i] > 0;
      const right = pair.find(isRight);
      const left = pair.find((i) => !isRight(i));
      if (right !== undefined && left !== undefined) {
        p.mixing = "radio";
        p.tail = { right: map(right), left: map(left) };
        delete p.sticks.roll;
        delete p.sticks.pitch;
      }
    }
    return p;
  }
}
