/** What a controller's sticks and switches mean. Pure: numbers in, sticks out. */
import { clamp } from "../model/math.ts";
import type { Input } from "../sim/session.ts";

/** What a controller says right now: axes from -1 to 1 (or whatever it sends), buttons from 0 to 1. */
export interface Raw {
  axes: readonly number[];
  buttons: readonly number[];
}

export type Stick = "roll" | "pitch" | "yaw" | "throttle";
export const STICKS: Stick[] = ["roll", "pitch", "yaw", "throttle"];

export interface AxisMap {
  axis: number;
  /** what the axis sends at its low end, at rest, at its high end */
  min: number;
  mid: number;
  max: number;
  /** high end means left, nose down or throttle low */
  reverse: boolean;
  /** share of the travel around rest that does nothing */
  dead: number;
  /** 0 straight, 1 very soft around rest */
  expo: number;
  /** full stick gives this share */
  rate: number;
}
export const axisMap = (axis: number, reverse = false, more: Partial<AxisMap> = {}): AxisMap => ({
  axis,
  min: -1,
  mid: 0,
  max: 1,
  reverse,
  dead: 0.02,
  expo: 0,
  rate: 1,
  ...more,
});

export type Action =
  "launch" | "restart" | "pause" | "zoom" | "swap" | "cut" | "trimLeft" | "trimRight" | "trimUp" | "trimDown" | "menu";
export const ACTIONS: Action[] = [
  "launch",
  "restart",
  "pause",
  "zoom",
  "swap",
  "cut",
  "trimLeft",
  "trimRight",
  "trimUp",
  "trimDown",
  "menu",
];

/** A button, or a switch that the controller sends as an axis. */
export type Switch =
  /** `released`: on while it is not pressed */
  | { button: number; released?: boolean }
  /** `low`: on below the limit; without it, as first written: on is the side away from 0 */
  | { axis: number; above: number; low?: boolean };

export interface Profile {
  name: string;
  /** who mixes nose and turn into the two tail halves */
  mixing: "simulator" | "radio";
  /** a throttle stick that springs back moves the throttle; one that stays is the throttle */
  throttle: "stays" | "springs";
  sticks: Partial<Record<Stick, AxisMap>>;
  /** only when the radio mixes: channel of the right and the left tail half, high is rear edge up */
  tail?: { right: AxisMap; left: AxisMap };
  switches: Partial<Record<Action, Switch>>;
  /** the switch that lets the motor run */
  motor?: Switch;
  /** the radio stops the motor itself: its throttle channel then falls below the stick's lowest */
  hold?: boolean;
  /** the radio raises the tail itself when the left stick goes down */
  lifts?: boolean;
  calibrated: boolean;
}

/** One axis as a stick from -1 to 1. */
export function shape(m: AxisMap, value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  const span = value >= m.mid ? m.max - m.mid : m.mid - m.min;
  let x = span > 1e-6 ? clamp((value - m.mid) / span, -1, 1) : 0;
  if (m.reverse) x = -x;
  const a = Math.abs(x);
  const past = a <= m.dead ? 0 : (a - m.dead) / (1 - m.dead);
  return Math.sign(x) * m.rate * ((1 - m.expo) * past + m.expo * past * past * past);
}

/** Throttle from 0 to 1 over the whole travel. */
export function shapeThrottle(m: AxisMap, value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  const x = clamp((value - m.min) / Math.max(m.max - m.min, 1e-6), 0, 1);
  const up = m.reverse ? 1 - x : x;
  // the bottom must be reached for sure: it brakes nothing and stops the motor
  return up < 0.03 ? 0 : up;
}

export function isOn(s: Switch | undefined, raw: Raw): boolean {
  if (!s) return false;
  if ("button" in s) return (raw.buttons[s.button] ?? 0) > 0.5 !== !!s.released;
  const v = raw.axes[s.axis] ?? 0;
  if (s.low !== undefined) return s.low ? v < s.above : v > s.above;
  return s.above >= 0 ? v > s.above : v < s.above;
}

/** Does the motor switch let the motor run? Null: there is no such switch. */
export function motorSwitch(p: Profile, raw: Raw): boolean | null {
  if (p.motor) return isOn(p.motor, raw);
  const t = p.sticks.throttle;
  if (!p.hold || !t) return null;
  const v = raw.axes[t.axis] ?? 0;
  const below = (t.reverse ? v - t.max : t.min - v) / (t.max - t.min);
  return below < 0.08;
}

/** Sticks of a controller. A springing throttle moves `held` by the time that passed. */
export function readProfile(p: Profile, raw: Raw, held: number, dt: number): { input: Input; throttle: number } {
  const t = p.sticks.throttle;
  let throttle = held;
  if (t) {
    if (p.throttle === "springs") throttle = clamp(held + shape(t, raw.axes[t.axis]) * dt, 0, 1);
    else throttle = shapeThrottle(t, raw.axes[t.axis]);
  }
  if (p.mixing === "radio" && p.tail) {
    const right = shape(p.tail.right, raw.axes[p.tail.right.axis]);
    const left = shape(p.tail.left, raw.axes[p.tail.left.axis]);
    return { input: { mixed: { right, left, throttle, lifts: p.lifts } }, throttle };
  }
  const stick = (k: "roll" | "pitch" | "yaw") => {
    const m = p.sticks[k];
    return m ? shape(m, raw.axes[m.axis]) : 0;
  };
  return { input: { command: { roll: stick("roll"), pitch: stick("pitch"), yaw: stick("yaw"), throttle } }, throttle };
}

/** Which stick is where: [left up, left right, right up, right right]. */
export const MODES: Record<1 | 2 | 3 | 4, [Stick, Stick, Stick, Stick]> = {
  1: ["pitch", "yaw", "throttle", "roll"],
  2: ["throttle", "yaw", "pitch", "roll"],
  3: ["pitch", "roll", "throttle", "yaw"],
  4: ["throttle", "roll", "pitch", "yaw"],
};
export type Mode = keyof typeof MODES;

/** Name of a controller: browsers add numbers in front or behind. */
export const padName = (id: string): string =>
  id
    .replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, "")
    .replace(/\s*\(.*$/, "")
    .trim() || "Controller";

/** Radios need not fill the range from -1 to 1: this much of it a throttle does reach. */
const REACH = 0.7;

/** What to start from before anything is calibrated. */
export function guessProfile(id: string, standard: boolean, axes: number, mode: Mode): Profile {
  const name = padName(id);
  if (standard) {
    // game controller: up is -1, pulling back lifts the nose
    const [lu, lr, ru, rr] = MODES[mode];
    const soft = { dead: 0.08, expo: 0.4 };
    const sticks: Partial<Record<Stick, AxisMap>> = {};
    const up = (s: Stick, axis: number) => (sticks[s] = axisMap(axis, s === "throttle", soft));
    up(lu, 1);
    up(ru, 3);
    sticks[lr] = axisMap(0, false, soft);
    sticks[rr] = axisMap(2, false, soft);
    const b = (button: number): Switch => ({ button });
    return {
      name,
      mixing: "simulator",
      throttle: "springs",
      sticks,
      calibrated: true,
      switches: {
        launch: b(0),
        cut: b(1),
        restart: b(3),
        zoom: b(5),
        swap: b(4),
        pause: b(9),
        trimUp: b(13),
        trimDown: b(12),
        trimLeft: b(14),
        trimRight: b(15),
      },
    };
  }
  // radios send their channels in order: aileron, elevator, throttle, rudder
  const sticks: Partial<Record<Stick, AxisMap>> = { roll: axisMap(0) };
  if (axes > 1) sticks.pitch = axisMap(1, true);
  if (axes > 2) sticks.throttle = axisMap(2, false, { min: -REACH, max: REACH });
  if (axes > 3) sticks.yaw = axisMap(3);
  return { name, mixing: "simulator", throttle: "stays", sticks, switches: {}, calibrated: false };
}
