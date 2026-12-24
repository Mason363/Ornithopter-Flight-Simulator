/**
 * Calibration: the pilot only moves the sticks, every step ends by itself.
 * The throttle is the stick that stays at an end when everything is let go. Also finds out whether the radio
 * already mixes the tail.
 */
import { axisMap, type AxisMap, type Profile, type Raw } from "./profile.ts";

export type Step = "ends" | "rest" | "throttle" | "roll" | "pitch" | "yaw" | "done";

/** Travel an axis must have to count as a stick, and to count as moved at all. */
const TRAVEL = 0.4;
const MOVED = 0.1;
/** Times it must go from one end to the other, and how long nothing new may come, s. */
const TIMES = 3;
const QUIET = 0.5;
/** An axis left half way, a switch say, is forgotten after this time, s. */
const FORGET = 2.5;
/** From rest in the middle half the travel is all there is, and half of that when the radio mixes two sticks. */
const FROM_REST = 0.2;
const LONG = 0.35;
/** A second axis that moves this much with the first: the radio mixes. */
const WITH = 0.3;
/** Still for this long, s: at rest; without a throttle at its end it takes longer, as it may still come. */
const STILL = 0.7;
const SPRINGS = 2.5;
/** A stick that springs back stands this near the middle of its travel. */
const CENTRE = 0.07;

interface Axis {
  min: number;
  max: number;
  /** the end it was at last, and how often it changed */
  end: -1 | 0 | 1;
  times: number;
  /** seconds since it went further or to the other end, and since it moved */
  news: number;
  still: number;
  from: number;
}

export class Calibrator {
  step: Step = "ends";
  /** the move was seen, now everything goes back */
  waiting = false;
  /** seconds since the start without any stick */
  silent = 0;
  private readonly old: Profile;
  private axes: Axis[] = [];
  private rest: number[] = [];
  private since = 0;
  private springs = false;
  private readonly found: Partial<Record<"throttle" | "roll" | "pitch" | "yaw", AxisMap>> = {};
  private right: number[] = [];
  private back: number[] = [];

  constructor(old: Profile) {
    this.old = old;
  }

  /** Every reading, with the seconds since the last. */
  feed(raw: Raw, dt: number): void {
    if (this.step === "done") return;
    const a = raw.axes;
    if (this.axes.length !== a.length)
      this.axes = a.map((v) => ({ min: v, max: v, end: 0, times: 0, news: 0, still: 0, from: v }));
    a.forEach((v, i) => this.watch(this.axes[i], v, dt));
    if (this.step === "ends") this.ends(dt);
    else if (this.step === "rest") this.atRest(a);
    else this.moved(a, dt);
  }

  private watch(x: Axis, v: number, dt: number): void {
    x.news += dt;
    x.still += dt;
    if (v < x.min - 0.01 || v > x.max + 0.01) x.news = 0;
    x.min = Math.min(x.min, v);
    x.max = Math.max(x.max, v);
    if (Math.abs(v - x.from) > 0.03) {
      x.from = v;
      x.still = 0;
    }
    const share = (v - x.min) / Math.max(x.max - x.min, 1e-6);
    const end = x.max - x.min < TRAVEL ? 0 : share < 0.1 ? -1 : share > 0.9 ? 1 : 0;
    if (!end || end === x.end) return;
    if (x.end) {
      x.times++;
      x.news = 0;
    }
    x.end = end;
  }

  private isStick(i: number): boolean {
    return this.axes[i].times >= TIMES;
  }
  private sticks(): number[] {
    return this.axes.flatMap((_, i) => (this.isStick(i) ? [i] : []));
  }

  private ends(dt: number): void {
    this.silent = this.axes.some((x) => x.max - x.min > MOVED) ? 0 : this.silent + dt;
    const sticks = this.sticks();
    const open = this.axes.some((x, i) => !this.isStick(i) && x.max - x.min > MOVED && x.still < FORGET);
    if (sticks.length >= 3 && !open && sticks.every((i) => this.axes[i].news > QUIET)) this.step = "rest";
  }

  private atRest(a: readonly number[]): void {
    const sticks = this.sticks();
    const still = Math.min(...sticks.map((i) => this.axes[i].still));
    if (still < STILL) return;
    const share = (i: number) => (a[i] - this.axes[i].min) / (this.axes[i].max - this.axes[i].min);
    const out = sticks.filter((i) => share(i) < 0.08 || share(i) > 0.92);
    const middle = sticks.filter((i) => share(i) > 0.25 && share(i) < 0.75);
    if (out.length + middle.length < sticks.length || out.length > 1) return;
    if (!out.length && (still < SPRINGS || sticks.some((i) => Math.abs(share(i) - 0.5) > CENTRE))) return;
    this.rest = [...a];
    if (!out.length) {
      this.springs = true;
      this.step = "throttle";
      return;
    }
    this.found.throttle = this.lever(out[0], share(out[0]) > 0.5);
    this.step = "roll";
  }
  /** A throttle that stays. */
  private lever(i: number, reverse: boolean): AxisMap {
    const { min, max } = this.axes[i];
    return axisMap(i, reverse, { min, mid: (min + max) / 2, max, dead: 0 });
  }

  private moved(a: readonly number[], dt: number): void {
    const share = a.map((v, i) => {
      const x = this.axes[i];
      return this.isStick(i) ? (v - this.rest[i]) / (x.max - x.min) : 0;
    });
    const throttle = this.found.throttle?.axis;
    // the last stick has to come back first, except a throttle that stays
    if (this.waiting) {
      // it stood in the middle only by chance: it does not come back
      if (
        this.springs &&
        this.step === "roll" &&
        this.axes[throttle!].still > 2 * STILL &&
        Math.abs(share[throttle!]) > 0.15
      ) {
        this.springs = false;
        this.found.throttle = this.lever(throttle!, this.found.throttle!.reverse);
      }
      if (share.every((s, i) => Math.abs(s) < 0.15 || (i === throttle && !this.springs))) this.waiting = false;
      return;
    }
    const taken = Object.values(this.found).map((m) => m.axis);
    let best = -1;
    share.forEach((s, i) => {
      const used = taken.includes(i) && !(this.step === "pitch" && this.mixedSoFar && i !== throttle);
      if (!used && (best < 0 || Math.abs(s) > Math.abs(share[best]))) best = i;
    });
    if (best < 0 || Math.abs(share[best]) < FROM_REST) {
      this.since = 0;
      return;
    }
    this.since += dt;
    if (this.since >= LONG) this.take(best, share);
  }

  private get mixedSoFar(): boolean {
    const big = Math.max(...this.right.map(Math.abs));
    return this.right.filter((s) => Math.abs(s) > WITH * big && Math.abs(s) > 0.08).length === 2;
  }

  private take(axis: number, share: number[]): void {
    this.since = 0;
    this.waiting = true;
    const throttle = this.found.throttle?.axis;
    const own = share.map((s, i) => (i === throttle ? 0 : s));
    if (this.step === "roll") this.right = own;
    if (this.step === "pitch") this.back = own;
    if (this.step === "throttle" || this.step === "roll" || this.step === "pitch" || this.step === "yaw")
      this.found[this.step] = this.map(axis, share[axis] < 0);
    this.skip();
  }
  private map(i: number, reverse: boolean, dead = 0.02): AxisMap {
    return axisMap(i, reverse, { min: this.axes[i].min, mid: this.rest[i], max: this.axes[i].max, dead });
  }

  /** The next step; the pilot needs it only when there is no rudder. */
  skip(): void {
    const next: Partial<Record<Step, Step>> = { throttle: "roll", roll: "pitch", pitch: "yaw", yaw: "done" };
    this.step = next[this.step] ?? this.step;
    if (this.step === "yaw" && !this.left()) this.step = "done";
  }
  /** Is there a stick that means nothing yet? */
  private left(): boolean {
    const used = Object.values(this.found).map((m) => m.axis);
    return this.sticks().some((i) => !used.includes(i) && !(this.radioMixes && Math.abs(this.back[i]) > 0.08));
  }

  /** Where the sticks are between their ends, for bars on the screen. */
  bar(raw: Raw): number[] {
    return raw.axes.map((v, i) => {
      const x = this.axes[i];
      const [lo, hi] = x && x.max - x.min > TRAVEL ? [x.min, x.max] : [-1, 1];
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
      mixing: "simulator",
      throttle: this.springs ? "springs" : "stays",
      sticks: { ...this.found },
      calibrated: true,
    };
    delete p.tail;
    if (this.radioMixes) {
      const pair = this.right.flatMap((v, i) => (Math.abs(v) > 0.08 && this.back[i] ? [i] : []));
      // pulling lifts both halves; a turn to the right lifts the right half only
      const isRight = (i: number) => this.right[i] * this.back[i] > 0;
      const right = pair.find(isRight);
      const left = pair.find((i) => !isRight(i));
      if (right !== undefined && left !== undefined) {
        p.mixing = "radio";
        p.tail = { right: this.map(right, this.back[right] < 0, 0), left: this.map(left, this.back[left] < 0, 0) };
        delete p.sticks.roll;
        delete p.sticks.pitch;
      }
    }
    return p;
  }
}
