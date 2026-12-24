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

interface Hands {
  roll: number;
  pitch: number;
  throttle: number;
  yaw: number;
}
/** Moves a pretend radio through the calibration. `send` turns stick positions into what the radio sends. */
class Pretend {
  readonly c = new Calibrator(guessProfile("Radio", false, 6, 2));
  readonly at: Hands = { roll: 0, pitch: 0, throttle: -1, yaw: 0 };
  readonly send: (s: Hands) => number[];
  constructor(send: (s: Hands) => number[]) {
    this.send = send;
  }
  hold(change: Partial<Hands>, seconds = 0.6): this {
    Object.assign(this.at, change);
    for (let t = 0; t < seconds; t += 0.02) this.c.feed(raw(this.send(this.at)), 0.02);
    return this;
  }
  /** Both sticks along the edges, some times round. */
  circle(
    times = 3,
    own: (x: number, y: number) => Partial<Hands> = (x, y) => ({ roll: x, pitch: y, yaw: x, throttle: y }),
  ) {
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let k = 0; k < 4 * times; k++) {
      const [a, b] = [corners[k % 4], corners[(k + 1) % 4]];
      for (let i = 0; i < 10; i++) {
        const q = i / 10;
        this.hold(own(a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q), 0.02);
      }
    }
    return this;
  }
  rest(throttle = -1): this {
    return this.hold({ roll: 0, pitch: 0, yaw: 0, throttle }, 1.2);
  }
  /** Each stick once, back to the middle after it. */
  moves(): this {
    this.hold({ roll: 1 }).hold({ roll: 0 }).hold({ pitch: 1 }).hold({ pitch: 0 });
    return this.hold({ yaw: 1 }).hold({ yaw: 0 });
  }
}
const cut = (v: number) => Math.max(-1, Math.min(1, v));
const plain = (s: Hands) => [cut(s.roll) * 0.9, -cut(s.pitch) * 0.9, s.throttle * 0.9, s.yaw * 0.9];

describe("calibration", () => {
  it("finds the sticks of a radio that sends them one by one, one of them reversed", () => {
    const { c } = new Pretend(plain).hold({}).circle().rest().moves();
    expect(c.step).toBe("done");
    const p = c.result();
    expect(p).toMatchObject({ mixing: "simulator", throttle: "stays", calibrated: true });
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
    const send = (s: Hands) => [
      way * cut(0.5 * s.pitch + 0.5 * side * s.roll),
      way * cut(0.5 * s.pitch - 0.5 * side * s.roll),
      s.throttle,
      s.yaw,
    ];
    const { c } = new Pretend(send).hold({}).circle().rest().moves();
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
  it("waits for the second stick and for the throttle at its end", () => {
    const p = new Pretend(plain).hold({}).circle(3, (x, y) => ({ roll: x, pitch: y }));
    expect(p.c.step).toBe("ends");
    p.circle(3, (x, y) => ({ yaw: x, throttle: y })).hold({ roll: 0, pitch: 0, yaw: 0, throttle: 0.4 }, 4);
    expect(p.c.step).toBe("rest");
    expect(p.rest().c.step).toBe("roll");
  });
  it("knows a throttle that is reversed, and one that springs back", () => {
    const reversed = new Pretend((s) => [s.roll, s.pitch, -s.throttle, s.yaw]).hold({}).circle().rest().moves();
    expect(reversed.c.result().sticks.throttle).toMatchObject({ axis: 2, reverse: true });
    const pad = new Pretend((s) => [s.yaw, -s.throttle, s.roll, s.pitch]).hold({ throttle: 0 }).circle();
    pad.hold({ roll: 0, pitch: 0, yaw: 0, throttle: 0 }, 3);
    expect(pad.c.step).toBe("throttle");
    pad.hold({ throttle: 1 }).hold({ throttle: 0 }).moves();
    expect(pad.c.step).toBe("done");
    expect(pad.c.result()).toMatchObject({ throttle: "springs", sticks: { throttle: { axis: 1, reverse: true } } });
  });
  it("is not misled by a throttle left exactly in the middle", () => {
    const p = new Pretend(plain).hold({}).circle().hold({ roll: 0, pitch: 0, yaw: 0, throttle: 0 }, 3);
    expect(p.c.step).toBe("throttle");
    p.hold({ throttle: 1 }, 2.5).moves();
    expect(p.c.step).toBe("done");
    expect(p.c.result()).toMatchObject({ throttle: "stays", sticks: { throttle: { axis: 2, reverse: false } } });
  });
  it("does without a rudder, and is not stopped by a switch", () => {
    const three = new Pretend((s) => [s.roll, s.pitch, s.throttle, 0]).hold({}).circle().rest();
    three.hold({ roll: 1 }).hold({ roll: 0 }).hold({ pitch: 1 });
    expect(three.c.step).toBe("done");
    let on = -1;
    const p = new Pretend((s) => [...plain(s), on]).hold({}).circle(1);
    on = 1;
    expect(p.circle(4).rest().moves().c.step).toBe("done");
  });
  it("notices that nothing moves", () => {
    const c = new Calibrator(guessProfile("Radio", false, 4, 2));
    for (let i = 0; i < 500; i++) c.feed(raw([0, 0, 0, 0]), 0.02);
    expect(c.step).toBe("ends");
    expect(c.silent).toBeGreaterThan(8);
  });
});
