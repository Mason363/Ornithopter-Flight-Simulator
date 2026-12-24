import { describe, expect, it } from "vitest";
import {
  axisMap,
  guessProfile,
  isOn,
  motorSwitch,
  readProfile,
  shape,
  shapeThrottle,
  type Raw,
} from "../src/controls/profile.ts";
import { Calibrator, SwitchFinder } from "../src/controls/calibrate.ts";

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
  readonly c: Calibrator;
  readonly at: Hands = { roll: 0, pitch: 0, throttle: -1, yaw: 0 };
  readonly send: (s: Hands) => number[];
  /** readings a second, and time since the last one */
  readonly rate: number;
  private since = 0;
  buttons: number[] = [];
  constructor(send: (s: Hands) => number[], motor: "too" | "only" | null = null, rate = 50) {
    this.send = send;
    this.rate = rate;
    this.c = new Calibrator(guessProfile("Radio", false, 6, 2), motor);
  }
  hold(change: Partial<Hands>, seconds = 0.6): this {
    Object.assign(this.at, change);
    for (let t = 0.005; t < seconds; t += 0.01) {
      this.since += 0.01;
      if (this.since < 1 / this.rate - 1e-6) continue;
      this.c.feed(raw(this.send(this.at), this.buttons), this.since);
      this.since = 0;
    }
    return this;
  }
  /** Slides there as a hand does. */
  slide(to: Partial<Hands>, seconds: number): this {
    const from = { ...this.at };
    const keys = Object.keys(to) as (keyof Hands)[];
    for (let t = 0.01; t <= seconds + 1e-6; t += 0.01)
      this.hold(Object.fromEntries(keys.map((k) => [k, from[k] + ((to[k]! - from[k]) * t) / seconds])), 0.01);
    return this;
  }
  /** Both sticks round, one turn in this time. */
  turn(times: number, seconds = 1.2): this {
    for (let t = 0; t < times * seconds; t += 0.01) {
      const [x, y] = [Math.sin((2 * Math.PI * t) / seconds) * 1.2, Math.cos((2 * Math.PI * t) / seconds) * 1.2];
      this.hold({ roll: cut(x), yaw: cut(x), pitch: cut(y), throttle: cut(y) }, 0.01);
    }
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
  /** The same as `moves`, held as long as somebody holds it who waits for the picture. */
  slow(): this {
    for (const k of ["roll", "pitch", "yaw"] as const)
      this.slide({ [k]: 1 }, 0.2)
        .hold({}, 1)
        .slide({ [k]: 0 }, 0.06)
        .hold({}, 0.8);
    return this;
  }
  /** Each stick once, back to the middle after it. */
  moves(): this {
    this.hold({ roll: 1 }).hold({ roll: 0 }).hold({ pitch: 1 }).hold({ pitch: 0 });
    return this.hold({ yaw: 1 }).hold({ yaw: 0 });
  }
}
const cut = (v: number) => Math.max(-1, Math.min(1, v));
const REST_HANDS: Hands = { roll: 0, pitch: 0, throttle: -1, yaw: 0 };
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
    const { c } = new Pretend(send).hold({}).circle().rest().moves().hold({ throttle: 1 }, 1);
    expect(c.step).toBe("done");
    expect(c.radioMixes).toBe(true);
    expect(c.result().lifts).toBeUndefined();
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
  it("finds the tail's true middle when the radio raises the tail with the left stick", () => {
    const lift = (s: Hands) => 0.3 * Math.max(0, -s.throttle);
    const send = (s: Hands) => [
      cut(0.5 * s.pitch + 0.5 * s.roll + lift(s)),
      cut(0.5 * s.pitch - 0.5 * s.roll + lift(s)),
      s.throttle,
      s.yaw,
    ];
    const p = new Pretend(send).hold({}).circle().rest().moves();
    expect(p.c.step).toBe("top");
    expect(p.c.waiting).toBe(false);
    p.hold({ throttle: 1 }, 1);
    const r = p.c.result();
    expect(r).toMatchObject({ mixing: "radio", lifts: true });
    expect(r.tail!.right.mid).toBeCloseTo(0);
    // full forward with the throttle up, which the circling never showed
    expect(r.tail!.right.min).toBeCloseTo(-1, 1);
    expect(r.tail!.left.min).toBeCloseTo(-1, 1);
    expect(readProfile(r, raw(send({ ...REST_HANDS, throttle: 1 })), 0, 0.02).input).toMatchObject({
      mixed: { right: 0, left: 0, throttle: 1, lifts: true },
    });
  });
  it("finds the motor switch first, wherever its on is", () => {
    for (const run of [1, -1]) {
      let sw = -run;
      const p = new Pretend((s) => [...plain(s), sw], "too").hold({}, 0.5);
      expect(p.c.step).toBe("motor");
      sw = run;
      p.hold({}, 1.2);
      expect(p.c.step).toBe("ends");
      const r = p.circle().rest().moves().c.result();
      expect(motorSwitch(r, raw([0, 0, 0, 0, run]))).toBe(true);
      expect(motorSwitch(r, raw([0, 0, 0, 0, -run]))).toBe(false);
    }
  });
  it("sees that the switch acts on the throttle channel itself", () => {
    // held: channel at the very bottom; run: from 35 % up
    let run = false;
    const p = new Pretend((s) => [s.roll, s.pitch, run ? 0.35 + 0.65 * s.throttle : -1, s.yaw], "too").hold({}, 0.5);
    run = true;
    const r = p.hold({}, 1.2).circle().rest().moves().c.result();
    expect(r.motor).toBeUndefined();
    expect(r.hold).toBe(true);
    expect(motorSwitch(r, raw([0, 0, -0.3, 0]))).toBe(true);
    expect(motorSwitch(r, raw([0, 0, -1, 0]))).toBe(false);
    expect(readProfile(r, raw([0, 0, -0.3, 0]), 0, 0.02).throttle).toBe(0);
  });
  it("goes on with the sticks when there is no motor switch", () => {
    const p = new Pretend(plain, "too").hold({}).circle(4).rest().moves();
    expect(p.c.step).toBe("done");
    expect(motorSwitch(p.c.result(), raw([0, 0, 0, 0]))).toBeNull();
  });
  it("adds the motor switch to an old calibration without touching it", () => {
    const old = new Pretend(plain).hold({}).circle().rest().moves().c.result();
    const c = new Calibrator(old, "only");
    for (let t = 0; t < 3; t += 0.02) c.feed(raw([0, 0, 0, 0], [t > 1 ? 1 : 0]), 0.02);
    expect(c.step).toBe("done");
    expect(c.result()).toEqual({ ...old, motor: { button: 0 } });
  });
  it("takes a switch moved away and back for on where it was left", () => {
    const f = new SwitchFinder();
    for (let t = 0; t < 3; t += 0.02) f.feed(raw([t > 0.5 && t < 1.2 ? 1 : -1]), 0.02);
    expect(isOn(f.found!, raw([-1]))).toBe(true);
    expect(isOn(f.found!, raw([1]))).toBe(false);
  });
  it("notices that nothing moves", () => {
    const c = new Calibrator(guessProfile("Radio", false, 4, 2));
    for (let i = 0; i < 500; i++) c.feed(raw([0, 0, 0, 0]), 0.02);
    expect(c.step).toBe("ends");
    expect(c.silent).toBeGreaterThan(8);
  });

  /** An FS-i6X: ends at .7087, roll reversed, switch A as two buttons that swap. */
  const flysky = (s: Hands) => [-s.roll, -s.pitch, s.throttle, s.yaw, 0, 0].map((v) => 0.7087 * v);
  const [OFF, RUN] = [
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (const rate of [100, 60, 8, 4])
    describe(`at ${rate} readings a second`, () => {
      const fresh = (send = flysky, buttons = OFF) => {
        const p = new Pretend(send, "too", rate);
        p.buttons = buttons;
        return p;
      };
      const finish = (p: Pretend) => p.turn(5).hold({ roll: 0, pitch: 0, yaw: 0, throttle: -1 }, 2).slow().c;

      it("finds the switch after the stick that opened the panel went back", () => {
        for (const held of [0, 0.2, 1]) {
          const p = fresh();
          // it opens on the way up: a little further, a third of the way, then down again
          p.at.throttle = -0.6;
          p.slide({ throttle: -0.33 }, 0.15).hold({}, held).slide({ throttle: -1 }, 0.25).hold({}, 0.4);
          expect(p.c.step).toBe("motor");
          p.buttons = RUN;
          p.hold({}, 1.6);
          expect(p.c.step).toBe("ends");
          const c = finish(p);
          expect(c.step).toBe("done");
          const r = c.result();
          expect(motorSwitch(r, raw(flysky(REST_HANDS), RUN))).toBe(true);
          expect(motorSwitch(r, raw(flysky(REST_HANDS), OFF))).toBe(false);
          expect(r.sticks.roll).toMatchObject({ axis: 0, reverse: true });
          expect(r.sticks.throttle!.min).toBeCloseTo(-0.7087);
        }
      });
      it("finds it although the sticks are still on their way, or were pushed before", () => {
        const p = fresh();
        p.slide({ throttle: 1 }, 0.4).slide({ throttle: -1 }, 0.4).slide({ roll: 1 }, 0.2).hold({}, 0.5);
        p.buttons = RUN;
        p.slide({ roll: 0 }, 0.06).slide({ pitch: 0.5 }, 0.3).slide({ pitch: 0 }, 0.06);
        expect(p.c.step).toBe("motor");
        expect(p.hold({}, 1.6).c.step).toBe("ends");
        expect(motorSwitch(finish(p).result(), raw(flysky(REST_HANDS), RUN))).toBe(true);
      });
      it("goes on when the sticks circle straight away, and has no switch then", () => {
        const p = fresh().turn(4);
        expect(p.c.step).not.toBe("motor");
        const c = finish(p);
        expect(c.step).toBe("done");
        expect(motorSwitch(c.result(), raw(flysky(REST_HANDS), OFF))).toBeNull();
      });
      it("is not hurried by a stick moved once or twice, nor by waiting", () => {
        const p = fresh();
        p.slide({ throttle: 1 }, 0.4).slide({ throttle: -1 }, 0.4).hold({}, 1.5).slide({ throttle: 1 }, 0.4);
        p.slide({ throttle: -1 }, 0.4).hold({}, 20);
        expect(p.c.step).toBe("motor");
        expect(p.c.silent).toBe(0);
      });
      it("finds a switch that comes as an axis, and one that holds the throttle", () => {
        for (const own of [true, false]) {
          let run = false;
          const send = (s: Hands) => {
            const v = flysky(s);
            if (own) v[4] = run ? 0.7087 : -0.7087;
            else v[2] = run ? 0.7087 * (0.35 + 0.65 * s.throttle) : -0.7087;
            return v;
          };
          const p = fresh(send, []).slide({ roll: 0.5 }, 0.2).slide({ roll: 0 }, 0.06).hold({}, 1);
          run = true;
          expect(p.hold({}, 1.6).c.step).toBe("ends");
          const c = finish(p);
          expect(c.step).toBe("done");
          const r = c.result();
          expect(motorSwitch(r, raw(send(REST_HANDS)))).toBe(true);
          run = false;
          expect(motorSwitch(r, raw(send(REST_HANDS)))).toBe(false);
        }
      });
    });
  it("asks again when a stick jumped like a switch between two slow readings", () => {
    const p = new Pretend(flysky, "too", 8);
    p.buttons = OFF;
    p.at.throttle = 0;
    p.hold({}, 1).hold({ throttle: -1 }, 1.6);
    expect(p.c.step).toBe("ends");
    p.turn(5).hold({ roll: 0, pitch: 0, yaw: 0, throttle: -1 }, 2).slow();
    expect(p.c.step).toBe("motor");
    p.buttons = RUN;
    p.hold({}, 1.6);
    expect(p.c.step).toBe("done");
    expect(motorSwitch(p.c.result(), raw(flysky(REST_HANDS), OFF))).toBe(false);
    expect(p.c.result().sticks.throttle).toMatchObject({ axis: 2 });
  });
});
