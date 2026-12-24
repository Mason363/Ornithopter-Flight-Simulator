/** Recorded flights of the slow solver (docs/run-format.md), and flying the simulator's model along them. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Bird, WingFit } from "../../src/model/bird.ts";
import { Flight, STEP, type Recorded, type Vec, type Wind } from "../../src/model/flight.ts";

export interface RunFile {
  format: "ornithopter-run";
  version: number;
  name: string;
  bird: string;
  set?: string;
  columns: string[];
  rows: number;
  data: string;
  setup: {
    load: number;
    mass: number;
    CdA: number;
    cg: [number, number];
    gears: number;
    ohm: number;
    x: number;
    rint: number;
    stiff: number;
    duty_scale: number;
    soc: number;
    uneven?: number;
  };
  start: {
    speed: number;
    pitch: number;
    bank: number;
    climb: number;
    height: number;
    rate: number;
    tail: [number, number];
  };
  gust: { speed: Vec; from: number; length: number } | null;
  controls: { kind: string; steps?: [number, number, number, number][] } & Record<string, unknown>;
  end?: string;
}

/** Columns the model cannot do without. */
export const NEEDED = "t x y z vx vy vz pitch bank head wx wy wz ps om Q I Vb soc dR dL duty W".split(" ");

export class Run {
  readonly file: RunFile;
  readonly data: Float32Array;
  private readonly column = new Map<string, number>();
  private readonly width: number;

  constructor(path: string) {
    this.file = JSON.parse(readFileSync(path, "utf8")) as RunFile;
    if (this.file.format !== "ornithopter-run") throw new Error(`${path}: "format" is not "ornithopter-run".`);
    if (this.file.version !== 1) throw new Error(`${path}: version ${this.file.version} is not known here.`);
    this.file.columns.forEach((c, i) => this.column.set(c, i));
    const missing = NEEDED.filter((c) => !this.column.has(c));
    if (missing.length) throw new Error(`${path}: these columns are missing: ${missing.join(", ")}.`);
    const raw = readFileSync(join(path, "..", this.file.data));
    this.width = this.file.columns.length;
    if (raw.byteLength !== 4 * this.width * this.file.rows)
      throw new Error(`${this.file.data}: ${raw.byteLength} bytes, ${4 * this.width * this.file.rows} expected.`);
    this.data = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  }
  get rows(): number {
    return this.file.rows;
  }
  has(column: string): boolean {
    return this.column.has(column);
  }
  at(row: number, column: string): number {
    return this.data[row * this.width + this.column.get(column)!];
  }
  /** First row at or after a time. */
  row(t: number): number {
    let k = 0;
    while (k < this.rows - 1 && this.at(k, "t") < t) k++;
    return k;
  }
  state(k: number): Recorded {
    const a = (c: string) => this.at(k, c);
    return {
      t: a("t"),
      p: [a("x"), a("y"), a("z")],
      v: [a("vx"), a("vy"), a("vz")],
      angles: [a("pitch"), a("bank"), a("head")],
      rates: [a("wx"), a("wy"), a("wz")],
      crank: a("ps"),
      crankSpeed: a("om"),
      amps: a("I"),
      soc: a("soc"),
    };
  }
  /** The simulator's model set up as this flight was. The solver knows no stall, so neither does the model here. */
  model(bird: Bird, fit?: Partial<WingFit>, stall = false): Flight {
    const s = this.file.setup;
    const { load, CdA, gears, x, rint, stiff } = s;
    const flight = new Flight(bird, {
      case: { load, CdA, gears, x, rint, stiff, mass: 1, ohm: 1, usable: 1 },
      mass: s.mass,
      ohm: s.ohm,
      cg: s.cg,
      uneven: s.uneven ?? 0,
      dutyScale: s.duty_scale,
      soc: s.soc,
      stall,
      ground: false,
      fit,
    });
    return flight.start({ ...this.file.start, tail: this.file.start.tail });
  }
  /** The gust as wind over time, or nothing. */
  wind(): { at(t: number): Wind } | null {
    const g = this.file.gust;
    if (!g) return null;
    return {
      at: (t) => {
        const a = 0.5 - 0.5 * Math.cos(2 * Math.PI * Math.min(1, Math.max(0, (t - g.from) / g.length)));
        const now = g.speed.map((v) => v * a);
        return () => now;
      },
    };
  }
}

export function readRuns(folder: string, which: (name: string) => boolean = () => true): Run[] {
  const names = readdirSync(folder)
    .filter((f) => f.endsWith(".json") && which(f))
    .sort();
  if (!names.length) throw new Error(`No runs in ${folder}. A run is NAME.json with NAME.f32, see docs/run-format.md.`);
  return names.map((f) => new Run(join(folder, f)));
}

const RAD = Math.PI / 180;
/** What the bird speeds up by between two rows: three ways, three turns (body axes), crank. */
export function speedUp(run: Run, k: number, R: ArrayLike<number>): number[] {
  const j = Math.min(k + 1, run.rows - 1);
  const i = Math.max(0, j - 2);
  const dt = run.at(j, "t") - run.at(i, "t");
  const d = (c: string) => (run.at(j, c) - run.at(i, c)) / dt;
  const [x, y, z] = [d("vx"), d("vy"), d("vz")];
  const turn = [R[0] * x + R[3] * y + R[6] * z, R[1] * x + R[4] * y + R[7] * z, R[2] * x + R[5] * y + R[8] * z];
  return [...turn, -d("wx") * RAD, d("wy") * RAD, -d("wz") * RAD, d("om")];
}

/** Runs kept back for the test start with T_; nothing is ever fitted to them. */
export const keptBack = (name: string): boolean => name.startsWith("T_");

/** Flies from one row to the next with the recorded controls. */
export function advance(m: Flight, run: Run, k: number, wind: { at(t: number): Wind } | null): void {
  const t = run.at(k, "t");
  const gap = run.at(k + 1, "t") - t;
  const parts = Math.max(2, Math.ceil(gap / STEP - 1e-6));
  const dt = gap / parts;
  const between = (c: string, f: number) => run.at(k, c) + (run.at(k + 1, c) - run.at(k, c)) * f;
  for (let i = 0; i < parts; i++) {
    const f = (i + 0.5) / parts;
    m.step(dt, between("dR", f), between("dL", f), run.at(k, "duty"), wind?.at(t + i * dt));
  }
}
