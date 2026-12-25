/** One flight from hand to grass: the bird, its servos, the wind, and what became of it. */
import type { Bird } from "../model/bird.ts";
import { Flight, STEP, type Touch, type Vec } from "../model/flight.ts";
import { attitude, clamp } from "../model/math.ts";
import { channelsToTail, mixTail, motorAt, Servos, type Command, type Mixed } from "../model/radio.ts";
import { Weather, type WindSetup } from "../model/wind.ts";
import { flightSetup, type Conditions } from "./conditions.ts";

export type Phase = "hand" | "air" | "down";
export type Ending = "landed" | "hard" | "broken" | "trees" | "lost";

export interface AirStart {
  /** metres ahead of the pilot, to the right, up */
  ahead: number;
  right: number;
  height: number;
  /** degrees to the right of straight ahead */
  heading: number;
}

export interface SessionSetup {
  conditions: Conditions;
  wind?: WindSetup;
  /** state of the pack at the start */
  soc?: number;
  /** none: from the hand */
  start?: AirStart;
  /** the motor dies at this second of the flight */
  dies?: number;
  /** is this place in or behind trees? */
  trees?: (x: number, y: number, z: number) => boolean;
}

/** What is remembered of the flight, twenty times a second. */
export interface Sample {
  t: number;
  p: Vec;
  speed: number;
  climb: number;
  pitch: number;
  bank: number;
  heading: number;
  command: Command;
  /** motor switch */
  run: boolean;
  soc: number;
}

/** Sticks at rest, or the tail channels when the radio mixes. */
export type Input = { command: Command } | { mixed: Mixed };
export const REST: Command = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };

/** Where it is thrown from: a helper three metres in front of the pilot, or the bird would fill the picture. */
const HAND: Vec = [-3, 1, 1.9];
/** The arm brings it up to speed within this time, s: 7 m/s over .9 m. */
const THROW = 0.25;
/** Further away than this nobody sees which way it is banked. */
export const FAR = 250;

export class Session {
  readonly bird: Bird;
  readonly setup: SessionSetup;
  readonly flight: Flight;
  readonly servos: Servos;
  readonly weather: Weather;
  readonly trail: Sample[] = [];
  phase: Phase = "hand";
  ending: Ending | null = null;
  /** seconds in the air */
  airTime = 0;
  /** trim added by the simulator, degrees: turn, nose */
  readonly trim = { roll: 0, pitch: 0 };
  command: Command = { ...REST };
  /** the motor switch: off stops the motor at any stick */
  run = true;
  /** the radio is not heard any more */
  lost = false;
  /** volts at the motor at full throttle, as a share of the pack's */
  private readonly end: number;
  private mixed: Mixed | null = null;
  private silent = 0;
  private heard: { tail: [number, number]; motor: number } = { tail: [0, 0], motor: 0 };
  private owed = 0;
  private sampled = -1;
  private clock = 0;
  /** seconds since the arm began to move */
  private arm = -1;

  constructor(bird: Bird, setup: SessionSetup) {
    this.bird = bird;
    this.setup = setup;
    this.flight = new Flight(bird, flightSetup(bird, setup.conditions, setup.soc ?? 1));
    this.end = setup.conditions.case.end ?? bird.motor.end;
    this.servos = new Servos(bird);
    this.weather = new Weather(setup.wind ?? { speed: 0, from: 0, gusts: 0, seed: 1 });
    const l = bird.launch;
    if (setup.start) {
      const s = setup.start;
      const tail = bird.throws.middle + 6;
      this.servos.set(tail, tail, 0.85);
      this.flight.start({
        speed: l.speed,
        pitch: 14,
        heading: s.heading,
        height: s.height,
        place: [-s.ahead, s.right],
        rate: 5,
        tail: [tail, tail],
      });
      const w = this.weather.at(-s.ahead, s.right, s.height, 0);
      for (const k of [0, 1] as const) this.flight.v[k] += w[k];
      this.phase = "air";
    } else {
      this.flight.start({
        speed: 0,
        pitch: l.pitch,
        height: HAND[2],
        place: [HAND[0], HAND[1]],
        rate: 0,
        crank: Math.PI,
      });
      this.hold();
    }
  }

  /** What the sticks say from now on. */
  input(i: Input): void {
    if ("mixed" in i) {
      this.mixed = i.mixed;
      // for the lessons and the words: what the two halves ask for together
      const { right, left, throttle } = i.mixed;
      this.command = { roll: (right - left) / 2, pitch: (right + left) / 2, yaw: 0, throttle };
    } else {
      this.mixed = null;
      this.command = i.command;
    }
  }

  /** The arm starts to move; a quarter of a second later the bird is in the air. */
  launch(): void {
    if (this.phase === "hand" && this.arm < 0) this.arm = 0;
  }

  /** Real time that has passed; flown in whole steps. */
  advance(seconds: number): void {
    this.owed += Math.min(seconds, 0.1);
    while (this.owed >= STEP) {
      this.owed -= STEP;
      this.step();
    }
  }

  step(): void {
    if (this.phase === "down") return;
    const f = this.flight;
    const t = this.bird.throws;
    let tail: [number, number];
    let motor = this.run && !this.dead ? motorAt(this.bird, this.command.throttle) : 0;
    if (this.mixed) tail = channelsToTail(this.bird, this.mixed);
    else tail = mixTail(this.bird, this.command);
    tail = [tail[0] + this.trim.pitch + this.trim.roll, tail[1] + this.trim.pitch - this.trim.roll];
    // the receiver holds the last sticks for a while, then goes to its own place
    this.silent = this.lost ? this.silent + STEP : 0;
    if (this.lost) {
      const { after, tail: held } = this.bird.radio.lost;
      const old = this.heard;
      [tail, motor] = this.silent > after ? [[held, held], 0] : [old.tail, old.motor];
    }
    this.heard = { tail, motor };
    this.servos.step(STEP, clamp(tail[0], t.down, t.up), clamp(tail[1], t.down, t.up), motor);
    const wind = this.weather.around(f.p, f.R, 0.4 * this.bird.span, this.bird.tail.x, this.clock);
    // a crash is over in moments and shakes every part: whole steps would shake it ever harder
    const parts = f.touch ? 2 : 1;
    for (let i = 0; i < parts; i++)
      f.step(STEP / parts, this.servos.angle[0], this.servos.angle[1], this.servos.throttle * this.end, wind);
    this.clock += STEP;
    if (this.phase === "hand") {
      this.hold();
      return;
    }
    this.airTime = f.t;
    if (f.t - this.sampled >= 0.05 || this.sampled < 0) this.sample();
    this.judge();
  }

  /** The motor itself stands still for good. */
  get dead(): boolean {
    return this.phase !== "hand" && this.setup.dies !== undefined && this.flight.t >= this.setup.dies;
  }

  private hold(): void {
    const f = this.flight;
    const l = this.bird.launch;
    if (this.arm >= 0) this.arm += STEP;
    const now = clamp(this.arm / THROW, 0, 1);
    f.p.set(HAND);
    f.p[0] -= (l.speed * THROW * now * now) / 2;
    f.v.set([-l.speed * now, 0, 0]);
    f.w.fill(0);
    f.R.set(attitude(l.pitch, 0, 0));
    f.touch = null;
    f.hits.clear();
    if (now < 1) return;
    f.t = 0;
    this.phase = "air";
  }

  private sample(): void {
    const f = this.flight;
    const [pitch, bank, heading] = f.angles();
    this.sampled = f.t;
    this.trail.push({
      t: f.t,
      p: [f.p[0], f.p[1], f.p[2]],
      speed: Math.hypot(f.v[0], f.v[1]),
      climb: f.v[2],
      pitch,
      bank: f.upsideDown ? 180 : bank,
      heading,
      command: { ...this.command },
      run: this.run,
      soc: f.soc,
    });
    // an hour at most
    if (this.trail.length > 72000) this.trail.shift();
  }

  private judge(): void {
    const f = this.flight;
    if (this.setup.trees?.(f.p[0], f.p[1], f.p[2])) this.finish("trees");
    else if (!f.touch && Math.hypot(f.p[0], f.p[1], f.p[2]) > FAR) this.finish("lost");
    else if (f.touch) {
      const still = Math.hypot(f.v[0], f.v[1], f.v[2]) < 0.4 && f.onGround > 0.3;
      if (f.touch.hit > this.bird.breaks) {
        if (f.t - f.touch.t > 1.2 || still) this.finish("broken");
      } else if (still || f.t - f.touch.t > 6) this.finish(landing(this.bird, f.touch));
    }
  }

  private finish(e: Ending): void {
    this.sample();
    this.phase = "down";
    this.ending = e;
  }

  get touch(): Touch | null {
    return this.flight.touch;
  }

  /** Wind where the pilot stands, m/s. */
  get breeze(): Vec {
    return this.weather.at(0, 0, 1.7, this.clock);
  }

  /** Distance from the pilot, m. */
  get distance(): number {
    return Math.hypot(this.flight.p[0], this.flight.p[1]);
  }
}

/** Nothing broken, wings about level, not on the nose: a landing. */
export function landing(bird: Bird, t: Touch): Ending {
  if (t.hit > bird.breaks) return "broken";
  return Math.abs(t.bank) < 45 && t.part !== "nose" ? "landed" : "hard";
}
