/**
 * The bird in real time. No browser, no graphics, no clock: the same inputs give the same flight.
 *
 * A rigid body that can move and turn every way, the turning crank, two bending spars and two twisting
 * wings: eleven equations, solved together. Each
 * wing is a still middle strip and six strips on the beating spar. A strip feels its own wind, the wash of all the
 * others and the air it carries along, and the wing twists under its own load. Tail halves, fin, body, motor and
 * pack follow the formulas of the slow solver the wing was fitted to. See docs/flight-model.md.
 *
 * Axes: x to the rear, y to the bird's right, z up. SI; angles at the edges of this file in degrees.
 */
import { PLAIN_FIT, type Bird, type Case, type WingFit } from "./bird.ts";
import { attitude, clamp, interpolate, RAD, solveSymmetric } from "./math.ts";

export const G = 9.81;
export const AIR = 1.225;
/** The step everything is flown with, s. */
/** Push of a flat plate square to the air, against its area and the air's speed (Hoerner, 2D: 1.98). */
const PLATE = 2;
export const STEP = 1 / 500;

const PER_WING = 7;
const STRIPS = 2 * PER_WING;
const HISTORY = 256;
/** unknowns of a step: three ways to go, three to turn, the crank, the bending of either spar, either wing's twist */
export const N = 11;
/** a loaded spar bends like (r / R) to this power */
const BEND = 1.7;
const RPM = 30 / Math.PI;

export type Vec = [number, number, number];
/** Wind in the world, m/s, at a place on the bird: 0 body, 1 right wing, 2 left wing, 3 tail. */
export type Wind = (place: number) => ArrayLike<number>;

export interface Setup {
  /** one of the bird's sets, or its own numbers */
  case?: string | Case;
  /** changes to the case */
  change?: Partial<Case>;
  /** state of the pack, 0 to 1 */
  soc?: number;
  cg?: [number, number];
  /** right wing stronger by this share, left wing weaker */
  uneven?: number;
  /** tail halves off by this much, degrees: right, left */
  trimError?: [number, number];
  /** does the still wing stall? The slow solver knows no stall */
  stall?: boolean;
  ground?: boolean;
  /** weight, warm copper: numbers as used, in place of factors */
  mass?: number;
  ohm?: number;
  /** volts at the motor against the throttle */
  dutyScale?: number;
  fit?: Partial<WingFit>;
}

export interface Start {
  speed?: number;
  pitch?: number;
  bank?: number;
  heading?: number;
  climb?: number;
  height?: number;
  place?: [number, number];
  /** crank turns a second */
  rate?: number;
  crank?: number;
  tail?: [number, number];
}

/** What can touch the ground. */
export type Part = "nose" | "belly" | "right tail" | "left tail" | "fin" | "right wing" | "left wing";

export interface Touch {
  t: number;
  part: Part;
  /** straight down, along the ground, and the touching point's own speed into the ground, m/s */
  sink: number;
  speed: number;
  hit: number;
  pitch: number;
  bank: number;
}

interface Place {
  left: boolean;
  still: boolean;
  /** along the spar, width, chord, mass and its place */
  r: number;
  dr: number;
  c: number;
  m: number;
  mx: number;
  mr: number;
  /** share of the tip's twist */
  twist: number;
  /** how far it moves for one radian of bending, m; the same for its mass */
  bend: number;
  bendMass: number;
  y: number;
  z: number;
  x: number;
  // worked out every step
  front: Vec;
  chord: Vec;
  normal: Vec;
  /** how the spar here moves for one radian of wing angle */
  sweep: Vec;
  wind: Vec;
  along: number;
  square: number;
  lift: number;
}

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const NONE: Vec = [0, 0, 0];

export class Flight {
  readonly bird: Bird;
  readonly fit: WingFit;
  readonly case: Case;
  readonly mass: number;
  readonly ohm: number;
  /** position, speed (world), attitude (body to world, row by row), turning (body axes, rad/s) */
  readonly p = new Float64Array(3);
  readonly v = new Float64Array(3);
  R: Float64Array = new Float64Array(9);
  readonly w = new Float64Array(3);
  /** crank angle from the wings' lowest point, rad; rad/s */
  crank = 0;
  crankSpeed = 0;
  t = 0;
  amps = 0;
  volts = 0;
  watts = 0;
  soc: number;
  usedMah = 0;
  /** work the wings take at the crank, Nm */
  torque = 0;
  /** twist at the tips, rad: right, left */
  readonly twist = [0, 0];
  /** push on each strip, N per metre of span: right middle, six right strips, the same left */
  readonly press = new Float64Array(STRIPS);
  /** how far the spars' tips are bent up, rad seen from the hinge, and how fast */
  readonly bend = [0, 0];
  private readonly bendSpeed = [0, 0];
  readonly tail: [number, number] = [0, 0];
  /** push on right tail half, left tail half, fin, N */
  readonly tailPush = [0, 0, 0];
  /** first touch since the start */
  touch: Touch | null = null;
  /** fastest each part came down on the ground, m/s */
  readonly hits = new Map<Part, number>();
  /** how long something has been touching, s */
  onGround = 0;
  /** felt by the body, body axes, m/s2 */
  readonly felt = new Float64Array(3);
  /** speed the wings give the air at each tail half, body axes, m/s */
  readonly wash: [Vec, Vec] = [
    [0, 0, 0],
    [0, 0, 0],
  ];

  /** for the fit: sees the wings' part of the equations and the last solution */
  probe: ((M: Float64Array, b: Float64Array, last: Float64Array) => void) | null = null;

  /** for the fit: what bird and crank speed up by is known; only the wings' bending and twist are worked out */
  imposed: ArrayLike<number> | null = null;

  private readonly load: [number, number];
  private readonly Kt: number;
  private readonly dutyScale: number;
  private readonly stalls: boolean;
  private readonly hasGround: boolean;
  private readonly trimError: [number, number];
  private readonly body: { mass: number; middle: [number, number] };
  private readonly places: Place[] = [];
  /** speed square to strip i from the trailing vortices of strip j */
  private readonly influence = new Float64Array(STRIPS * STRIPS);
  private readonly lagged = new Float64Array(STRIPS);
  private readonly airPush = new Float64Array(STRIPS);
  /** how far the cloth bellies out, as a share of the chord, and the normal wind that is worth */
  private readonly belly = new Float64Array(STRIPS);
  private readonly twistSpeed = [0, 0];
  private readonly history = new Float64Array(HISTORY * 5);
  private steps = 0;
  private readonly accel = new Float64Array(N);
  /** bends and twists halfway through the step */
  private readonly now = { bend: [0, 0], bendSpeed: [0, 0], twist: [0, 0], twistSpeed: [0, 0] };
  private readonly M = new Float64Array(N * N);
  private readonly b = new Float64Array(N);
  private readonly J = new Float64Array(N);
  /** speed of the body in its own axes */
  private readonly V: Vec = [0, 0, 0];

  constructor(bird: Bird, setup: Setup = {}) {
    this.bird = bird;
    const base =
      typeof setup.case === "object" ? setup.case : (bird.sets[setup.case ?? "middle"] ?? Object.values(bird.sets)[0]);
    const c = (this.case = { ...base, ...setup.change });
    this.fit = { ...PLAIN_FIT, ...bird.fit, ...setup.fit };
    const uneven = setup.uneven ?? 0;
    this.load = [c.load * (1 + uneven), c.load * (1 - uneven)];
    this.mass = setup.mass ?? bird.mass * c.mass;
    this.ohm = setup.ohm ?? bird.motor.ohm * c.ohm;
    this.Kt = RPM / bird.motor.kv;
    this.soc = setup.soc ?? 1;
    this.dutyScale = setup.dutyScale ?? 1;
    this.stalls = setup.stall ?? true;
    this.hasGround = setup.ground ?? true;
    this.trimError = setup.trimError ?? [0, 0];
    const cg = setup.cg ?? bird.cg;
    const mb = this.mass - bird.wing_mass;
    const middle = (i: 0 | 1) => (this.mass * cg[i] - bird.wing_mass * bird.wing_cg[i]) / mb;
    this.body = { mass: mb, middle: [middle(0), middle(1)] };
    this.layOut();
    this.start({});
  }

  /** The body's own middle, wings' moving parts left out: [back, up] in the bird's drawing axes. */
  get middle(): readonly [number, number] {
    return this.body.middle;
  }

  private layOut(): void {
    const w = this.bird.wing;
    const blank = () => ({
      front: [0, 0, 0] as Vec,
      chord: [0, 0, 0] as Vec,
      normal: [0, 0, 0] as Vec,
      sweep: [0, 0, 0] as Vec,
      wind: [0, 0, 0] as Vec,
      along: 0,
      square: 0,
      lift: 0,
    });
    const edges: [number, number][] = [];
    for (const left of [false, true]) {
      const { y, dr, x, c, z, m } = w.mid;
      const middle = { r: 0, dr, c, m, mx: x + c / 2, mr: 0, twist: 0, bend: 0, bendMass: 0, x, y, z };
      this.places.push({ left, still: true, ...middle, ...blank() });
      edges.push([0, w.hinge[0]]);
      for (const { r, dr, c, m, mx, mr } of w.strips) {
        const twist = Math.pow(r / w.R, this.fit.twistShape);
        const bend = w.R * Math.pow(r / w.R, BEND);
        const bendMass = w.R * Math.pow(mr / w.R, BEND);
        this.places.push({
          left,
          still: false,
          r,
          dr,
          c,
          m,
          mx,
          mr,
          twist,
          bend,
          bendMass,
          x: 0,
          y: 0,
          z: 0,
          ...blank(),
        });
        edges.push([w.hinge[0] + r - dr / 2, w.hinge[0] + r + dr / 2]);
      }
    }
    const e = edges.map(([a, b], i) => (this.places[i].left ? [-b, -a] : [a, b]));
    for (let i = 0; i < STRIPS; i++)
      for (let j = 0; j < STRIPS; j++) {
        const y = (e[i][0] + e[i][1]) / 2;
        this.influence[i * STRIPS + j] = (1 / (y - e[j][0]) - 1 / (y - e[j][1])) / 4 / Math.PI;
      }
  }

  start(s: Start): this {
    const speed = s.speed ?? 7;
    const h = (s.heading ?? 0) * RAD;
    this.R = attitude(s.pitch ?? 14, s.bank ?? 0, s.heading ?? 0);
    this.p.set([s.place?.[0] ?? 0, s.place?.[1] ?? 0, s.height ?? 30]);
    this.v.set([-speed * Math.cos(h), speed * Math.sin(h), s.climb ?? 0]);
    this.crank = s.crank ?? 0;
    this.crankSpeed = 2 * Math.PI * (s.rate ?? 5);
    if (s.tail) [this.tail[0], this.tail[1]] = s.tail;
    for (const a of [this.w, this.lagged, this.airPush, this.belly, this.history, this.accel, this.felt]) a.fill(0);
    for (const a of [this.twist, this.twistSpeed, this.bend, this.bendSpeed, ...this.wash, this.tailPush]) a.fill(0);
    this.t = this.amps = this.steps = this.usedMah = this.onGround = 0;
    this.touch = null;
    this.hits.clear();
    return this;
  }

  /** Wing angle at a crank angle, rad, with its first and second slope. */
  wingAngle(crank: number): Vec {
    const c1 = Math.cos(crank);
    const s1 = Math.sin(crank);
    let c = 1;
    let s = 0;
    let a = 0;
    let d = 0;
    let e = 0;
    const row = this.bird.wing.flap;
    for (let k = 0; k < row.length; k++) {
      const re = row[k][0] * c - row[k][1] * s;
      const im = row[k][0] * s + row[k][1] * c;
      a += re;
      d -= k * im;
      e -= k * k * re;
      const t = c * c1 - s * s1;
      s = s * c1 + c * s1;
      c = t;
    }
    return [a, d, e];
  }

  /** Twist of a strip against the body, rear edge up, degrees; counted as in `press`. */
  twistAt(i: number): number {
    const s = this.places[i];
    return (this.twist[s.left ? 1 : 0] * s.twist) / RAD;
  }

  /** How far a strip's cloth bellies up, share of its chord. */
  bellyAt(i: number): number {
    return this.belly[i];
  }

  /** Nose up, bank (right wing down), heading (to the right), degrees. */
  angles(): Vec {
    const R = this.R;
    const pitch = Math.asin(clamp(-R[6], -1, 1));
    return [
      pitch / RAD,
      -Math.asin(clamp(R[7] / Math.max(Math.cos(pitch), 0.05), -1, 1)) / RAD,
      Math.atan2(-R[3], R[0]) / RAD,
    ];
  }

  /** Turning, degrees a second: rolling right, nose up, yawing right. */
  get rates(): Vec {
    return [-this.w[0] / RAD, this.w[1] / RAD, -this.w[2] / RAD];
  }

  get upsideDown(): boolean {
    return this.R[8] < 0;
  }

  get restingVolts(): number {
    const c = this.bird.cell;
    return interpolate(this.soc, c.soc, c.volt) * this.bird.motor.cells;
  }

  private toBody(v: ArrayLike<number>, out: Vec = [0, 0, 0]): Vec {
    const R = this.R;
    out[0] = R[0] * v[0] + R[3] * v[1] + R[6] * v[2];
    out[1] = R[1] * v[0] + R[4] * v[1] + R[7] * v[2];
    out[2] = R[2] * v[0] + R[5] * v[1] + R[8] * v[2];
    return out;
  }

  /** One step. Tail halves in degrees (rear edge up lifts the nose), throttle as share of the pack's volts. */
  step(dt: number, right: number, left: number, duty: number, wind?: Wind | null): void {
    this.tail[0] = right;
    this.tail[1] = left;
    const V = this.toBody(this.v, this.V);
    const air: Vec[] = [NONE, NONE, NONE, NONE];
    if (wind) for (let k = 0; k < 4; k++) air[k] = this.toBody(wind(k));
    const speed = Math.max(2, Math.hypot(V[0] - air[0][0], V[1] - air[0][1], V[2] - air[0][2]));
    // the air is met as the bird moves halfway through the step, reckoned from the last one
    const { accel, w } = this;
    const half = this.imposed ? 0 : dt / 2;
    const start = [this.crank, this.crankSpeed, w[0], w[1], w[2]];
    V[0] += half * (accel[0] - w[1] * V[2] + w[2] * V[1]);
    V[1] += half * (accel[1] - w[2] * V[0] + w[0] * V[2]);
    V[2] += half * (accel[2] - w[0] * V[1] + w[1] * V[0]);
    for (let k = 0; k < 3; k++) w[k] += half * accel[3 + k];
    this.crank += half * this.crankSpeed;
    this.crankSpeed += half * accel[6];
    for (let h = 0; h < 2; h++) {
      const [bends, twists] = [(dt / 2) * accel[7 + h], (dt / 2) * accel[9 + h]];
      this.now.bend[h] = this.bend[h] + (dt / 2) * (this.bendSpeed[h] + bends);
      this.now.bendSpeed[h] = this.bendSpeed[h] + bends;
      this.now.twist[h] = this.twist[h] + (dt / 2) * (this.twistSpeed[h] + twists);
      this.now.twistSpeed[h] = this.twistSpeed[h] + twists;
    }
    const flap = this.wingAngle(this.crank);
    this.M.fill(0);
    this.b.fill(0);
    this.meetTheAir(flap, air);
    this.pushOnWings(dt, flap);
    this.probe?.(this.M, this.b, this.accel);
    this.washAtTail(dt, speed, flap[1] * this.crankSpeed);
    this.torque = -this.b[6];
    this.pushOnBody(air[0], air[3]);
    this.motor(dt, duty);
    [this.crank, this.crankSpeed, w[0], w[1], w[2]] = start;
    if (this.hasGround) this.ground(dt, flap[0]);
    this.bodyMass();
    if (this.imposed) this.solveWings(this.imposed);
    else solveSymmetric(this.M, this.b, N);
    this.move(dt);
  }

  /** Where every strip is, and the wind it meets three quarters back along its chord. */
  private meetTheAir([angle, slope]: Vec, air: Vec[]): void {
    const { V, w, fit, influence, lagged } = this;
    const { hinge, n0 } = this.bird.wing;
    const [bx, bz] = this.body.middle;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const flapping = slope * this.crankSpeed;
    for (let i = 0; i < STRIPS; i++) {
      const s = this.places[i];
      const side = s.left ? -1 : 1;
      const h = s.left ? 1 : 0;
      const twist = this.now.twist[h] * s.twist;
      const st = Math.sin(twist);
      const ct = Math.cos(twist);
      const { front, chord, normal, sweep, wind } = s;
      let sn = 0;
      let cs = 1;
      if (s.still) {
        front[0] = s.x - bx;
        front[1] = side * s.y;
        front[2] = s.z - bz;
      } else {
        sn = sin;
        cs = cos;
        const up = n0 + s.bend * this.now.bend[h];
        front[0] = -bx;
        front[1] = side * (hinge[0] + s.r * cos - up * sin);
        front[2] = hinge[1] + s.r * sin + up * cos - bz;
        sweep[1] = side * (-s.r * sin - n0 * cos);
        sweep[2] = s.r * cos - n0 * sin;
      }
      chord[0] = ct;
      chord[1] = -side * sn * st;
      chord[2] = cs * st;
      normal[0] = -st;
      normal[1] = -side * sn * ct;
      normal[2] = cs * ct;
      const back = 0.75 * s.c;
      const x = front[0] + back * chord[0];
      const y = front[1] + back * chord[1];
      const z = front[2] + back * chord[2];
      const a = air[s.left ? 2 : 1];
      wind[0] = a[0] - V[0] - (w[1] * z - w[2] * y);
      const bending = s.bend * this.now.bendSpeed[h];
      wind[1] = a[1] - V[1] - (w[2] * x - w[0] * z) - sweep[1] * flapping + side * sn * bending;
      wind[2] = a[2] - V[2] - (w[0] * y - w[1] * x) - sweep[2] * flapping - cs * bending;
      let wash = 0;
      for (let j = 0; j < STRIPS; j++) wash += influence[i * STRIPS + j] * lagged[j];
      s.along = dot(wind, chord);
      s.square = dot(wind, normal) - fit.induced * wash;
      s.lift = Math.PI * fit.liftSlope * s.c * (s.still ? fit.middle : 1 + (fit.tip - 1) * s.twist);
    }
  }

  /** Mass of the air a strip takes along when it moves square to itself. */
  private carried(s: Place): number {
    return (this.fit.carried * AIR * this.load[s.left ? 1 : 0] * Math.PI * s.c * s.c * s.dr) / 4;
  }

  private push(at: ArrayLike<number>, f: ArrayLike<number>): void {
    const b = this.b;
    b[0] += f[0];
    b[1] += f[1];
    b[2] += f[2];
    b[3] += at[1] * f[2] - at[2] * f[1];
    b[4] += at[2] * f[0] - at[0] * f[2];
    b[5] += at[0] * f[1] - at[1] * f[0];
  }

  /** Lift, the pull at the front edge, the air carried along and the wings' own mass, all into the equations. */
  private pushOnWings(dt: number, [angle, slope, bend]: Vec): void {
    const { M, b, J, w, fit, lagged, accel } = this;
    const { hinge, n0, R: length } = this.bird.wing;
    const [bx, bz] = this.body.middle;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const flapping = slope * this.crankSpeed;
    const flapGain = bend * this.crankSpeed * this.crankSpeed;
    const half = dt / 2;
    const g = this.toBody([0, 0, -G]);
    const beat = this.crankSpeed / 2 / Math.PI / this.bird.stall.beat;
    const most = this.stalls ? this.bird.stall.cn * (1 + beat * beat) : 0;
    const f: Vec = [0, 0, 0];
    const at: Vec = [0, 0, 0];
    const now = (this.steps % HISTORY) * 5;
    this.history.fill(0, now, now + 5);
    for (let i = 0; i < STRIPS; i++) {
      const s = this.places[i];
      const h = s.left ? 1 : 0;
      const side = s.left ? -1 : 1;
      const { front, chord, normal: n, sweep, wind } = s;
      const twistSpeed = s.still ? 0 : this.now.twistSpeed[h] * s.twist;
      const square = s.square - twistSpeed * 0.75 * s.c;
      const bellied = 2 * this.belly[i] * s.along;
      const settled = s.lift * (square + bellied);
      const vortex = fit.quick * settled + (1 - fit.quick) * lagged[i];
      lagged[i] += (settled - lagged[i]) * Math.min(1, (dt * Math.max(Math.abs(s.along), 1.5)) / (fit.lag * s.c));
      this.history[now + 2 * h + (s.still || s.r < length / 2 ? 0 : 1)] += vortex * s.dr;

      let force = AIR * this.load[h] * vortex * s.dr;
      let flat = 0;
      if (most) {
        const q = s.along * s.along + s.square * s.square + 0.01;
        const cn = (2 * Math.abs(s.along * vortex)) / q / s.c / most;
        force /= Math.pow(1 + cn * cn * cn * cn, 0.25);
        // moved flat through the air a plate meets a drag of 2; it fades out as the air comes along the chord
        const across = (s.square * s.square) / q;
        flat = ((AIR * PLATE * this.load[h]) / 2) * s.c * s.dr * square * Math.abs(square) * across * across;
      }
      const back = fit.pushPoint * s.c;
      const lift = force * s.along + flat;
      // some of the pull at the front edge is kept; the belly leans the push of the front half backwards
      const share = force * (1 - (s.lift * bellied) / (vortex || 1));
      const pull = share * (2 * this.belly[i] * s.along - fit.suction * square);
      for (let k = 0; k < 3; k++) {
        f[k] = lift * n[k] + pull * chord[k];
        at[k] = front[k] + back * chord[k];
      }
      this.push(at, f);
      if (s.still) b[4] -= flat * (0.5 - fit.pushPoint) * s.c;
      else {
        b[6] += (sweep[1] * f[1] + sweep[2] * f[2]) * slope;
        b[7 + h] += s.bend * (cos * f[2] - side * sin * f[1]);
        // the belly's share of the push sits at half the chord
        const belly = AIR * this.load[h] * s.dr * s.along * s.lift * bellied;
        const couple = (belly + flat) * (0.5 - fit.pushPoint) * s.c;
        b[4] -= couple * cos;
        b[5] -= couple * side * sin;
        // the push behind the spar twists the wing; more twist, less push: what changes within the step is counted in
        b[9 + h] += s.twist * (lift * back + couple);
        const eases = AIR * this.load[h] * s.dr * Math.max(s.along, 0) * s.lift * fit.quick * back * s.twist * s.twist;
        const change = half * eases * (0.75 * s.c + half * s.along);
        M[(9 + h) * (N + 1)] += change + s.m * (s.mx * s.twist) ** 2;
        b[9 + h] += change * accel[9 + h];
      }

      // the air carried along: a mass that counts only square to the strip
      const carried = this.carried(s);
      const px = front[0] + 0.5 * s.c * chord[0];
      const py = front[1] + 0.5 * s.c * chord[1];
      const pz = front[2] + 0.5 * s.c * chord[2];
      J[0] = n[0];
      J[1] = n[1];
      J[2] = n[2];
      J[3] = py * n[2] - pz * n[1];
      J[4] = pz * n[0] - px * n[2];
      J[5] = px * n[1] - py * n[0];
      J[6] = s.still ? 0 : (sweep[1] * n[1] + sweep[2] * n[2]) * slope;
      J[7 + h] = s.still ? 0 : s.bend * (cos * n[2] - side * sin * n[1]);
      J[8 - h] = J[10 - h] = 0;
      J[9 + h] = 0.5 * s.c * s.twist;
      const own = s.still ? 0 : flapping;
      let [ax, ay, az] = this.speedingUp(px, py, pz, sweep[1] * own, sweep[2] * own);
      if (!s.still) {
        ay += -side * (s.r * cos - n0 * sin) * flapping * flapping + sweep[1] * flapGain;
        az += (-s.r * sin - n0 * cos) * flapping * flapping + sweep[2] * flapGain;
      }
      const turnX = w[1] * n[2] - w[2] * n[1];
      const turnY = w[2] * n[0] - w[0] * n[2] - side * cos * own;
      const turnZ = w[0] * n[1] - w[1] * n[0] - sin * own;
      const turning = wind[0] * turnX + wind[1] * turnY + wind[2] * turnZ - twistSpeed * s.along;
      const given = ax * n[0] + ay * n[1] + az * n[2] - fit.turnRate * turning;
      let gain = given;
      for (let r = 0; r < N; r++) {
        gain += J[r] * accel[r];
        b[r] -= carried * given * J[r];
        for (let k = 0; k <= r; k++) M[r * N + k] += carried * J[r] * J[k];
      }
      this.airPush[i] = -carried * gain;
      this.press[i] = (lift + this.airPush[i]) / s.dr;
      if (!s.still) {
        const pressure = (lift + this.airPush[i]) / s.c / s.dr;
        const most = fit.bellyMost;
        const shape = Math.tanh((fit.belly * pressure) / most);
        // a belly feeds itself: the push it adds is worked in, so that the step stays calm
        const feeds = fit.belly * (1 - shape * shape) * AIR * this.load[h] * s.along * s.along * (s.lift / s.c) * 2;
        const rate = dt / fit.bellyLag;
        this.belly[i] += (rate * (most * shape - this.belly[i])) / (1 + rate * Math.max(0.2, 1 - feeds * fit.quick));
      }

      // the strip's own mass
      const m = s.m;
      const mx = s.mx - bx;
      const my = s.still ? front[1] : side * (hinge[0] + s.mr * cos - n0 * sin);
      const mz = s.still ? front[2] : hinge[1] + s.mr * sin + n0 * cos - bz;
      const sy = s.still ? 0 : side * (-s.mr * sin - n0 * cos);
      const sz = s.still ? 0 : s.mr * cos - n0 * sin;
      [ax, ay, az] = this.speedingUp(mx, my, mz, sy * flapping, sz * flapping);
      if (!s.still) {
        ay += -side * (s.mr * cos - n0 * sin) * flapping * flapping + sy * flapGain;
        az += (-s.mr * sin - n0 * cos) * flapping * flapping + sz * flapGain;
      }
      f[0] = m * (g[0] - ax);
      f[1] = m * (g[1] - ay);
      f[2] = m * (g[2] - az);
      at[0] = mx;
      at[1] = my;
      at[2] = mz;
      this.push(at, f);
      b[6] += (sy * f[1] + sz * f[2]) * slope;
      b[7 + h] += s.bendMass * (cos * f[2] - side * sin * f[1]);
      this.addMass(m, mx, my, mz, sy * slope, sz * slope, 7 + h, -side * sin * s.bendMass, cos * s.bendMass);
    }
    for (let h = 0; h < 2; h++) {
      // springs halfway through the step, with what this step's own speeding up changes
      const stiff = this.bird.wing.spar * fit.spar * (this.case.stiff ?? 1);
      let change = half * stiff * (fit.sparDamping + half);
      b[7 + h] += change * accel[7 + h] - stiff * (this.now.bend[h] + fit.sparDamping * this.now.bendSpeed[h]);
      M[(7 + h) * (N + 1)] += change + 1e-9;
      const sail = Math.pow(this.case.stiff ?? 1, fit.sailPower);
      const e = this.now.twist[h] - fit.twistRest;
      const steep = sail * (fit.twistSoft + 3 * fit.twistStop * e * e);
      change = half * (fit.twistDamping + half * steep);
      b[9 + h] +=
        change * accel[9 + h] -
        sail * (fit.twistSoft * e + fit.twistStop * e * e * e) -
        fit.twistDamping * this.now.twistSpeed[h];
      M[(9 + h) * (N + 1)] += change + 1e-9;
    }
    this.steps++;
  }

  /** What a point of the turning bird speeds up by, its own speed (0, vy, vz) against the body worked in. */
  private speedingUp(x: number, y: number, z: number, vy: number, vz: number): Vec {
    const w = this.w;
    const cx = w[1] * z - w[2] * y;
    const cy = w[2] * x - w[0] * z;
    const cz = w[0] * y - w[1] * x;
    return [
      w[1] * cz - w[2] * cy + 2 * (w[1] * vz - w[2] * vy),
      w[2] * cx - w[0] * cz - 2 * w[0] * vz,
      w[0] * cy - w[1] * cx + 2 * w[0] * vy,
    ];
  }

  /** A mass at a point that the crank moves by (jy, jz) and the spar's bending, unknown q, by (ky, kz). */
  private addMass(m: number, x: number, y: number, z: number, jy = 0, jz = 0, q = 7, ky = 0, kz = 0): void {
    const M = this.M;
    M[0] += m;
    M[N + 1] += m;
    M[2 * N + 2] += m;
    const [a, b, c] = [3 * N, 4 * N, 5 * N];
    M[a + 1] -= m * z;
    M[a + 2] += m * y;
    M[a + 3] += m * (y * y + z * z);
    M[b] += m * z;
    M[b + 2] -= m * x;
    M[b + 3] -= m * x * y;
    M[b + 4] += m * (x * x + z * z);
    M[c] -= m * y;
    M[c + 1] += m * x;
    M[c + 3] -= m * x * z;
    M[c + 4] -= m * y * z;
    M[c + 5] += m * (x * x + y * y);
    const row = (r: number, uy: number, uz: number) => {
      M[r + 1] += m * uy;
      M[r + 2] += m * uz;
      M[r + 3] += m * (y * uz - z * uy);
      M[r + 4] -= m * x * uz;
      M[r + 5] += m * x * uy;
    };
    row(6 * N, jy, jz);
    M[6 * N + 6] += m * (jy * jy + jz * jz);
    row(q * N, ky, kz);
    M[q * N + 6] += m * (ky * jy + kz * jz);
    M[q * N + q] += m * (ky * ky + kz * kz);
  }

  /** The wings' lift of a moment ago, carried back to the tail as wash. */
  private washAtTail(dt: number, speed: number, flapping: number): void {
    const { fit, history } = this;
    const n = this.steps - 1;
    history[(n % HISTORY) * 5 + 4] = flapping;
    const chord = this.bird.wing.mid.c;
    const back = Math.min(HISTORY - 2, n, (fit.washDelay * (this.bird.tail.x - 0.45 * chord)) / speed / dt);
    const whole = Math.floor(back);
    const part = back - whole;
    const a = ((n - whole) % HISTORY) * 5;
    const c = ((n - Math.min(n, whole + 1)) % HISTORY) * 5;
    const old = (k: number) => history[a + k] * (1 - part) + history[c + k] * part;
    // lift summed along the span, seen as the sinking of an air column as wide as the wing's root is deep
    const size = 1.15 * chord;
    const share = 1 / size / size;
    const beat = (fit.washFlap * old(4) * size) / speed;
    for (let h = 0; h < 2; h++) {
      const own = 2 * h;
      const other = 2 - own;
      const [i, o, xi, xo] = [old(own), old(own + 1), old(other), old(other + 1)];
      const w = this.wash[h];
      w[0] = share * ((fit.washAlong / 2) * (i + o + xi + xo) + beat * (o + xo));
      w[1] = share * (h ? -1 : 1) * fit.washSide * (i + o);
      w[2] = -share * (fit.washInner * i + fit.washOuter * o + fit.crossInner * xi + fit.crossOuter * xo);
    }
  }

  /** Body, fin and tail halves. */
  private pushOnBody(air: Vec, airTail: Vec): void {
    const { V, w, bird } = this;
    const [bx, bz] = this.body.middle;
    const ux = air[0] - V[0];
    const uy = air[1] - V[1];
    const uz = air[2] - V[2];
    const drag = 0.5 * AIR * this.case.CdA * Math.hypot(ux, uy, uz);
    this.push(NONE, [drag * ux, drag * uy, drag * uz]);
    for (const [sx, sz, area] of bird.side) {
      const x = sx - bx;
      const z = sz - bz;
      const v = uy - (w[2] * x - w[0] * z);
      this.push([x, 0, z], [0, 0.5 * AIR * area * Math.abs(v) * v, 0]);
    }
    const seen = (x: number, y: number, z: number, wash: Vec, k: number): Vec => [
      airTail[0] + wash[0] * k - V[0] - (w[1] * z - w[2] * y),
      airTail[1] + wash[1] * k - V[1] - (w[2] * x - w[0] * z),
      airTail[2] + wash[2] * k - V[2] - (w[0] * y - w[1] * x),
    ];
    const f = bird.fin;
    const at: Vec = [f.x - bx, 0, f.z - bz];
    let u = seen(at[0], 0, at[2], NONE, 0);
    let speed = Math.hypot(u[0], u[1], u[2]);
    const slope = f.a / (1 + (speed / f.soft) ** 2);
    const side = 0.5 * AIR * speed * speed * f.S * Math.tanh((slope * u[1]) / Math.max(speed, 0.1));
    this.push(at, [0, side, 0]);
    this.tailPush[2] = side;

    const t = bird.tail;
    const hang = t.vee * RAD;
    const x = t.x - bx;
    const y = (t.y * 3.1) / 3;
    const z = t.z + ((t.y * 0.1) / 3) * Math.tan(hang) - bz;
    for (let h = 0; h < 2; h++) {
      const s = h ? -1 : 1;
      const turn = (this.tail[h] + this.trimError[h]) * RAD;
      u = seen(x, s * y, z, this.wash[h], this.load[h]);
      const n: Vec = [-Math.sin(turn), -s * Math.sin(hang) * Math.cos(turn), Math.cos(hang) * Math.cos(turn)];
      const size = Math.hypot(n[0], n[1], n[2]);
      speed = Math.hypot(u[0], u[1], u[2]);
      const sine = clamp(dot(u, n) / size / Math.max(speed, 0.1), -1, 1);
      const give = 1 - Math.min(0.7, (speed / t.soft) ** 2);
      const q = (0.5 * AIR * speed * speed * t.S * t.cn * Math.tanh((t.a * sine) / t.cn / give)) / size;
      const skin = 0.5 * AIR * speed * t.S * t.side;
      this.push([x, s * y, z], [q * n[0] + skin * u[0], q * n[1], q * n[2] + skin * u[2]]);
      this.tailPush[h] = q * size;
    }
  }

  private bodyMass(): void {
    const { M, b, w } = this;
    const [Ix, Iy, Iz, Ixz] = this.bird.inertia;
    const m = this.body.mass;
    const g = this.toBody([0, 0, -G]);
    this.addMass(m, 0, 0, 0);
    M[3 * N + 3] += Ix;
    M[4 * N + 4] += Iy;
    M[5 * N + 5] += Iz;
    M[5 * N + 3] += Ixz;
    for (let k = 0; k < 3; k++) b[k] += m * g[k];
    const Hx = Ix * w[0] + Ixz * w[2];
    const Hy = Iy * w[1];
    const Hz = Ixz * w[0] + Iz * w[2];
    b[3] -= w[1] * Hz - w[2] * Hy;
    b[4] -= w[2] * Hx - w[0] * Hz;
    b[5] -= w[0] * Hy - w[1] * Hx;
  }

  /** Motor, controller, pack, gears. A throttle pulled back brakes the motor; at the bottom it rolls. */
  private motor(dt: number, duty: number): void {
    const m = this.bird.motor;
    const d = this.dutyScale * duty;
    const rotor = this.crankSpeed * m.ratio;
    const ohm = this.ohm + this.case.x * Math.abs(rotor) * RPM;
    this.volts = this.restingVolts - this.amps * d * this.case.rint;
    const I = d > 0 ? (this.volts * d - rotor * this.Kt) / ohm : 0;
    this.amps = I;
    const idle = (m.i0 + m.i1 * Math.abs(rotor) * this.Kt) * Math.tanh(rotor / 20);
    const turn = (I - idle) * this.Kt + m.share * this.case.x * RPM * I * Math.abs(I);
    const passed = this.torque > 0 ? this.case.gears : 1 / this.case.gears;
    this.b[6] += passed * turn * m.ratio;
    // the back voltage that rises within this step is counted in, which keeps the step calm
    const back = d > 0 ? (dt * (this.Kt * m.ratio) ** 2) / ohm / 2 : 0;
    this.M[6 * N + 6] += passed * (m.jm * m.ratio * m.ratio + back);
    this.b[6] += passed * back * this.accel[6];
    this.watts = ((I * d) / m.esc) * this.volts;
    const mAh = (((I * d) / m.esc) * dt) / 3.6;
    this.usedMah += mAh;
    this.soc = clamp(this.soc - mAh / m.mah, 0, 1);
  }

  /** What can touch the ground, from the body's middle. */
  hull(angle: number): [Part, number, number, number][] {
    const h = this.bird.hull;
    const w = this.bird.wing;
    const [bx, bz] = this.body.middle;
    const y = w.hinge[0] + w.R * Math.cos(angle);
    const z = w.hinge[1] + w.R * Math.sin(angle);
    return [
      ["nose", h.nose[0] - bx, 0, h.nose[1] - bz],
      ["belly", h.belly[0] - bx, 0, h.belly[1] - bz],
      ["right tail", h.tail[0] - bx, h.tail[1], h.tail[2] - bz],
      ["left tail", h.tail[0] - bx, -h.tail[1], h.tail[2] - bz],
      ["fin", h.fin[0] - bx, 0, h.fin[1] - bz],
      ["right wing", 0.05 - bx, y, z - bz],
      ["left wing", 0.05 - bx, -y, z - bz],
    ];
  }

  private ground(dt: number, angle: number): void {
    if (this.p[2] > 0.8 * this.bird.span) {
      this.onGround = 0;
      return;
    }
    const { R, V, w, b } = this;
    let touching = false;
    for (const [part, x, y, z] of this.hull(angle)) {
      const height = this.p[2] + R[6] * x + R[7] * y + R[8] * z;
      if (height > 0) continue;
      touching = true;
      const u: Vec = [V[0] + w[1] * z - w[2] * y, V[1] + w[2] * x - w[0] * z, V[2] + w[0] * y - w[1] * x];
      const up = R[6] * u[0] + R[7] * u[1] + R[8] * u[2];
      const wing = part.endsWith("wing");
      this.hits.set(part, Math.max(-up, this.hits.get(part) ?? 0));
      if (!this.touch) {
        const [pitch, bank] = this.angles();
        const speed = Math.hypot(this.v[0], this.v[1]);
        this.touch = { t: this.t, part, sink: -this.v[2], speed, hit: -up, pitch, bank };
      }
      const firm = (wing ? 120 : 950) * this.mass;
      // grass gives back little: over half of what would stop a bounce at once
      const damp = (wing ? 13 : 35) * this.mass;
      const N = clamp(-firm * (height + dt * up) - damp * up, 0, 270 * this.mass);
      const slip: Vec = [u[0] - R[6] * up, u[1] - R[7] * up, u[2] - R[8] * up];
      const rate = Math.hypot(slip[0], slip[1], slip[2]);
      const drag = Math.min(0.55 * N, 8 * this.mass * rate) / Math.max(rate, 1e-6);
      const push = [N * R[6] - drag * slip[0], N * R[7] - drag * slip[1], N * R[8] - drag * slip[2]];
      this.push([x, y, z], push);
      if (N > 0) {
        // the contact changes within the step as well: counted in, or a light wing tip would hop for ever
        this.resist([x, y, z], [R[6], R[7], R[8]], (damp + firm * dt) * dt);
        this.resist([x, y, z], [R[0], R[1], R[2]], drag * dt);
        this.resist([x, y, z], [R[3], R[4], R[5]], drag * dt);
      }
    }
    this.onGround = touching ? this.onGround + dt : 0;
    if (touching) for (let k = 0; k < 3; k++) b[3 + k] -= 0.03 * this.mass * w[k];
  }

  private move(dt: number): void {
    const { b, R, p, v, w } = this;
    for (let k = 0; k < 3; k++) {
      const a = R[3 * k] * b[0] + R[3 * k + 1] * b[1] + R[3 * k + 2] * b[2];
      p[k] += v[k] * dt + (a * dt * dt) / 2;
      v[k] += a * dt;
      this.felt[k] = b[k];
    }
    const x = w[0] * dt + (b[3] * dt * dt) / 2;
    const y = w[1] * dt + (b[4] * dt * dt) / 2;
    const z = w[2] * dt + (b[5] * dt * dt) / 2;
    // on the ground the grass holds it: without that a motor left on whirls the light body faster and faster
    const most = this.touch ? 15 : 60;
    for (let k = 0; k < 3; k++) w[k] = clamp(w[k] + b[3 + k] * dt, -most, most);
    const a = Math.hypot(x, y, z);
    if (a > 1e-12) {
      const s = Math.sin(a) / a;
      const c = (1 - Math.cos(a)) / a / a;
      const o = Math.cos(a);
      for (let i = 0; i < 9; i += 3) {
        const [q, r, t] = [R[i], R[i + 1], R[i + 2]];
        R[i] = q * (o + c * x * x) + r * (c * x * y + s * z) + t * (c * x * z - s * y);
        R[i + 1] = q * (c * x * y - s * z) + r * (o + c * y * y) + t * (c * y * z + s * x);
        R[i + 2] = q * (c * x * z + s * y) + r * (c * y * z - s * x) + t * (o + c * z * z);
      }
    }
    if ((this.steps & 63) === 0) this.squareUp();
    this.crank += this.crankSpeed * dt + (b[6] * dt * dt) / 2;
    this.crankSpeed += b[6] * dt;
    this.accel.set(b);
    for (let h = 0; h < 2; h++) {
      this.twist[h] = clamp(this.twist[h] + (this.twistSpeed[h] + (b[9 + h] * dt) / 2) * dt, -1.3, 1.3);
      this.twistSpeed[h] = clamp(this.twistSpeed[h] + b[9 + h] * dt, -60, 60);
      this.bend[h] = clamp(this.bend[h] + (this.bendSpeed[h] + (b[7 + h] * dt) / 2) * dt, -0.5, 0.5);
      this.bendSpeed[h] = clamp(this.bendSpeed[h] + b[7 + h] * dt, -60, 60);
    }
    this.t += dt;
  }

  /** Takes the rounding out of the attitude. */
  private squareUp(): void {
    const R = this.R;
    const d = (i: number, j: number) => R[i] * R[j] + R[i + 3] * R[j + 3] + R[i + 6] * R[j + 6];
    const scale = (i: number, k: number) => {
      for (let q = i; q < 9; q += 3) R[q] *= k;
    };
    scale(0, 1 / Math.sqrt(d(0, 0)));
    const s = d(0, 1);
    for (let q = 0; q < 9; q += 3) R[q + 1] -= s * R[q];
    scale(1, 1 / Math.sqrt(d(1, 1)));
    R[2] = R[3] * R[7] - R[6] * R[4];
    R[5] = R[6] * R[1] - R[0] * R[7];
    R[8] = R[0] * R[4] - R[3] * R[1];
  }

  private solveWings(known: ArrayLike<number>): void {
    const { M, b } = this;
    const small = new Float64Array(16);
    const rest = new Float64Array(4);
    for (let r = 0; r < 4; r++) {
      rest[r] = b[7 + r];
      for (let k = 0; k < 7; k++) rest[r] -= M[(7 + r) * N + k] * known[k];
      for (let k = 0; k <= r; k++) small[4 * r + k] = M[(7 + r) * N + 7 + k];
    }
    solveSymmetric(small, rest, 4);
    for (let k = 0; k < 7; k++) b[k] = known[k];
    b.set(rest, 7);
  }

  /** Adds something that resists a point's speeding up in one direction, like a mass. */
  private resist([x, y, z]: Vec, d: Vec, much: number): void {
    const j = [d[0], d[1], d[2], y * d[2] - z * d[1], z * d[0] - x * d[2], x * d[1] - y * d[0]];
    for (let r = 0; r < 6; r++) for (let k = 0; k <= r; k++) this.M[r * N + k] += much * j[r] * j[k];
  }

  /** Puts the bird into a recorded state; what its air remembers stays. For the fit. */
  place(s: Recorded): void {
    this.p.set(s.p);
    this.v.set(s.v);
    this.R = attitude(...s.angles);
    this.w.set([-s.rates[0] * RAD, s.rates[1] * RAD, -s.rates[2] * RAD]);
    this.crank = s.crank;
    this.crankSpeed = s.crankSpeed;
    this.amps = s.amps;
    this.soc = s.soc;
    this.t = s.t;
  }
}

export interface Recorded {
  t: number;
  p: Vec;
  v: Vec;
  angles: Vec;
  rates: Vec;
  crank: number;
  crankSpeed: number;
  amps: number;
  soc: number;
}
