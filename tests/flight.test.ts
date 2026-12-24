import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readBird } from "../src/model/bird.ts";
import { Flight, G, STEP } from "../src/model/flight.ts";
import { channelsToTail, mixTail, motorAt, Servos, stickAt } from "../src/model/radio.ts";
import { REST } from "../src/sim/session.ts";
import { Weather } from "../src/model/wind.ts";
import { scaleBird } from "../tools/bird/scale.ts";

const bird = readBird(JSON.parse(readFileSync("birds/ornithopter-1390/bird.json", "utf8")));
const START = { speed: 7, pitch: 12, rate: 5, height: 40, tail: [16, 16] as [number, number] };

/** Mean speed, climb, nose and watts over the last second. */
function average(f: Flight, seconds: number, right: number, left: number, duty: number, dt = STEP) {
  const sum = [0, 0, 0, 0];
  let n = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    f.step(dt, right, left, duty);
    if (f.t < seconds - 1) continue;
    [Math.hypot(f.v[0], f.v[1]), f.v[2], f.angles()[0], f.watts].forEach((v, k) => (sum[k] += v));
    n++;
  }
  return sum.map((v) => v / n);
}

describe("flight model", () => {
  it("gives the same flight every time", () => {
    const fly = () => {
      const f = new Flight(bird, { case: "middle" }).start(START);
      const w = new Weather({ speed: 3, from: 40, gusts: 0.3, seed: 5 });
      for (let i = 0; i < 1500; i++) f.step(STEP, 18 + (i % 7), 16, 0.8, w.around(f.p, f.R, 0.5, 0.5, f.t));
      return [...f.p, ...f.v, ...f.R, f.crank, f.soc];
    };
    expect(fly()).toEqual(fly());
  });

  it("falls like a stone without air on its wings", () => {
    const f = new Flight(bird, { change: { load: 1e-9, CdA: 1e-9 } });
    // no tail, no fin, no sides either
    const bare = { ...bird, side: [], tail: { ...bird.tail, S: 1e-12 }, fin: { ...bird.fin, S: 1e-12 } };
    const g = new Flight(bare, { change: { load: 1e-9, CdA: 1e-9 } }).start({ ...START, rate: 0 });
    for (let i = 0; i < 250; i++) g.step(STEP, 0, 0, 0);
    expect(g.v[2]).toBeCloseTo(-G * 0.5, 2);
    expect(g.v[0]).toBeCloseTo(-7, 2);
    expect(f.mass).toBeCloseTo(bird.mass);
  });

  it("keeps its momentum when only the motor turns the wings", () => {
    const bare = { ...bird, side: [], tail: { ...bird.tail, S: 1e-12 }, fin: { ...bird.fin, S: 1e-12 } };
    const f = new Flight(bare, { change: { load: 1e-9, CdA: 1e-9 } }).start({
      ...START,
      rate: 0,
      speed: 0,
      height: 500,
    });
    // the body bobs against the wings; the whole bird falls as one
    let mean = 0;
    for (let i = 0; i < 1000; i++) {
      f.step(STEP, 0, 0, 0.5);
      if (i >= 500) mean += (f.v[2] + G * f.t) / 500;
    }
    expect(Math.abs(f.crankSpeed)).toBeGreaterThan(20);
    expect(Math.abs(mean)).toBeLessThan(0.15);
    expect(Math.abs(f.v[1])).toBeLessThan(1e-6);
  });

  it("is the same to the left as to the right", () => {
    const fly = (s: number) => {
      const f = new Flight(bird).start({ ...START, bank: 5 * s });
      for (let i = 0; i < 1500; i++) f.step(STEP, 16 + 3 * s, 16 - 3 * s, 0.75);
      const [pitch, bank, heading] = f.angles();
      return [f.p[0], s * f.p[1], f.p[2], pitch, s * bank, s * heading];
    };
    const [a, b] = [fly(1), fly(-1)];
    a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
  });

  it("does not hang on the step", () => {
    const a = average(new Flight(bird).start(START), 3, 17, 17, 0.75);
    const b = average(new Flight(bird).start(START), 3, 17, 17, 0.75, STEP / 4);
    expect(Math.abs(a[0] - b[0])).toBeLessThan(0.3);
    expect(Math.abs(a[1] - b[1])).toBeLessThan(0.3);
    expect(Math.abs(a[2] - b[2])).toBeLessThan(3);
    expect(Math.abs(a[3] - b[3])).toBeLessThan(5);
  });

  it("obeys Froude's law: a copy at half the size flies the same in its own time", () => {
    const k = 0.5;
    const small = scaleBird(bird, k, 2);
    const v = Math.sqrt(k);
    const f = new Flight(bird).start(START);
    const g = new Flight(small).start({ ...START, speed: 7 * v, height: 20, rate: 5 / v });
    for (let i = 0; i < 1000; i++) {
      f.step(STEP, 17, 15, 0.75);
      g.step(STEP * v, 17, 15, 0.75);
    }
    expect(g.p[0] / k).toBeCloseTo(f.p[0], 1);
    expect((g.p[2] - 20) / k).toBeCloseTo(f.p[2] - 40, 1);
    g.angles().forEach((a, i) => expect(Math.abs(a - f.angles()[i])).toBeLessThan(1));
    expect(g.watts / k ** 3.5).toBeCloseTo(f.watts, 0);
  });

  it("comes to rest on the ground and tells how it touched", () => {
    const f = new Flight(bird).start({ ...START, height: 1.5, rate: 0, pitch: 10 });
    for (let i = 0; i < 5000; i++) f.step(STEP, 20, 20, 0);
    expect(f.touch).not.toBeNull();
    expect(f.touch!.hit).toBeGreaterThan(0);
    expect(Math.hypot(...f.v)).toBeLessThan(0.3);
    expect(f.p[2]).toBeLessThan(0.7);
    expect(f.p[2]).toBeGreaterThan(-0.1);
  });

  it("uses up the pack by the amps that flow", () => {
    const f = new Flight(bird).start(START);
    average(f, 2, 16, 16, 0.8);
    expect(f.usedMah / bird.motor.mah).toBeCloseTo(1 - f.soc, 6);
    expect(f.volts).toBeLessThan(f.restingVolts);
  });
});

describe("radio and servos", () => {
  it("mix nose and turn: stick right lifts the right half", () => {
    const [r, l] = mixTail(bird, { roll: 1, pitch: 0, yaw: 0, throttle: 0.5 });
    const t = bird.throws;
    expect(r).toBeCloseTo(Math.min(t.up, t.middle + t.roll));
    expect(l).toBeCloseTo(t.middle - t.roll);
    const { middle, nose, up } = bird.throws;
    expect(mixTail(bird, { roll: 0, pitch: 1, yaw: 0, throttle: 0.5 })).toEqual([middle + nose, middle + nose]);
    expect(mixTail(bird, { roll: 0, pitch: -1, yaw: 0, throttle: 1 })).toEqual([middle - nose, middle - nose]);
    expect(mixTail(bird, { roll: 1, pitch: 1, yaw: 0, throttle: 0 })[0]).toBe(up);
  });
  it("raise the tail with the left stick in its lower half", () => {
    const { middle } = bird.throws;
    const at = (throttle: number) => mixTail(bird, { ...REST, throttle })[0] - middle;
    expect(at(0)).toBeCloseTo(bird.radio.lift);
    expect(at(0.25)).toBeCloseTo(bird.radio.lift / 2);
    expect(at(0.5)).toBe(0);
    expect(at(1)).toBe(0);
    // a radio that does it itself: not twice
    const own = { right: 0.3, left: 0.3, throttle: 0 };
    expect(channelsToTail(bird, own)[0] - channelsToTail(bird, { ...own, lifts: true })[0]).toBeGreaterThan(0);
  });
  it("never bring the motor to a stop with the stick", () => {
    expect(motorAt(bird, 0)).toBe(bird.radio.throttle[0]);
    expect(motorAt(bird, 1)).toBe(1);
    expect(motorAt(bird, 0.125)).toBeCloseTo((bird.radio.throttle[0] + bird.radio.throttle[1]) / 2);
    for (const m of [0.4, 0.6, 0.78, 1]) expect(motorAt(bird, stickAt(bird, m))).toBeCloseTo(m);
    expect(stickAt(bird, 0.1)).toBe(0);
  });
  it("arrive late and no faster than the servo turns", () => {
    const s = new Servos(bird, 0.04);
    const from = s.angle[0];
    for (let i = 0; i < 19; i++) s.step(STEP, from + 10, from + 10, 1);
    expect(s.angle[0]).toBe(from);
    for (let i = 0; i < 10; i++) s.step(STEP, from + 10, from + 10, 1);
    expect(s.angle[0]).toBeGreaterThan(from);
    expect(s.angle[0]).toBeLessThan(from + 10);
    for (let i = 0; i < 100; i++) s.step(STEP, from + 10, from + 10, 1);
    expect(s.angle[0]).toBeCloseTo(from + 10);
  });
});

describe("wind", () => {
  it("has the mean and the gusts that were asked for", () => {
    const w = new Weather({ speed: 4, from: 0, gusts: 0.25, seed: 3 });
    let [mean, square, n] = [0, 0, 0];
    for (let t = 0; t < 900; t += 0.5) {
      const v = w.at(0, 0, 10, t);
      mean += v[0];
      square += (v[0] - 4) ** 2;
      n++;
    }
    expect(mean / n).toBeCloseTo(4, 0);
    expect(Math.sqrt(square / n)).toBeGreaterThan(0.5);
    expect(Math.sqrt(square / n)).toBeLessThan(1.6);
  });
  it("is weaker near the ground", () => {
    const w = new Weather({ speed: 4, from: 90, gusts: 0, seed: 3 });
    expect(Math.abs(w.at(0, 0, 1, 0)[1])).toBeLessThan(Math.abs(w.at(0, 0, 10, 0)[1]) * 0.75);
    expect(w.at(0, 0, 10, 0)[1]).toBeCloseTo(-4);
  });
});
