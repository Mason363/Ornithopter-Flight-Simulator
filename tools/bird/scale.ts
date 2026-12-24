/**
 * Makes a smaller or larger bird that flies like the given one:
 *
 *   node tools/bird/scale.ts BIRD.json SCALE --cells 2 --id small-bird --name "Small bird" > birds/small-bird/bird.json
 *
 * Froude's law: lengths x k, speeds x sqrt k, masses x k^3, moments x k^4, power x k^3.5. The motor is wound for the
 * given number of cells.
 */
import { readFileSync } from "node:fs";
import { PLAIN_FIT, readBird, type Bird } from "../../src/model/bird.ts";

export function scaleBird(b: Bird, k: number, cells = b.motor.cells): Bird {
  const m = k ** 3;
  const v = Math.sqrt(k);
  const turning = k ** 5;
  const moment = k ** 4;
  const volts = cells / b.motor.cells;
  const amps = k ** 3.5 / volts;
  const ohm = volts / amps;
  const { wing: w, tail: t, fin: f, motor, hull } = b;
  const len = <T extends number[]>(a: T): T => a.map((x) => x * k) as T;
  const fit = { ...PLAIN_FIT, ...b.fit };
  return {
    ...b,
    span: b.span * k,
    mass: b.mass * m,
    cg: len(b.cg),
    wing_mass: b.wing_mass * m,
    wing_cg: len(b.wing_cg),
    inertia: b.inertia.map((x) => x * turning) as Bird["inertia"],
    CdA: b.CdA * k * k,
    wing: {
      ...w,
      hinge: len(w.hinge),
      n0: w.n0 * k,
      spar: w.spar * moment,
      R: w.R * k,
      strips: w.strips.map((s) => ({ r: s.r * k, dr: s.dr * k, c: s.c * k, m: s.m * m, mx: s.mx * k, mr: s.mr * k })),
      mid: { y: w.mid.y * k, dr: w.mid.dr * k, x: w.mid.x * k, c: w.mid.c * k, z: w.mid.z * k, m: w.mid.m * m },
    },
    tail: { ...t, S: t.S * k * k, x: t.x * k, y: t.y * k, z: t.z * k, soft: t.soft * v },
    fin: { ...f, S: f.S * k * k, x: f.x * k, z: f.z * k, soft: f.soft * v },
    side: b.side.map(([x, z, S]) => [x * k, z * k, S * k * k]),
    motor: {
      ...motor,
      cells,
      kv: motor.kv / v / volts,
      ohm: motor.ohm * ohm,
      x: motor.x * ohm * v,
      i0: motor.i0 * amps,
      // idle amps for each volt of back voltage
      i1: (motor.i1 * amps) / volts,
      jm: motor.jm * turning,
      mah: motor.mah * amps * v,
    },
    servo: { ...b.servo, speed: b.servo.speed / v },
    stall: { ...b.stall, beat: b.stall.beat / v },
    hull: { nose: len(hull.nose), belly: len(hull.belly), tail: len(hull.tail), fin: len(hull.fin) },
    launch: { ...b.launch, speed: b.launch.speed * v },
    breaks: b.breaks * v,
    sets: Object.fromEntries(
      Object.entries(b.sets).map(([name, c]) => [
        name,
        { ...c, CdA: c.CdA * k * k, rint: c.rint * ohm, x: c.x * ohm * v },
      ]),
    ),
    fit: {
      ...fit,
      twistSoft: fit.twistSoft * moment,
      twistStop: fit.twistStop * moment,
      twistDamping: fit.twistDamping * moment * v,
      belly: fit.belly / k,
      bellyLag: fit.bellyLag * v,
      sparDamping: fit.sparDamping * v,
    },
  };
}

const short = (x: unknown): unknown =>
  typeof x === "number"
    ? Number(x.toPrecision(5))
    : Array.isArray(x)
      ? x.map(short)
      : typeof x === "object" && x !== null
        ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, short(v)]))
        : x;

if (import.meta.main) {
  const args = process.argv.slice(2);
  const option = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const [cells, id, name] = ["cells", "id", "name"].map(option);
  const [file, scale] = args;
  if (!file || !(Number(scale) > 0)) {
    console.error('node tools/bird/scale.ts BIRD.json SCALE [--cells 2] [--id small-bird] [--name "Small bird"]');
    process.exit(1);
  }
  const b = readBird(JSON.parse(readFileSync(file, "utf8")));
  const out = scaleBird(b, Number(scale), cells ? Number(cells) : undefined);
  delete out.shape;
  delete out.motor.name;
  out.id = id ?? `${b.id}-x${scale}`;
  out.name = name ?? `${b.name} x ${scale}`;
  out.about = `Scaled by ${scale} from ${b.name}. Not a real bird.`;
  console.log(JSON.stringify(short(out), null, 2));
}
