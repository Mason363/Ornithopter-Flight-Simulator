/**
 * Calibration: the pilot only moves the sticks, every step ends by itself.
 * The throttle is the stick that stays at an end when everything is let go. Also finds out whether the radio
 * already mixes the tail, raises it with the left stick, and stops the motor by itself.
 */
import { axisMap, type AxisMap, type Profile, type Raw, type Switch } from "./profile.ts";

export type Step = "motor" | "ends" | "rest" | "throttle" | "roll" | "pitch" | "yaw" | "top" | "done";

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

/** An input that stood this long, s, has a place of its own; a switch left alone this long is where it should be. */
const STOOD = 0.3;
const SETTLED = 1;
/** Readings further apart than this, s, may miss how a stick moves. */
const SURE = 0.03;

/** One axis or button, watched for being a switch. */
interface Way {
  from: number;
  still: number;
  /** where it stood last; null: not yet */
  place: number | null;
  /** movements since then, and whether their readings came quickly enough to show a glide */
  moves: number;
  sure: boolean;
  /** where it stood before it jumped here */
  other: number | null;
  /** movements right after another: no switch does that */
  glides: number;
  /** last far point, and how often it turned back from one */
  far: number;
  way: -1 | 0 | 1;
  turns: number;
}

/**
 * Finds the switch that is moved. Where it is left counts as on. A switch jumps from place to place, a stick glides.
 * When the readings come too slowly to see that, only the places of a switch count: the ends, and never a last
 * place in the middle, where sticks go by themselves.
 */
export class SwitchFinder {
  found: Switch | null = null;
  /** where the switch was before, that is off */
  off = 0;
  /** both sticks go round: there is no switch */
  round = false;
  private readonly known: Partial<Record<number, { min: number; max: number }>>;
  private quiet = 0;
  private ways: Way[] = [];

  /** `known`: travel of the sticks, where it is known already. */
  constructor(known: Partial<Record<number, { min: number; max: number }>> = {}) {
    this.known = known;
  }

  feed(raw: Raw, dt: number): void {
    const n = raw.axes.length;
    const now = [...raw.axes, ...raw.buttons];
    if (this.ways.length !== now.length)
      this.ways = now.map((v, i) => ({
        from: v,
        still: 0,
        // a stick may be on its way when this begins, a button never is
        place: i < n ? null : v,
        moves: 0,
        sure: true,
        other: null,
        glides: 0,
        far: v,
        way: 0,
        turns: 0,
      }));
    this.quiet += dt;
    now.forEach((v, i) => this.watch(this.ways[i], v, dt, i < n));
    if (this.quiet >= SETTLED) for (const w of this.ways) w.turns = w.way = 0;
    const turned = this.ways.filter((w, i) => i < n && w.glides > 2 && w.turns > 2);
    this.round = turned.length > 1 || turned.some((w) => w.turns > 4);
    const fit = this.ways.flatMap((w, i) => (w.other !== null && w.still >= SETTLED && this.fits(w, i, n) ? [i] : []));
    // some radios send every place of a switch as a button of its own: the one that is pressed now
    const i = fit.find((k) => k >= n && now[k] > 0.5) ?? fit.find((k) => k >= n) ?? fit[0];
    if (i === undefined) return;
    const here = now[i];
    this.off = this.ways[i].other!;
    const low = here < this.off;
    this.found =
      i < n ? { axis: i, above: (here + this.off) / 2, low } : { button: i - n, ...(low ? { released: true } : {}) };
  }

  private watch(w: Way, v: number, dt: number, axis: boolean): void {
    if (Math.abs(v - w.from) > 0.03) {
      w.sure = dt <= SURE && (w.sure || !w.moves);
      w.moves++;
      if (w.still + dt < STOOD) w.glides++;
      w.from = v;
      w.still = 0;
      if (axis) this.quiet = 0;
    } else w.still += dt;
    if (w.still >= STOOD) {
      // a switch of three places may show the middle one on its way
      const jumped = w.moves <= (w.sure ? 2 : 1);
      if (w.moves && w.place !== null && Math.abs(v - w.place) >= 0.2) w.other = jumped ? w.place : null;
      w.place = v;
      w.moves = 0;
    }
    if (!w.way) {
      if (Math.abs(v - w.far) > 0.5) [w.way, w.far] = [v > w.far ? 1 : -1, v];
      return;
    }
    if ((v - w.far) * w.way > 0) w.far = v;
    else if (Math.abs(v - w.far) > 0.5) {
      w.turns++;
      w.way = w.way > 0 ? -1 : 1;
      w.far = v;
    }
  }

  private fits(w: Way, i: number, axes: number): boolean {
    if (i >= axes) return true;
    const stick = this.known[i];
    if (stick) return beyond(stick, w.other!);
    if (w.glides > 1) return false;
    const end = Math.abs(w.other!) > 0.6 || Math.abs(w.other!) < 0.05;
    return w.sure || (end && Math.abs(w.from) > 0.05);
  }
}
/** Is a value outside a stick's travel? Only a switch that holds the channel gets there. */
const beyond = (s: { min: number; max: number }, v: number) => Math.max(s.min - v, v - s.max) > 0.08 * (s.max - s.min);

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
  step: Step;
  /** the move was seen, now everything goes back */
  waiting = false;
  /** seconds since the start without any stick */
  silent = 0;
  private readonly old: Profile;
  private readonly only: boolean;
  private switches = new SwitchFinder();
  private motor: Switch | null = null;
  /** the switch is asked for a second time, after the sticks */
  private again = false;
  /** the tail channels with the left stick all the way up */
  private top: number[] | null = null;
  private axes: Axis[] = [];
  /** readings while the sticks went round */
  private round: number[][] = [];
  private rest: number[] = [];
  private since = 0;
  private springs = false;
  private readonly found: Partial<Record<"throttle" | "roll" | "pitch" | "yaw", AxisMap>> = {};
  private right: number[] = [];
  private back: number[] = [];

  /** `motor`: also look for a motor switch, or for that only. */
  constructor(old: Profile, motor: "too" | "only" | null = null) {
    this.old = old;
    this.only = motor === "only";
    this.step = motor ? "motor" : "ends";
  }

  /** Every reading, with the seconds since the last. */
  feed(raw: Raw, dt: number): void {
    if (this.step === "done") return;
    const a = raw.axes;
    if (this.step === "motor") return this.findSwitch(raw, dt);
    if (this.axes.length !== a.length)
      this.axes = a.map((v) => ({ min: v, max: v, end: 0, times: 0, news: 0, still: 0, from: v }));
    a.forEach((v, i) => this.watch(this.axes[i], v, dt));
    if (this.step === "ends") {
      if (this.round.length < 5000) this.round.push([...a]);
      this.ends(dt);
    } else if (this.step === "rest") this.atRest(a);
    else if (this.step === "top") this.atTop(a);
    else this.moved(a, dt);
  }

  private findSwitch(raw: Raw, dt: number): void {
    this.switches.feed(raw, dt);
    this.motor = this.switches.found;
    // no such switch: the pilot simply starts with the sticks
    if (this.motor || (this.switches.round && !this.only && !this.again)) this.skip();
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
    const next: Partial<Record<Step, Step>> = {
      throttle: "roll",
      roll: "pitch",
      pitch: "yaw",
      yaw: "top",
      top: "done",
    };
    if (this.step === "motor") {
      this.step = this.only || this.again ? "done" : "ends";
      return;
    }
    this.step = next[this.step] ?? this.step;
    if (this.step === "yaw" && !this.left()) this.step = "top";
    // only a radio that mixes may raise the tail by itself
    if (this.step === "top" && !this.radioMixes) this.step = "done";
    if (this.step === "done") this.check();
  }
  /** What was taken for the switch turned out to be a stick: once more, now that the sticks are known. */
  private check(): void {
    const m = this.motor;
    if (!m || !("axis" in m) || !this.isStick(m.axis) || beyond(this.axes[m.axis], this.switches.off)) return;
    this.motor = null;
    this.again = true;
    this.switches = new SwitchFinder(Object.fromEntries(this.sticks().map((i) => [i, this.axes[i]])));
    this.step = "motor";
  }
  /** Throttle up, the rest let go: the tail's true middle, without what the low stick adds. */
  private atTop(a: readonly number[]): void {
    const t = this.found.throttle!;
    if (this.waiting) {
      const back = (i: number) =>
        i === t.axis || Math.abs(a[i] - this.rest[i]) < 0.15 * (this.axes[i].max - this.axes[i].min);
      this.waiting = !this.sticks().every(back);
      return;
    }
    const share = (a[t.axis] - t.min) / (t.max - t.min);
    if ((t.reverse ? 1 - share : share) < 0.9) return;
    if (Math.min(...this.sticks().map((i) => this.axes[i].still)) < STILL) return;
    this.top = [...a];
    this.skip();
  }
  /** Ends of a tail channel without what the low stick adds: that hides the lower one and moves the upper. */
  private bare(i: number): { min: number; max: number } {
    const t = this.found.throttle!;
    const lift = this.rest[i] - this.top![i];
    const all = this.round.map((a) => {
      const share = (a[t.axis] - t.min) / (t.max - t.min);
      return a[i] - lift * Math.max(0, 1 - 2 * (t.reverse ? 1 - share : share));
    });
    return { min: Math.min(...all), max: Math.max(...all) };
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
    if (this.only) return { ...this.old, motor: this.motor ?? this.old.motor };
    const p: Profile = {
      ...this.old,
      mixing: "simulator",
      throttle: this.springs ? "springs" : "stays",
      sticks: { ...this.found },
      calibrated: true,
    };
    delete p.tail;
    delete p.hold;
    delete p.lifts;
    // the switch moved the throttle channel: the radio itself stops the motor
    if (this.motor && "axis" in this.motor && this.motor.axis === this.found.throttle?.axis) {
      delete p.motor;
      p.hold = true;
    } else if (this.motor) p.motor = this.motor;
    if (this.radioMixes) {
      const pair = this.right.flatMap((v, i) => (Math.abs(v) > 0.08 && this.back[i] ? [i] : []));
      // pulling lifts both halves; a turn to the right lifts the right half only
      const isRight = (i: number) => this.right[i] * this.back[i] > 0;
      const right = pair.find(isRight);
      const left = pair.find((i) => !isRight(i));
      if (right !== undefined && left !== undefined) {
        p.mixing = "radio";
        const mid = this.top ?? this.rest;
        const half = (i: number) => ({ ...this.map(i, this.back[i] < 0, 0), mid: mid[i] });
        p.tail = { right: half(right), left: half(left) };
        const up = (i: number) =>
          ((this.rest[i] - mid[i]) * Math.sign(this.back[i])) / (this.axes[i].max - this.axes[i].min);
        if (up(right) > 0.03 && up(left) > 0.03) {
          p.lifts = true;
          Object.assign(p.tail.right, this.bare(right));
          Object.assign(p.tail.left, this.bare(left));
        }
        delete p.sticks.roll;
        delete p.sticks.pitch;
      }
    }
    return p;
  }
}
