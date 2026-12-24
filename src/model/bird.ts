/** A bird as data. The format is described in docs/bird-format.md. */

export const BIRD_FORMAT = "ornithopter-bird";
export const BIRD_VERSION = 1;

/** One slice of a wing, square to the spar. Lengths in m, masses in kg. */
export interface Strip {
  /** distance of its middle from the hinge, along the spar */
  r: number;
  /** width along the spar */
  dr: number;
  /** chord */
  c: number;
  /** mass, how far back it lies, how far out it lies */
  m: number;
  mx: number;
  mr: number;
}

/** What was fitted: how the strips answer the air. See docs/flight-model.md. */
export interface WingFit {
  liftSlope: number;
  induced: number;
  quick: number;
  lag: number;
  carried: number;
  suction: number;
  pushPoint: number;
  middle: number;
  tip: number;
  twistSoft: number;
  twistStop: number;
  twistDamping: number;
  twistRest: number;
  twistShape: number;
  belly: number;
  bellyMost: number;
  bellyLag: number;
  sailPower: number;
  spar: number;
  sparDamping: number;
  washInner: number;
  washOuter: number;
  crossInner: number;
  crossOuter: number;
  washAlong: number;
  washDelay: number;
  washSide: number;
  washFlap: number;
  turnRate: number;
}

/** Values from thin-wing theory. A bird without a fit flies on these. */
export const PLAIN_FIT: Readonly<WingFit> = {
  liftSlope: 1,
  induced: 1,
  quick: 0.5,
  lag: 1.5,
  carried: 0.9,
  suction: 0.18,
  pushPoint: 0.25,
  middle: 1,
  tip: 1,
  twistSoft: 0.12,
  twistStop: 0.6,
  twistDamping: 0.004,
  twistRest: 0,
  twistShape: 1,
  belly: 0.0006,
  bellyMost: 0.1,
  bellyLag: 0.01,
  sailPower: 0.5,
  spar: 1,
  sparDamping: 0.02,
  washInner: 0.15,
  washOuter: 0.15,
  crossInner: 0.05,
  crossOuter: 0.05,
  washAlong: 0,
  washDelay: 1,
  washSide: 0.1,
  washFlap: 0,
  turnRate: 1,
};

/** The things nobody knows before a bird has flown, as one possible set. Factors on the bird's own numbers. */
export interface Case {
  label?: string;
  /** the air's push on the wings against the model */
  load: number;
  mass: number;
  /** drag area of body and rigging, m2 */
  CdA: number;
  /** share of the motor's work that passes the gears */
  gears: number;
  ohm: number;
  /** pack's inner resistance, ohm */
  rint: number;
  /** motor: drop that grows with speed, ohm per rpm */
  x: number;
  stiff?: number;
  /** throttle end point set for this kind of air; none: the motor's */
  end?: number;
  /** share of the pack that may be used */
  usable: number;
}

export interface Bird {
  format: typeof BIRD_FORMAT;
  version: number;
  id: string;
  name: string;
  about?: string;
  span: number;
  mass: number;
  /** balance point [back from the spar, up from the crank axles] */
  cg: [number, number];
  /** the wings' moving parts */
  wing_mass: number;
  wing_cg: [number, number];
  /** body without the wings' moving parts, about its own middle: Ix, Iy, Iz, Ixz */
  inertia: [number, number, number, number];
  CdA: number;
  wing: {
    hinge: [number, number];
    /** spar above the hinge */
    n0: number;
    /** stiffness of the spar: push x R (r / R)^1.7, summed along it, for one radian of tip angle seen from the hinge, Nm */
    spar: number;
    R: number;
    strips: Strip[];
    /** the still middle, one side: place, width, front edge, chord, height, mass */
    mid: { y: number; dr: number; x: number; c: number; z: number; m: number };
    /** wing angle over one turn of the crank, rad: sum of a cos k - b sin k, k = 0, 1, ... */
    flap: [number, number][];
  };
  tail: { S: number; x: number; z: number; y: number; vee: number; a: number; cn: number; soft: number; side: number };
  fin: { S: number; x: number; z: number; a: number; soft: number };
  /** what the wind pushes on from the side: back, up, area times drag factor */
  side: [number, number, number][];
  motor: {
    kv: number;
    ohm: number;
    x: number;
    share: number;
    i0: number;
    i1: number;
    jm: number;
    ratio: number;
    cells: number;
    mah: number;
    esc: number;
    /** throttle end point: share of the pack's volts at full stick */
    end: number;
    name?: string;
  };
  cell: { soc: number[]; volt: number[] };
  servo: { speed: number; gap: number };
  /** tail halves, degrees, rear edge up is positive: sticks let go, the ends, what a full stick adds to each half */
  throws: { middle: number; up: number; down: number; nose: number; roll: number };
  /** what the radio makes of the left stick and of a lost signal */
  radio: {
    /** motor over the stick's travel, 0 to 1, evenly spaced, straight in between */
    throttle: number[];
    /** degrees that both tail halves rise at the bottom of the stick, less up to its middle */
    lift: number;
    /** a switch stops the motor, the stick alone does not */
    switch: boolean;
    /** without a signal: motor off after this time, s, tail halves at this angle */
    lost: { after: number; tail: number };
  };
  /** the still wing stalls at this push, and how fast it must beat not to */
  stall: { cn: number; beat: number };
  /** what touches the ground first: [back, up] */
  hull: {
    nose: [number, number];
    belly: [number, number];
    tail: [number, number, number];
    fin: [number, number];
  };
  /** hand launch that was worked out for it: m/s, nose up */
  launch: { speed: number; pitch: number; throttle: number; tail: number };
  /** speed at which the nose hits hard enough to break something, m/s */
  breaks: number;
  sets: Record<string, Case>;
  fit?: Partial<WingFit>;
  shape?: string;
}

const number = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

type Loose = Record<string, unknown>;
const object = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);

/** Fills in what a solver does not know: servos, throws, launch, what touches the ground. Sizes follow the span. */
function complete(b: Loose): Loose {
  const { wing, tail, fin, cg } = b as unknown as Bird;
  if (
    !object(wing) ||
    !object(tail) ||
    !object(fin) ||
    !Array.isArray(cg) ||
    !number(wing.R) ||
    !Array.isArray(wing.hinge)
  )
    return b;
  const span = number(b.span) ? b.span : 2 * (wing.hinge[0] + wing.R);
  const k = span / 1.4;
  const v = Math.sqrt(k);
  const own = (name: string) => (object(b[name]) ? (b[name] as Loose) : {});
  return {
    ...b,
    name: b.name ?? b.id,
    span,
    // no number given: a spar that hardly bends
    wing: { ...wing, spar: wing.spar ?? 100 * k ** 4 },
    tail: { ...tail, side: tail.side ?? 0.02 },
    servo: { speed: 400, gap: 0.4, ...own("servo") },
    throws: { middle: 8, up: 35, down: -20, nose: 12, roll: 20, ...own("throws") },
    radio: { throttle: [0, 1], lift: 0, switch: false, lost: { after: 2, tail: 8 }, ...own("radio") },
    stall: { cn: 1, beat: 1.5 / v, ...own("stall") },
    hull: {
      nose: [cg[0] - 0.22 * k, 0.05 * k],
      belly: [cg[0] - 0.05 * k, -0.05 * k],
      tail: [tail.x + 0.15 * k, tail.y, tail.z - 0.05 * k],
      fin: [fin.x + 0.1 * k, fin.z + 0.12 * k],
      ...own("hull"),
    },
    launch: { speed: 7 * v, pitch: 10, throttle: 1, tail: 15, ...own("launch") },
    breaks: b.breaks ?? 6.3 * v,
    motor: { end: 1, ...own("motor") },
  };
}

/** Every problem with a bird file, in words. Empty: the bird can be flown. */
export function birdProblems(data: unknown): string[] {
  if (typeof data !== "object" || data === null) return ["This is not a bird file: it holds no object."];
  const b = complete(data as Loose) as Partial<Bird> & Loose;
  const out: string[] = [];
  if (b.format !== BIRD_FORMAT) return [`This is not a bird file: "format" must be "${BIRD_FORMAT}".`];
  if (!number(b.version) || b.version > BIRD_VERSION)
    return [`This bird file is version ${String(b.version)}, newer than this simulator. Update the simulator.`];
  const need = (path: string, test: (v: unknown) => boolean, what: string) => {
    const v = path
      .split(".")
      .reduce<unknown>(
        (o, k) => (typeof o === "object" && o !== null ? (o as Record<string, unknown>)[k] : undefined),
        b,
      );
    if (!test(v)) out.push(`"${path}" must be ${what}.`);
  };
  const positive = (v: unknown) => number(v) && v > 0;
  const numbers = (n: number) => (v: unknown) => Array.isArray(v) && v.length === n && v.every(number);
  for (const k of ["id", "name"]) need(k, (v) => typeof v === "string" && v.length > 0, "a text");
  for (const k of ["span", "mass", "wing_mass", "CdA", "breaks", "wing.R", "wing.spar"])
    need(k, positive, "a number above 0");
  for (const k of ["tail.S", "tail.x", "tail.a", "tail.cn", "tail.soft", "fin.S", "fin.x", "fin.a", "fin.soft"])
    need(k, positive, "a number above 0");
  for (const k of ["kv", "ohm", "jm", "ratio", "cells", "mah", "esc", "end"])
    need(`motor.${k}`, positive, "a number above 0");
  for (const k of [
    "motor.x",
    "motor.share",
    "motor.i0",
    "motor.i1",
    "tail.z",
    "tail.y",
    "tail.vee",
    "tail.side",
    "fin.z",
  ])
    need(k, number, "a number");
  for (const k of [
    "throws.middle",
    "throws.up",
    "throws.down",
    "throws.nose",
    "throws.roll",
    "servo.speed",
    "servo.gap",
    "stall.cn",
    "radio.lift",
    "radio.lost.after",
    "radio.lost.tail",
  ])
    need(k, number, "a number");
  for (const k of ["launch.speed", "launch.pitch", "launch.throttle", "launch.tail"]) need(k, number, "a number");
  need(
    "radio.throttle",
    (v) => Array.isArray(v) && v.length > 1 && v.every((x, i) => number(x) && x >= 0 && x <= 1 && (!i || x > v[i - 1])),
    "two or more rising numbers from 0 to 1",
  );
  need("stall.beat", positive, "a number above 0");
  for (const k of ["cg", "wing_cg", "wing.hinge", "hull.nose", "hull.belly", "hull.fin"])
    need(k, numbers(2), "two numbers");
  need("hull.tail", numbers(3), "three numbers");
  need("inertia", numbers(4), "four numbers: Ix, Iy, Iz, Ixz");
  need("wing.strips", (v) => Array.isArray(v) && v.length === 6, "a list of 6 strips");
  need("wing.flap", (v) => Array.isArray(v) && v.length > 1, "a list of number pairs");
  need("wing.mid", (v) => typeof v === "object" && v !== null, "an object");
  need("side", Array.isArray, "a list");
  need("cell.soc", (v) => Array.isArray(v) && v.length > 1, "a list of numbers");
  need("cell.volt", (v) => Array.isArray(v) && v.length > 1, "a list as long as cell.soc");
  need("sets", (v) => typeof v === "object" && v !== null && Object.keys(v).length > 0, "at least one set");
  if (positive(b.mass) && positive(b.wing_mass) && b.wing_mass! >= b.mass!)
    out.push(`"wing_mass" must be below "mass".`);
  return out;
}

/** The bird in a file, or an error that says what to change. */
export function readBird(data: unknown): Bird {
  const p = birdProblems(data);
  if (p.length) throw new Error(p.slice(0, 5).join(" "));
  return complete(data as Loose) as unknown as Bird;
}
