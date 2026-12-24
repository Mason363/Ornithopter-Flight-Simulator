/** Lessons from the first throw to the first-flight plan. Each has a clear pass that code can judge. Words: src/text. */
import type { AirStart, Sample, Session } from "./session.ts";
import type { Faults } from "./conditions.ts";
import type { WindSetup } from "../model/wind.ts";
import { clamp } from "../model/math.ts";
import { BOTTOM } from "../model/radio.ts";
import { headingTo, steer, turnTo, type Wish } from "./pilots.ts";

/** What to do now, as a picture. */
export type Sign =
  | "launch"
  | "up"
  | "down"
  | "level"
  | "turnRight"
  | "turnLeft"
  | "away"
  | "home"
  | "motorOn"
  | "motorOff"
  | "throttleUp"
  | "throttleDown"
  | "throttleBack"
  | "land"
  | "flare"
  | "trim"
  | "trimLeft"
  | "trimRight"
  | "handsOff"
  | "wind"
  | "star"
  | "flag";
export interface Goal {
  sign: Sign;
  value?: number;
  unit?: "m" | "s" | "deg";
}
/** Why a lesson was not passed. */
export type Miss =
  | "crash"
  | "early"
  | "bank"
  | "slow"
  | "course"
  | "low"
  | "far"
  | "time"
  | "place"
  | "parts"
  | "behind"
  | "turn"
  | "on"
  | "cut"
  | "stick"
  | "chop";

export interface Progress {
  done: "pass" | "fail" | null;
  goal?: Goal;
  miss?: Miss;
}
export type LessonId =
  | "launch"
  | "level"
  | "slow"
  | "land"
  | "hop"
  | "turn-right"
  | "turn-left"
  | "back"
  | "trim"
  | "dead"
  | "first"
  | "wind";
export interface Lesson {
  id: LessonId;
  sign: Sign;
  /** distance, height and speed shown? Not in lessons that test the eye */
  aids: boolean;
  start?: AirStart;
  /** calm without it, whatever wind is set for free flight */
  wind?: Omit<WindSetup, "seed">;
  faults?: Faults;
  /** the motor dies between these seconds */
  dies?: [number, number];
  judge(): Judge;
}
export interface Judge {
  /** called for every sample */
  look(s: Session, now: Sample): Progress;
  /** what a pilot who can fly would do now; used by the self-test */
  show(s: Session): Wish;
}

const go = (sign: Sign, value?: number, unit?: Goal["unit"]): Progress => ({ done: null, goal: { sign, value, unit } });
const PASS: Progress = { done: "pass" };
const fail = (miss: Miss): Progress => ({ done: "fail", miss });
/** Throttle a scripted pilot starts from; the height hold does the rest. */
const LEVEL = 0.78;
const flat = (n: Sample) => Math.hypot(n.p[0], n.p[1]);
const ended = (s: Session): Progress | null =>
  s.ending === null ? null : fail(s.ending === "landed" ? "early" : "crash");
/** The left stick is at the bottom: slow beat. */
const low = (n: Sample) => n.command.throttle < BOTTOM;
/** Down in the grass: first the motor switch, then it counts. Null: still flying. */
function grounded(s: Session, pass: () => Progress): Progress | null {
  const on = s.run && s.bird.radio.switch;
  if (s.ending === "landed") {
    const p = pass();
    return on && p.done === "pass" ? fail("on") : p;
  }
  if (s.ending !== null) return fail("crash");
  if (!s.touch) return null;
  return on ? go("motorOff") : { done: null };
}

/** Counts seconds during which something holds; starts again when it does not. */
class Hold {
  private from: number | null = null;
  time(ok: boolean, t: number): number {
    if (!ok) this.from = null;
    else this.from ??= t;
    return this.from === null ? 0 : t - this.from;
  }
}

/** Follows the pattern: out, round, back, always in front of the pilot. */
function pattern(s: Session, height: number): Wish {
  const p = s.flight.p;
  const ahead = -p[0];
  const side = p[1];
  const h = s.flight.angles()[2];
  // a left and a right end, 30 m to each side, 40 m out
  const right = Math.abs(turnTo(h, 90)) < 90;
  const goal = right ? (side < 25 ? [40, 45] : [65, -20]) : side > -25 ? [40, -45] : [65, 20];
  if (ahead < 15 && Math.abs(turnTo(h, 0)) > 60) return steer(s, side > 0 ? -20 : 20, height, LEVEL);
  return steer(s, headingTo(s, goal[0], goal[1]), height, LEVEL);
}

/** Comes down on a heading as on the field: left stick to the bottom and wait, wings level, then the switch. */
function down(s: Session, heading: number): Wish {
  return { bank: steer(s, heading, 1, 0).bank, pitch: null, throttle: 0, off: s.touch !== null };
}

export const LESSONS: Lesson[] = [
  {
    id: "launch",
    sign: "launch",
    aids: true,
    judge: () => ({
      look(s, n) {
        const e = ended(s);
        if (e) return e;
        if (Math.abs(n.bank) > 45) return fail("bank");
        if (n.p[2] > 10) return PASS;
        if (n.t > 25) return fail("slow");
        return go("up", 10, "m");
      },
      show: (s) => ({ ...steer(s, 0, 20, 1), throttle: 1, pitch: 20 }),
    }),
  },
  {
    id: "level",
    sign: "level",
    aids: true,
    start: { ahead: 40, right: -45, height: 15, heading: 90 },
    judge: () => {
      const hold = new Hold();
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          const ok = Math.abs(n.p[2] - 15) < 3 && Math.abs(turnTo(n.heading, 90)) < 25;
          const t = hold.time(ok, n.t);
          if (t >= 10) return PASS;
          if (n.t > 25) return fail("course");
          if (!ok) {
            if (n.p[2] < 12) return go("up", 15, "m");
            if (n.p[2] > 18) return go("down", 15, "m");
            return go(turnTo(n.heading, 90) > 0 ? "turnRight" : "turnLeft");
          }
          return go("level", 10 - t, "s");
        },
        show: (s) => steer(s, 90, 15, LEVEL),
      };
    },
  },
  {
    id: "slow",
    sign: "throttleDown",
    aids: true,
    start: { ahead: 45, right: -50, height: 28, heading: 90 },
    judge: () => {
      const hold = new Hold();
      let done = false;
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          if (!n.run) return fail("cut");
          if (n.p[2] < 6) return fail("low");
          if (n.t > 45) return fail("time");
          if (!done) {
            const t = hold.time(low(n) && Math.abs(n.bank) < 30, n.t);
            if (t >= 5) done = true;
            if (low(n) && Math.abs(n.bank) >= 30) return go("level");
            return go("throttleDown", 5 - t, "s");
          }
          if (n.climb > 0.3 && n.command.throttle > 0.3) return PASS;
          return go("throttleUp");
        },
        show: (s) => {
          const { bank } = steer(s, 90, 40, 1);
          if (s.flight.t < 1) return steer(s, 90, 28, LEVEL);
          return done ? { bank, pitch: 16, throttle: 1 } : { bank, pitch: null, throttle: 0 };
        },
      };
    },
  },
  {
    id: "land",
    sign: "land",
    aids: true,
    start: { ahead: 25, right: -60, height: 12, heading: 90 },
    judge: () => ({
      look(s, n) {
        const e = grounded(s, () => (s.distance <= 45 ? PASS : fail("place")));
        if (e) return e;
        if (!n.run) return fail("cut");
        if (n.t > 60) return fail("time");
        return low(n) ? go("land", 45, "m") : go("throttleDown");
      },
      show: (s) => down(s, 90),
    }),
  },
  {
    id: "hop",
    sign: "star",
    aids: true,
    judge: () => {
      // up, straight for two seconds, down: straight out of the climb the slow beat rears it up
      const hold = new Hold();
      let up = false;
      let level = false;
      return {
        look(s, n) {
          const e = grounded(s, () => (level ? PASS : fail("early")));
          if (e) return e;
          if (!n.run) return fail("cut");
          if (Math.abs(n.bank) > 45) return fail("bank");
          if (n.t > 25) return fail("time");
          if (n.p[2] > 5) up = true;
          if (!up) return go("up", 5, "m");
          if (!level) {
            if (low(n)) return fail("chop");
            const t = hold.time(n.command.throttle < 0.9, n.t);
            if (t < 2) return t ? go("level", 2 - t, "s") : go("throttleBack");
            level = true;
          }
          return low(n) ? go("land") : go("throttleDown");
        },
        show: (s) => {
          if (level) return down(s, 0);
          return up
            ? { ...steer(s, 0, 7, LEVEL), height: undefined }
            : { ...steer(s, 0, 20, 1), throttle: 1, pitch: 18 };
        },
      };
    },
  },
  turn("right", 1),
  turn("left", -1),
  {
    id: "back",
    sign: "home",
    aids: false,
    start: { ahead: 45, right: 10, height: 20, heading: 0 },
    judge: () => {
      let away = 0;
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          away = Math.max(away, flat(n));
          if (n.p[2] < 6) return fail("low");
          if (flat(n) > 130) return fail("far");
          if (away > 55 && flat(n) < 25) return PASS;
          if (n.t > 45) return fail("time");
          return away < 55 ? go("away", 55, "m") : go("home", 25, "m");
        },
        show: (s) => {
          const f = s.flight;
          const out = f.t < 2.5 && Math.hypot(f.p[0], f.p[1]) < 62;
          return steer(s, out ? 0 : headingTo(s, 0, 8), 20, LEVEL);
        },
      };
    },
  },
  {
    id: "trim",
    sign: "trim",
    aids: true,
    start: { ahead: 45, right: -50, height: 25, heading: 90 },
    faults: { balance: 0, uneven: 0, trim: [4, 0] },
    judge: () => {
      const hold = new Hold();
      // a radio's own trims move the stick's middle, so "let go" means that the sticks rest, wherever
      let rest = { roll: 0, pitch: 0 };
      // the side the stick is held to, over about a second
      let held = 0;
      // the scripted pilot: next click, and until when he lets go
      let next = 3;
      let free = -1;
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          if (n.p[2] < 5) return fail("low");
          if (n.t > 120) return fail("time");
          const { roll, pitch, yaw } = n.command;
          const still = Math.abs(roll + yaw - rest.roll) < 0.03 && Math.abs(pitch - rest.pitch) < 0.03;
          if (!still) rest = { roll: roll + yaw, pitch };
          const t = hold.time(still && Math.abs(n.bank) < 20 && Math.abs(n.climb) < 1.5, n.t);
          if (t >= 4) return PASS;
          if (t > 0.5) return go("handsOff", 4 - t, "s");
          if (still && Math.abs(n.bank) > 8) return go(n.bank > 0 ? "trimLeft" : "trimRight");
          held += 0.05 * (roll + yaw - held);
          if (Math.abs(held) > 0.08) return go(held < 0 ? "trimLeft" : "trimRight");
          return go("handsOff");
        },
        show(s) {
          const f = s.flight;
          const w = pattern(s, 25);
          if (f.t < free) return { ...w, free: true };
          const left = s.setup.conditions.faults.trim[0] + s.trim.roll;
          if (Math.abs(left) > 0.3) {
            if (f.t > next) {
              s.trim.roll -= Math.sign(left) * 0.5;
              next = f.t + 0.5;
            }
            return w;
          }
          const [, bank, heading] = f.angles();
          if (f.t > next + 2 && Math.abs(bank) < 4 && Math.abs(Math.abs(heading) - 90) < 25) free = f.t + 4.6;
          return w;
        },
      };
    },
  },
  {
    id: "dead",
    sign: "motorOff",
    aids: true,
    start: { ahead: 40, right: -45, height: 20, heading: 90 },
    dies: [1.5, 5],
    judge: () => {
      let held = 0;
      let all = 0;
      return {
        look(s, n) {
          if (!s.dead) return ended(s) ?? go("level");
          const since = n.t - s.setup.dies!;
          const right = low(n) && n.command.pitch > 0.9;
          // the time to notice and to move is free
          if (since > 1.5) {
            all++;
            if (right) held++;
          }
          // it lands hard: what counts is the stick and the wings, not what cracks
          if (s.touch) return Math.abs(s.touch.bank) > 45 ? fail("bank") : held > 0.8 * all ? PASS : fail("stick");
          if (s.ending) return fail("crash");
          if (since < 0.7) return { done: null };
          return right ? go("level") : go(low(n) ? "flare" : "throttleDown");
        },
        show: (s) => (s.dead ? { bank: 0, pitch: 90, throttle: 0 } : steer(s, 90, 20, LEVEL)),
      };
    },
  },
  {
    id: "first",
    sign: "flag",
    aids: false,
    judge: () => {
      const did = { climb: false, right: false, left: false, slow: false };
      const hold = new Hold();
      let turned = 0;
      let landing = 0;
      let most = 0;
      let least = 0;
      let old: number | null = null;
      return {
        look(s, n) {
          const all = Object.values(did).every(Boolean);
          const e = grounded(s, () => (!all ? fail("parts") : s.distance <= 60 ? PASS : fail("place")));
          if (e) return e;
          if (!n.run) return fail("cut");
          if (n.t > 150) return fail("time");
          if (n.p[2] > 15) did.climb = true;
          if (old !== null) turned += turnTo(old, n.heading);
          old = n.heading;
          if (!did.climb) {
            most = least = turned;
            return go("up", 15, "m");
          }
          most = Math.max(most, turned);
          least = Math.min(least, turned);
          if (turned - least > 150) did.right = true;
          if (most - turned > 150) did.left = true;
          if (!did.right || !did.left) return go(did.right ? "turnLeft" : "turnRight");
          if (hold.time(low(n) && n.p[2] > 10, n.t) >= 3) did.slow = true;
          if (did.slow) return go("land", 60, "m");
          return n.p[2] > 10 ? go("throttleDown", 3, "s") : go("up", 12, "m");
        },
        show(s) {
          if (!did.right || !did.left) return pattern(s, 20);
          if (!did.slow) return { bank: 0, pitch: null, throttle: 0 };
          // down across the field, in front of the pilot
          const p = s.flight.p;
          const [, bank, h] = s.flight.angles();
          if (!landing && Math.abs(bank) < 12 && p[2] < 10 && Math.abs(p[1]) > 25 && -h * p[1] > 60 * Math.abs(p[1]))
            landing = p[1] > 0 ? -1 : 1;
          return landing ? down(s, headingTo(s, 28, 25 * landing)) : pattern(s, 8);
        },
      };
    },
  },
  {
    id: "wind",
    sign: "wind",
    aids: false,
    start: { ahead: 35, right: -20, height: 20, heading: 50 },
    wind: { speed: 3, from: 0, gusts: 0.3 },
    judge: () => {
      let way = 1;
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          if (n.p[2] < 6) return fail("low");
          if (n.p[0] > 0) return fail("behind");
          if (flat(n) > 80) return fail("far");
          if (n.t >= 40) return PASS;
          return go("wind", 40 - n.t, "s");
        },
        show(s) {
          const [x, y] = s.flight.p;
          if (y * way > 25) way = -way;
          // further out it lets the wind bring it back
          const across = clamp(62 + (-x - 40) * 0.8, 35, 85);
          return steer(s, way * across, 22, LEVEL);
        },
      };
    },
  },
];

function turn(side: "right" | "left", sign: 1 | -1): Lesson {
  return {
    id: `turn-${side}`,
    sign: sign > 0 ? "turnRight" : "turnLeft",
    aids: true,
    start: { ahead: 45, right: -45 * sign, height: 20, heading: sign > 0 ? 90 : -90 },
    judge: () => {
      let turned = 0;
      let old: number | null = null;
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          if (old !== null) turned += turnTo(old, n.heading) * sign;
          old = n.heading;
          if (Math.abs(n.bank) > 45) return fail("bank");
          if (n.p[2] < 14) return fail("low");
          if (turned > 175 && Math.abs(n.bank) < 20) return PASS;
          if (turned > 270) return fail("turn");
          if (n.t > 40) return fail("time");
          return turned > 130
            ? go("level")
            : go(sign > 0 ? "turnRight" : "turnLeft", 10 * Math.ceil(18 - Math.max(0, turned) / 10), "deg");
        },
        show: (s) => {
          const f = s.flight;
          const to = sign > 0 ? -90 : 90;
          const w = steer(s, to, 21, LEVEL);
          if (f.t < 1) return { ...w, bank: 0 };
          // round by the wanted side
          return turned < 100 ? { ...w, bank: 25 * sign } : w;
        },
      };
    },
  };
}
