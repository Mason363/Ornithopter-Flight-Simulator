import { describe, expect, it } from "vitest";
import { axisMap, guessProfile, isOn, readProfile, shape, shapeThrottle, type Raw } from "../src/controls/profile.ts";
import { Calibrator } from "../src/controls/calibrate.ts";

const raw = (axes: number[], buttons: number[] = []): Raw => ({ axes, buttons });

describe("one axis", () => {
  it("reaches both ends from an off-centre rest", () => {
    const m = axisMap(0, false, { min: -0.8, mid: 0.1, max: 0.7, dead: 0 });
    expect(shape(m, -0.8)).toBeCloseTo(-1);
    expect(shape(m, 0.1)).toBeCloseTo(0);
    expect(shape(m, 0.7)).toBeCloseTo(1);
    expect(shape(m, 2)).toBeCloseTo(1);
  });
  it("does nothing in the dead zone and starts from 0 after it", () => {
    const m = axisMap(0, false, { dead: 0.1 });
    expect(shape(m, 0.1)).toBe(0);
    expect(shape(m, 0.11)).toBeLessThan(0.02);
    expect(shape(m, 1)).toBeCloseTo(1);
  });
  it("reverses, softens and limits", () => {
    expect(shape(axisMap(0, true, { dead: 0 }), 0.5)).toBeCloseTo(-0.5);
    expect(shape(axisMap(0, false, { dead: 0, expo: 1 }), 0.5)).toBeCloseTo(0.125);
    expect(shape(axisMap(0, false, { dead: 0, rate: 0.6 }), 1)).toBeCloseTo(0.6);
  });
  it("survives an axis that is not there", () => {
    expect(shape(axisMap(9), undefined)).toBe(0);
    expect(shapeThrottle(axisMap(9), NaN)).toBe(0);
  });
  it("gives a throttle that reaches 0", () => {
    const m = axisMap(2, false, { min: -0.9, max: 0.95 });
    expect(shapeThrottle(m, -0.88)).toBe(0);
    expect(shapeThrottle(m, 0.95)).toBeCloseTo(1);
  });
});

describe("game controller", () => {
  it("puts the sticks where the mode says", () => {
    const p2 = guessProfile("Pad (Vendor: 1 Product: 2)", true, 4, 2);
    expect(p2.name).toBe("Pad");
    // right stick to the right and back
    const r = readProfile(p2, raw([0, 0, 1, 1]), 0.5, 0.1);
    expect(r.input).toMatchObject({ command: { roll: 1, pitch: 1, throttle: 0.5 } });
    const p1 = guessProfile("Pad", true, 4, 1);
    expect(readProfile(p1, raw([0, 1, 0, 0]), 0, 0.1).input).toMatchObject({ command: { pitch: 1, roll: 0 } });
  });
  it("moves a throttle that springs back, and keeps it", () => {
    const p = guessProfile("Pad", true, 4, 2);
    let held = 0;
    for (let i = 0; i < 10; i++) held = readProfile(p, raw([0, -1, 0, 0]), held, 0.05).throttle;
    expect(held).toBeCloseTo(0.5);
    expect(readProfile(p, raw([0, 0, 0, 0]), held, 0.05).throttle).toBeCloseTo(0.5);
  });
});

describe("switches", () => {
  it("reads buttons and switches sent as axes", () => {
    expect(isOn({ button: 1 }, raw([], [0, 1]))).toBe(true);
    expect(isOn({ axis: 4, above: 0.3 }, raw([0, 0, 0, 0, 1]))).toBe(true);
    expect(isOn({ axis: 4, above: -0.3 }, raw([0, 0, 0, 0, -1]))).toBe(true);
    expect(isOn(undefined, raw([]))).toBe(false);
  });
});

/** Moves a pretend radio through the calibration. `send` turns stick positions into what the radio sends. */
function calibrate(send: (s: { roll: number; pitch: number; throttle: number; yaw: number }) => number[]) {
  const c = new Calibrator(guessProfile("Radio", false, 6, 2));
  const at = { roll: 0, pitch: 0, throttle: -1, yaw: 0 };
  const hold = (change: Partial<typeof at>, seconds = 0.6) => {
    Object.assign(at, change);
    for (let t = 0; t < seconds; t += 0.02) c.feed(raw(send(at)), 0.02);
  };
  hold({});
  c.next();
  for (let i = 0; i < 100; i++) {
    const a = (i / 100) * 4 * Math.PI;
    hold({ roll: 1.2 * Math.cos(a), pitch: 1.2 * Math.sin(a), throttle: Math.sin(a), yaw: Math.cos(a) }, 0.02);
  }
  for (const k of ["roll", "pitch", "yaw", "throttle"] as const) at[k] = Math.max(-1, Math.min(1, at[k]));
  hold({ roll: 0, pitch: 0, throttle: -1, yaw: 0 }, 0.1);
  c.next();
  hold({ throttle: 1 });
  hold({ throttle: -1 });
  hold({ roll: 1 });
  hold({ roll: 0 });
  hold({ pitch: 1 });
  hold({ pitch: 0 });
  hold({ yaw: 1 });
  return { c, at };
}
const cut = (v: number) => Math.max(-1, Math.min(1, v));

describe("calibration", () => {
  it("finds the sticks of a radio that sends them one by one, one of them reversed", () => {
    const { c } = calibrate((s) => [cut(s.roll) * 0.9, -cut(s.pitch) * 0.9, s.throttle * 0.9, s.yaw * 0.9]);
    expect(c.step).toBe("done");
    const p = c.result();
    expect(p.mixing).toBe("simulator");
    expect(p.sticks.roll).toMatchObject({ axis: 0, reverse: false });
    expect(p.sticks.pitch).toMatchObject({ axis: 1, reverse: true });
    expect(p.sticks.throttle).toMatchObject({ axis: 2 });
    expect(p.sticks.yaw).toMatchObject({ axis: 3 });
    const r = readProfile(p, raw([0.9, -0.9, 0.9, 0]), 0, 0.02);
    expect(r.input).toMatchObject({ command: { roll: 1, pitch: 1, throttle: 1 } });
  });
  it.each([
    ["right half on the first channel", 1, 1],
    ["left half on the first channel", -1, 1],
    ["both servos reversed", 1, -1],
  ])("sees that the radio mixes the tail: %s", (_, side, way) => {
    const send = (s: { roll: number; pitch: number; throttle: number; yaw: number }) => [
      way * cut(0.5 * s.pitch + 0.5 * side * s.roll),
      way * cut(0.5 * s.pitch - 0.5 * side * s.roll),
      s.throttle,
      s.yaw,
    ];
    const { c } = calibrate(send);
    expect(c.step).toBe("done");
    expect(c.radioMixes).toBe(true);
    const p = c.result();
    expect(p.mixing).toBe("radio");
    // stick right: right half up, left half down; not mixed a second time
    const turn = readProfile(p, raw(send({ roll: 1, pitch: 0, throttle: 1, yaw: 0 })), 0, 0.02).input;
    expect("mixed" in turn && turn.mixed.right).toBeGreaterThan(0.4);
    expect("mixed" in turn && turn.mixed.left).toBeLessThan(-0.4);
    const pull = readProfile(p, raw(send({ roll: 0, pitch: 1, throttle: 1, yaw: 0 })), 0, 0.02).input;
    expect("mixed" in pull && Math.min(pull.mixed.right, pull.mixed.left)).toBeGreaterThan(0.4);
  });
  it("says what is wrong when nothing moves", () => {
    const c = new Calibrator(guessProfile("Radio", false, 4, 2));
    c.next();
    for (let i = 0; i < 20; i++) c.feed(raw([0, 0, 0, 0]), 0.02);
    c.next();
    expect(c.step).toBe("ends");
    expect(c.problem).toMatch(/USB mode/);
  });
});
