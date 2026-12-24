/** What became of a flight: how it ended, what broke, and the one thing to do better. */
import type { Part } from "../model/flight.ts";
import { BOTTOM } from "../model/radio.ts";
import type { Ending, Sample, Session } from "./session.ts";

export type Tip =
  | "throttleFirst"
  | "lowWing"
  | "small"
  | "bank"
  | "nose"
  | "push"
  | "dive"
  | "motor"
  | "empty"
  | "throttle"
  | "sink"
  | "flare"
  | "near"
  | "chop"
  | "cut"
  | "dead"
  | "switch";

export interface Report {
  ending: Ending;
  /** the part that hit first, then the others that hit as hard */
  broken: Part[];
  tip: Tip | null;
}

const last = (trail: Sample[], seconds: number) => {
  const end = trail[trail.length - 1].t;
  return trail.filter((s) => s.t >= end - seconds);
};

/** How often the turn stick went from clearly one side to clearly the other. */
export function swings(trail: Sample[]): number {
  let n = 0;
  let side = 0;
  for (const s of trail) {
    const r = s.command.roll + s.command.yaw;
    const now = r > 0.35 ? 1 : r < -0.35 ? -1 : 0;
    if (now && now !== side) {
      if (side) n++;
      side = now;
    }
  }
  return n;
}

function why(session: Session): Tip {
  // the moments before it touched, not the slide after
  const t = session.touch?.t ?? Infinity;
  const trail = session.trail.filter((s) => s.t <= t);
  if (trail.length < 4) return "throttleFirst";
  const end = last(trail, 2.5);
  const now = trail[trail.length - 1];
  const full = Math.max(...trail.slice(0, 20).map((s) => s.command.throttle));
  if (now.t < 3 && !session.setup.start && full < 0.8) return "throttleFirst";
  if (session.dead) return "dead";
  if (!now.run) return "cut";
  const steep = Math.max(...end.map((s) => Math.abs(s.bank)));
  const toward = end.filter((s) => {
    // flying to the pilot, and the stick pushed the bank further
    const [x, y] = s.p;
    const h = (s.heading * Math.PI) / 180;
    const home = (x * -Math.cos(h) + y * Math.sin(h)) / Math.max(Math.hypot(x, y), 1);
    return home < -0.6 && s.bank * s.command.roll > 5;
  }).length;
  if (toward > end.length * 0.35) return "lowWing";
  if (swings(last(trail, 6)) >= 4) return "small";
  const low = Math.min(...end.map((s) => s.pitch));
  const pushed = end.reduce((s, q) => s + q.command.pitch, 0) / end.length;
  if (low < -25 && pushed < -0.5) return "push";
  if (steep > 60) return "bank";
  const high = Math.max(...last(trail, 5).map((s) => s.pitch));
  const back = last(trail, 5);
  const chopped = back.some((s, i) => i > 0 && s.command.throttle < BOTTOM && back[i - 1].command.throttle > BOTTOM);
  if (high > 45 && low < 10) return chopped ? "chop" : "nose";
  if (low < -25) return pushed < -0.2 ? "push" : "dive";
  if (now.command.throttle < 0.35 && !session.bird.radio.switch) return "motor";
  if (now.soc < 0.08) return "empty";
  return now.command.throttle < BOTTOM || now.command.throttle > 0.8 ? "sink" : "throttle";
}

/** Came down with the motor switched off. */
function cutInAir(s: Session): boolean {
  if (!s.touch || s.dead) return false;
  const before = s.trail.filter((q) => q.t <= s.touch!.t);
  return before.length > 0 && !before[before.length - 1].run;
}

/** One breaking speed for every part: the bird's file gives no other. */
function broken(s: Session): Part[] {
  if (s.ending !== "broken" || !s.touch) return [];
  const { part } = s.touch;
  return [part, ...[...s.flight.hits].flatMap(([p, hit]) => (p !== part && hit > s.bird.breaks ? [p] : []))];
}

export function report(s: Session): Report | null {
  const { ending, touch } = s;
  if (!ending) return null;
  let tip: Tip | null;
  const left = ending === "landed" && s.run && s.bird.radio.switch;
  if (ending === "trees" || ending === "lost") tip = "near";
  else if (ending !== "landed") tip = why(s);
  // down again within seconds of the throw: that was no landing
  else if (!s.setup.start && touch && touch.t < 4) tip = why(s);
  else if (cutInAir(s)) tip = "cut";
  else if (left) tip = "switch";
  else tip = touch && touch.hit > s.bird.breaks / 2 ? "flare" : null;
  return { ending, broken: broken(s), tip };
}
