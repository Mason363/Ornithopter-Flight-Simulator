/** Lessons from the first throw to the first-flight plan. Each has a clear pass that code can judge. */
import type { AirStart, Sample, Session } from "./session.ts";
import type { Faults } from "./conditions.ts";
import type { WindSetup } from "../model/wind.ts";
import { clamp } from "../model/math.ts";
import { headingTo, steer, turnTo, type Wish } from "./pilots.ts";

export interface Progress {
  done: "pass" | "fail" | null;
  /** what to do now, or why it is over */
  say: string;
}
export interface Lesson {
  id: string;
  title: string;
  /** what counts as a pass */
  goal: string;
  how: string;
  /** distance, height and speed shown? Not in lessons that test the eye */
  aids: boolean;
  start?: AirStart;
  /** calm without it, whatever wind is set for free flight */
  wind?: Omit<WindSetup, "seed">;
  faults?: Faults;
  judge(): Judge;
}
export interface Judge {
  /** called for every sample */
  look(s: Session, now: Sample): Progress;
  /** what a pilot who can fly would do now; used by the self-test */
  show(s: Session): Wish;
}

const go = (say: string): Progress => ({ done: null, say });
const pass = (say: string): Progress => ({ done: "pass", say });
const fail = (say: string): Progress => ({ done: "fail", say });
/** Throttle a scripted pilot starts from; the height hold does the rest. */
const LEVEL = 0.78;
const flat = (n: Sample) => Math.hypot(n.p[0], n.p[1]);
const ended = (s: Session): Progress | null =>
  s.ending === null ? null : fail(s.ending === "landed" ? "Down already. Again." : "Again.");
const secs = (n: number) => `${Math.ceil(n)} s`;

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

/** Comes down on a heading and flares over the grass. */
function down(s: Session, heading: number): Wish {
  const f = s.flight;
  const z = f.p[2];
  const w = steer(s, heading, 1, 0.3);
  if (z > 2.6) return { bank: w.bank, pitch: 11, throttle: clamp(0.5 - 0.2 * (f.v[2] + 1.4), 0, 0.9) };
  return { bank: 0, pitch: 28, throttle: z > 1.6 ? 0.55 : 0 };
}

export const LESSONS: Lesson[] = [
  {
    id: "launch",
    title: "Launch and climb out",
    goal: "Reach 10 m with the wings within 45 degrees.",
    how: "Full throttle, wait for the beat, throw. Leave the nose alone; small turns only.",
    aids: true,
    judge: () => ({
      look(s, n) {
        const e = ended(s);
        if (e) return e;
        if (Math.abs(n.bank) > 45) return fail("Banked over 45 degrees on the way up. Smaller corrections.");
        if (n.p[2] > 10) return pass(`10 m after ${secs(n.t)}.`);
        if (n.t > 25) return fail("Too slow. Full throttle, nose about 20 degrees up.");
        return go(`${n.p[2].toFixed(0)} of 10 m`);
      },
      show: (s) => ({ ...steer(s, 0, 20, 1), throttle: 1, pitch: 20 }),
    }),
  },
  {
    id: "level",
    title: "Level flight",
    goal: "10 s straight, height within 3 m, heading within 25 degrees.",
    how: "Throttle holds the height. Stick right or left only to bring the wings level.",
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
          if (t >= 10) return pass("10 s level.");
          if (n.t > 25) return fail("Height or heading ran away. Look, move a little, wait.");
          if (!ok)
            return go(
              n.p[2] < 12 ? "Too low: more throttle" : n.p[2] > 18 ? "Too high: less throttle" : "Fly to the right",
            );
          return go(`${secs(10 - t)} left`);
        },
        show: (s) => steer(s, 90, 15, LEVEL),
      };
    },
  },
  turn("right", 1),
  turn("left", -1),
  {
    id: "back",
    title: "Coming back toward yourself",
    goal: "From 70 m away, turn round and pass within 25 m of yourself, never below 6 m.",
    how: "When it comes toward you, push the stick to the side of the low wing.",
    aids: false,
    start: { ahead: 45, right: 10, height: 20, heading: 0 },
    judge: () => {
      let away = 0;
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          away = Math.max(away, flat(n));
          if (n.p[2] < 6) return fail("Below 6 m. Add throttle before the turn.");
          if (flat(n) > 130) return fail("Gone too far. Start the turn at once.");
          if (away > 55 && flat(n) < 25) return pass("Back home.");
          if (n.t > 45) return fail("Took too long.");
          return go(away < 55 ? "Fly out to 55 m" : "Turn round and come back");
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
    id: "glide",
    title: "Motor off at height",
    goal: "From 30 m: motor off for 3 s with the wings within 30 degrees, motor on, back to a climb above 6 m.",
    how: "Throttle to the bottom. The nose drops by itself: let it, then pull a little. Throttle up again.",
    aids: true,
    start: { ahead: 45, right: -50, height: 30, heading: 90 },
    judge: () => {
      const hold = new Hold();
      let done = false;
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          if (n.p[2] < 6) return fail("Below 6 m. Throttle up earlier.");
          if (n.t > 45) return fail("Took too long.");
          if (!done) {
            const off = n.command.throttle < 0.05;
            const t = hold.time(off && Math.abs(n.bank) < 30, n.t);
            if (t >= 3) done = true;
            if (off && Math.abs(n.bank) >= 30) return go("Wings level first");
            return go(off ? `${secs(3 - t)} more` : "Throttle to the bottom");
          }
          if (n.climb > 0.3 && n.command.throttle > 0.3) return pass("Out of the glide and climbing.");
          return go("Throttle up, pull a little");
        },
        show: (s) => {
          const t = s.flight.t;
          const w = steer(s, 90, 40, 1);
          if (t > 1.5 && t < 5.2) return { bank: w.bank, pitch: t < 3 ? 2 : 6, throttle: 0 };
          return t < 1.5 ? steer(s, 90, 30, LEVEL) : { ...w, throttle: 1, pitch: 18 };
        },
      };
    },
  },
  {
    id: "land",
    title: "Slow down and land in the grass",
    goal: "Land within 45 m of yourself, nothing broken, wings within 45 degrees.",
    how: "Come down on part throttle. At 2 m throttle off and pull slowly to the end.",
    aids: true,
    start: { ahead: 25, right: -60, height: 12, heading: 90 },
    judge: () => ({
      look(s, n) {
        if (s.ending === "landed") {
          const d = s.distance;
          return d <= 45 ? pass(`Down ${d.toFixed(0)} m away.`) : fail(`Landed ${d.toFixed(0)} m away. Nearer.`);
        }
        const e = ended(s);
        if (e) return e;
        if (n.t > 60) return fail("Took too long.");
        return go(n.p[2] > 3 ? "Less throttle, come down" : "Throttle off, pull");
      },
      show: (s) => down(s, 90),
    }),
  },
  {
    id: "trim",
    title: "Trim out a fault",
    goal: "Tail a little off. Trim until it flies 4 s with the sticks let go: bank under 20 degrees, climb or sink under 1.5 m/s.",
    how: "Hold it level with the stick, press the trim key for the same side, let go, look.",
    aids: true,
    start: { ahead: 45, right: -50, height: 25, heading: 90 },
    faults: { balance: 0, uneven: 0, trim: [4, 0] },
    judge: () => {
      const hold = new Hold();
      // a radio's own trims move the stick's middle, so "let go" means that the sticks rest, wherever
      let rest = { roll: 0, pitch: 0 };
      // the scripted pilot: next click, and until when he lets go
      let next = 3;
      let free = -1;
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          if (n.p[2] < 5) return fail("Below 5 m. More throttle while you trim.");
          if (n.t > 120) return fail("Took too long.");
          const { roll, pitch, yaw } = n.command;
          const still = Math.abs(roll + yaw - rest.roll) < 0.03 && Math.abs(pitch - rest.pitch) < 0.03;
          if (!still) rest = { roll: roll + yaw, pitch };
          const t = hold.time(still && Math.abs(n.bank) < 20 && Math.abs(n.climb) < 1.5, n.t);
          if (t >= 4) return pass("Flies by itself.");
          if (t > 0.5) return go(`Hands off: ${secs(4 - t)}`);
          if (still && Math.abs(n.bank) > 8)
            return go(`It tips ${n.bank > 0 ? "right: trim left" : "left: trim right"}`);
          return go("Hold it level, trim, let go");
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
    id: "first",
    title: "The first flight",
    goal: "Launch, climb to 15 m, a turn to each side, 2 s of glide above 12 m, land within 60 m, nothing broken.",
    how: "All of it in one flight, as the real one: no wind, full pack, half throttle never below 10 m.",
    aids: false,
    judge: () => {
      const did = { climb: false, right: false, left: false, glide: false };
      const hold = new Hold();
      let turned = 0;
      let landing = 0;
      let most = 0;
      let least = 0;
      let old: number | null = null;
      return {
        look(s, n) {
          if (s.ending === "landed") {
            const all = Object.values(did).every(Boolean);
            if (!all) return fail("Down before all of it was done.");
            return s.distance <= 60
              ? pass("That is the first flight. Do it three times.")
              : fail("Landed too far away.");
          }
          const e = ended(s);
          if (e) return e;
          if (n.t > 150) return fail("Too long: the pack would be low.");
          if (n.p[2] > 15) did.climb = true;
          if (old !== null) turned += turnTo(old, n.heading);
          old = n.heading;
          if (!did.climb) {
            most = least = turned;
            return go("Climb to 15 m");
          }
          most = Math.max(most, turned);
          least = Math.min(least, turned);
          if (turned - least > 150) did.right = true;
          if (most - turned > 150) did.left = true;
          if (!did.right || !did.left)
            return go(did.right ? "Turn left" : did.left ? "Turn right" : "Turn right, then left");
          const off = n.command.throttle < 0.05 && n.p[2] > 12;
          if (hold.time(off, n.t) >= 2) did.glide = true;
          return go(did.glide ? "Land" : "Above 12 m: throttle off for 2 s");
        },
        show(s) {
          if (!did.right || !did.left) return pattern(s, 20);
          if (!did.glide) return { bank: 0, pitch: 5, throttle: 0 };
          // down across the field, in front of the pilot
          const p = s.flight.p;
          const h = s.flight.angles()[2];
          if (!landing && p[2] < 10 && Math.abs(p[1]) > 25 && -h * p[1] > 60 * Math.abs(p[1]))
            landing = p[1] > 0 ? -1 : 1;
          return landing ? down(s, headingTo(s, 28, 25 * landing)) : pattern(s, 8);
        },
      };
    },
  },
  {
    id: "wind",
    title: "Wind: 3 m/s with gusts",
    goal: "40 s above 6 m, never behind you, never over 80 m away.",
    how: "Wind alone only carries it away. The gusts are what tips it. Go from side to side with the nose into the wind, never turn away from it, stay high.",
    aids: false,
    start: { ahead: 35, right: -20, height: 20, heading: 50 },
    wind: { speed: 3, from: 0, gusts: 0.3 },
    judge: () => {
      let way = 1;
      return {
        look(s, n) {
          const e = ended(s);
          if (e) return e;
          if (n.p[2] < 6) return fail("Below 6 m. A gust can take that much: stay higher.");
          if (n.p[0] > 0) return fail("Blown behind you. Nose into the wind sooner.");
          if (flat(n) > 80) return fail("Over 80 m away. Less nose into the wind, let it come back.");
          if (n.t >= 40) return pass("Held. The gusts, not you, decided most of that: first flights in calm air.");
          return go(`${secs(40 - n.t)} more, nose into the wind`);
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
    title: `Gentle turn ${side}`,
    goal: `Half a turn to the ${side}, bank under 45 degrees, no more than 6 m lost.`,
    how: "A little stick, let go, wait. Take the bank out before the end. A little more throttle in the turn.",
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
          if (Math.abs(n.bank) > 45) return fail("Banked over 45 degrees. Less stick, sooner back.");
          if (n.p[2] < 14) return fail("Lost 6 m. More throttle, less bank.");
          if (turned > 175 && Math.abs(n.bank) < 20) return pass("Half a turn, wings level.");
          if (turned > 270) return fail("Turned too far. Take the bank out earlier.");
          if (n.t > 40) return fail("Took too long.");
          return go(turned > 130 ? "Now level the wings" : `${Math.max(0, turned).toFixed(0)} of 180 degrees`);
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
