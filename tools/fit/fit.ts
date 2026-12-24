/**
 * Fits a bird's wing strips to recorded flights of the slow solver.
 *
 *   node tools/fit/fit.ts BIRD.json RUNS_FOLDER [--fresh] [--workers 4] [--quick]
 *
 * Every flight is cut into short stretches. The model is held on the recorded path for .25 s so that its air
 * settles, let go, and compared with the recording while it flies on by itself: .12 s long at first, then .35 s,
 * and at the end 1.8 s with averages over about two beats, which is what a pilot sees. The result goes into "fit"
 * of the bird file.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { PLAIN_FIT, readBird, type Bird, type WingFit } from "../../src/model/bird.ts";
import { N, type Flight } from "../../src/model/flight.ts";
import { advance, keptBack, readRuns, speedUp, type Run } from "./runs.ts";

/** How far off each may be: m/s, degrees, degrees a second, rad/s, rad. */
const STATE: [string, number][] = [
  ["vx", 0.2],
  ["vy", 0.15],
  ["vz", 0.2],
  ["pitch", 2],
  ["bank", 2],
  ["head", 2],
  ["wx", 25],
  ["wy", 25],
  ["wz", 25],
  ["om", 1.5],
  ["ps", 0.25],
];
/** The same for averages over WINDOW seconds, and the watts. */
const WINDOW = 0.3;
const MEAN: [string, number][] = [
  ["vx", 0.15],
  ["vy", 0.15],
  ["vz", 0.15],
  ["pitch", 1.5],
  ["bank", 2],
  ["head", 3],
  ["wx", 8],
  ["wy", 6],
  ["wz", 8],
  ["om", 1],
  ["W", 8],
];
const state = (m: Flight): number[] => [...m.v, ...m.angles(), ...m.rates, m.crankSpeed, m.crank];

/** What is fitted, and how far it may wander from thin-wing theory. log: stays above 0. */
const FREE: Partial<Record<keyof WingFit, ["log" | "any", number]>> = {
  liftSlope: ["log", 0.25],
  induced: ["log", 0.4],
  quick: ["log", 0.4],
  lag: ["log", 0.7],
  carried: ["log", 0.4],
  suction: ["any", 0.1],
  pushPoint: ["log", 0.25],
  middle: ["log", 0.4],
  tip: ["log", 0.4],
  twistSoft: ["log", 1.5],
  twistStop: ["log", 1.5],
  twistDamping: ["log", 1.5],
  twistRest: ["any", 0.15],
  twistShape: ["log", 0.3],
  belly: ["log", 1],
  bellyMost: ["log", 0.5],
  bellyLag: ["log", 1],
  sailPower: ["any", 0.5],
  spar: ["log", 0.4],
  sparDamping: ["log", 1],
  washInner: ["any", 1],
  washOuter: ["any", 1],
  crossInner: ["any", 0.7],
  crossOuter: ["any", 0.7],
  washAlong: ["any", 0.7],
  washDelay: ["log", 0.4],
  washSide: ["any", 1],
  washFlap: ["any", 1],
  turnRate: ["any", 0.3],
};
const NAMES = Object.keys(FREE) as (keyof WingFit)[];
const isLog = NAMES.map((n) => FREE[n]![0] === "log");
const spread = NAMES.map((n) => FREE[n]![1]);
const pack = (f: WingFit) => NAMES.map((n, i) => (isLog[i] ? Math.log(f[n]) : f[n]));
const unpack = (x: number[]) =>
  Object.fromEntries(NAMES.map((n, i) => [n, isLog[i] ? Math.exp(x[i]) : x[i]])) as unknown as WingFit;

interface Stretch {
  run: Run;
  hold: number;
  free: number;
  end: number;
}
function stretches(runs: Run[], length: number, every: number): Stretch[] {
  const out: Stretch[] = [];
  for (const run of runs) {
    const T = run.at(run.rows - 1, "t");
    for (let t = 0.45; t + length < T - 0.02; t += every)
      out.push({ run, hold: run.row(t - 0.25), free: run.row(t), end: run.row(t + length) });
  }
  return out;
}

/** What the wings do to the body and the crank, and their wash at the tail: how far off over a beat, and at once. */
const LOADS: [string, number, number][] = [
  ["Fx", 0.4, 6],
  ["Fy", 0.4, 6],
  ["Fz", 0.7, 10],
  ["Mx", 0.05, 0.8],
  ["My", 0.08, 1.5],
  ["Mz", 0.05, 0.8],
  ["Q", 0.08, 1.2],
];
const WASH = 0.35;
/** push on a strip, N/m, and its twist, degrees, over a tenth of a beat */
const PRESS = 5;
const TWIST = 6;

/** Loads along the recorded path: nothing runs away here, so this comes first. */
function loadMisses(bird: Bird, fit: WingFit, runs: Run[]): Float64Array {
  const out: number[] = [];
  for (const run of runs) {
    const m = run.model(bird, fit);
    const wind = run.wind();
    const seen = new Float64Array(7);
    m.probe = (M, b, last) => {
      for (let r = 0; r < 7; r++) {
        let s = b[r];
        for (let j = 0; j < 7; j++) s -= (r >= j ? M[r * N + j] : M[j * N + r]) * m.imposed![j];
        for (let j = 7; j < N; j++) s -= M[j * N + r] * last[j];
        seen[r] = s;
      }
      seen[6] = -seen[6];
    };
    const sum = new Array<number>(13).fill(0);
    const press = new Array<number>(7).fill(0);
    const twist = new Array<number>(7).fill(0);
    let n = 0;
    let from = 0.3;
    const T = run.at(run.rows - 1, "t");
    // a glide teaches as much as a beat and is easily outvoted: motor off counts double
    const off = run.at(run.rows - 1, "duty") < 0.02 ? Math.SQRT2 : 1;
    const scale = off / Math.sqrt((T / 0.16) * runs.length);
    // averages decide where the bird goes; what happens within a beat only has to be about right
    const small = scale / 14;
    const F = ["Fx", "Fy", "Fz", "Mx", "My", "Mz"].map((c) => [`${c[0]}R${c[1]}`, `${c[0]}L${c[1]}`]);
    for (let k = 0; k < run.rows - 2; k++) {
      m.place(run.state(k));
      m.imposed = speedUp(run, k, m.R);
      const t = run.at(k, "t");
      advance(m, run, k, wind);
      if (t < 0.3) continue;
      for (let i = 0; i < 7; i++) {
        const d = seen[i] - (i < 6 ? run.at(k, F[i][0]) + run.at(k, F[i][1]) : run.at(k, "Q"));
        sum[i] += d;
        if (k % 7 === 0) out.push(small * soften(d / LOADS[i][2]));
      }
      if (run.has("P0"))
        for (let i = 0; i < 7; i++) {
          const d = m.press[i] - run.at(k, `P${i}`);
          press[i] += d;
          if (k % 7 === 0) out.push(small * 0.7 * soften(d / PRESS / 2));
          if (k % 7 === 0 && i > 0) out.push(small * 0.7 * soften((m.twistAt(i) - run.at(k, `T${i}`)) / TWIST));
          if (i > 0) twist[i] += m.twistAt(i) - run.at(k, `T${i}`);
        }
      ["DRx", "DRy", "DRz", "DLx", "DLy", "DLz"].forEach(
        (c, i) => (sum[7 + i] += m.wash[i < 3 ? 0 : 1][i % 3] - run.at(k, c)),
      );
      n++;
      if (t >= from + 0.16) {
        for (let i = 0; i < 13; i++) {
          out.push(scale * soften(sum[i] / n / (i < 7 ? LOADS[i][1] : WASH)));
          sum[i] = 0;
        }
        if (run.has("P0"))
          for (let i = 0; i < 7; i++) {
            out.push(scale * 0.5 * soften(press[i] / n / (PRESS / 5)));
            if (i > 0) out.push(scale * 0.5 * soften(twist[i] / n / (TWIST / 4)));
            press[i] = twist[i] = 0;
          }
        n = 0;
        from = t;
      }
    }
  }
  for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) out[i] = 1;
  return Float64Array.from(out);
}

/** Square root of a softened square: a stretch that goes wild does not rule the others. */
const soften = (d: number) => Math.sign(d) * Math.sqrt(2 * (Math.sqrt(1 + d * d) - 1));

function misses(bird: Bird, fit: WingFit, list: Stretch[], mean: boolean): Float64Array {
  const out: number[] = [];
  const names = mean ? MEAN : STATE;
  for (const s of list) {
    const m = s.run.model(bird, fit);
    const wind = s.run.wind();
    for (let k = s.hold; k < s.free; k++) {
      m.place(s.run.state(k));
      m.imposed = speedUp(s.run, k, m.R);
      advance(m, s.run, k, wind);
    }
    m.imposed = null;
    m.place(s.run.state(s.free));
    const parts = mean ? Math.round((s.run.at(s.end, "t") - s.run.at(s.free, "t")) / WINDOW) : (s.end - s.free) / 4;
    const scale = 1 / Math.sqrt(parts * list.length);
    const sum = new Array<number>(names.length).fill(0);
    let n = 0;
    let part = 1;
    const add = () => {
      sum.forEach((v, i) => {
        const d = v / n / names[i][1];
        out.push(scale * soften(Number.isFinite(d) ? Math.max(-50, Math.min(50, d)) : 50));
        sum[i] = 0;
      });
      n = 0;
    };
    for (let k = s.free; k < s.end; k++) {
      advance(m, s.run, k, wind);
      if (!mean && (k - s.free) % 4 !== 3) continue;
      const now = state(m);
      if (mean) now[10] = m.watts;
      now.forEach((v, i) => {
        let d = v - s.run.at(k + 1, names[i][0]);
        if (names[i][0] === "head") d -= 360 * Math.round(d / 360);
        sum[i] += d;
      });
      n++;
      if (!mean) add();
      else if (k === s.end - 1 || (part < parts && s.run.at(k + 1, "t") >= s.run.at(s.free, "t") + part * WINDOW)) {
        add();
        part++;
      }
    }
  }
  return Float64Array.from(out);
}

type Job = { id: number; x: number[] } | { length: number; every: number; mean: boolean };

if (!isMainThread) {
  const { bird, folder } = workerData as { bird: Bird; folder: string };
  const runs = readRuns(folder, (n) => !keptBack(n));
  let list: Stretch[] = [];
  let mean = false;
  let loads = false;
  parentPort!.on("message", (job: Job) => {
    if ("length" in job) {
      loads = job.length === 0;
      list = loads ? [] : stretches(runs, job.length, job.every);
      mean = job.mean;
    } else
      parentPort!.postMessage({
        id: job.id,
        r: loads ? loadMisses(bird, unpack(job.x), runs) : misses(bird, unpack(job.x), list, mean),
      });
  });
} else {
  await main();
}

/** Gauss elimination with row exchange. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((q, i) => [...q, b[i]]);
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[m][i])) m = j;
    [M[i], M[m]] = [M[m], M[i]];
    for (let j = i + 1; j < n; j++) {
      const f = M[j][i] / M[i][i];
      for (let q = i; q <= n; q++) M[j][q] -= f * M[i][q];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const [file, folder] = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--workers");
  if (!file || !folder) {
    console.error("node tools/fit/fit.ts BIRD.json RUNS_FOLDER [--fresh] [--quick] [--workers 4]");
    process.exit(1);
  }
  const bird = readBird(JSON.parse(readFileSync(file, "utf8")));
  const count = Number(args[args.indexOf("--workers") + 1]) || 4;
  const waiting = new Map<number, (r: Float64Array) => void>();
  const queue: Job[] = [];
  const pool = Array.from({ length: count }, () => ({
    worker: new Worker(new URL(import.meta.url), { workerData: { bird, folder } }),
    free: true,
  }));
  const pump = () => {
    for (const w of pool)
      if (w.free && queue.length) {
        w.free = false;
        w.worker.postMessage(queue.shift());
      }
  };
  for (const w of pool) {
    w.worker.on("message", (m: { id: number; r: Float64Array }) => {
      waiting.get(m.id)!(m.r);
      waiting.delete(m.id);
      w.free = true;
      pump();
    });
    w.worker.on("error", (e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
  }
  let id = 0;
  const evaluate = (x: number[]) =>
    new Promise<Float64Array>((done) => {
      waiting.set(id, done);
      queue.push({ id: id++, x });
      pump();
    });

  const x0 = pack(PLAIN_FIT);
  let x = args.includes("--fresh") ? [...x0] : pack({ ...PLAIN_FIT, ...bird.fit });
  const n = x.length;
  const pull = 0.03;
  const prior = (x: number[]) => x.map((v, i) => (pull * (v - x0[i])) / spread[i]);
  const sum = (r: ArrayLike<number>) => {
    let s = 0;
    for (let i = 0; i < r.length; i++) s += r[i] * r[i];
    return s;
  };
  const cost = (r: Float64Array, x: number[]) => sum(r) + sum(prior(x));
  const begun = Date.now();
  const stages = args.includes("--loads")
    ? [[0, 0, 30]]
    : args.includes("--quick")
      ? [[1.8, 0.5, 8]]
      : [
          [0, 0, 30],
          [0.35, 0.37, 8],
          [1.8, 0.5, 14],
        ];
  for (const [length, every, rounds] of stages) {
    const mean = length > 1;
    const names = mean ? MEAN : STATE;
    for (const w of pool) w.worker.postMessage({ length, every, mean });
    let r = await evaluate(x);
    let c = cost(r, x);
    let damp = 1e-2;
    console.log(
      `${length ? `${length} s on its own` : "loads"}: ${r.length} comparisons, off by ${Math.sqrt(c).toFixed(3)}`,
    );
    for (let round = 1; round <= rounds; round++) {
      const J = await Promise.all(
        x.map(async (_, i) => {
          const h = 1e-3 * (isLog[i] ? 1 : Math.max(0.05, spread[i]));
          const y = [...x];
          y[i] += h;
          const q = await evaluate(y);
          return q.map((v, k) => (v - r[k]) / h);
        }),
      );
      const p = prior(x);
      const A = x.map(() => new Array<number>(n).fill(0));
      const g = new Array<number>(n).fill(0);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j <= i; j++) {
          let s = 0;
          for (let k = 0; k < r.length; k++) s += J[i][k] * J[j][k];
          A[i][j] = A[j][i] = s;
        }
        A[i][i] += (pull / spread[i]) ** 2;
        let s = 0;
        for (let k = 0; k < r.length; k++) s += J[i][k] * r[k];
        g[i] = s + (pull / spread[i]) * p[i];
      }
      let gain = 0;
      for (let tries = 0; tries < 5 && !gain; tries++) {
        const damps = [damp, damp * 8, damp / 6, damp * 60];
        const ys = damps.map((l) => {
          const d = solve(
            A.map((q, i) => q.map((v, j) => (i === j ? v * (1 + l) + 1e-12 : v))),
            g.map((v) => -v),
          );
          return x.map((v, i) => v + Math.max(-0.5, Math.min(0.5, d[i])));
        });
        const rs = await Promise.all(ys.map(evaluate));
        const cs = rs.map((q, i) => cost(q, ys[i]));
        const best = cs.indexOf(Math.min(...cs));
        if (cs[best] < c) {
          gain = 1 - cs[best] / c;
          [x, r, c, damp] = [ys[best], rs[best], cs[best], Math.max(1e-6, damps[best])];
        } else damp *= 300;
      }
      console.log(`  ${round}: ${Math.sqrt(c).toFixed(4)}, ${((Date.now() - begun) / 1000).toFixed(0)} s`);
      if (gain < 1e-3) break;
    }
    if (length) report(r, c, names);
    const fit = unpack(x);
    for (const k of NAMES) fit[k] = Number(fit[k].toPrecision(4));
    const now = JSON.parse(readFileSync(file, "utf8")) as Bird;
    writeFileSync(file, JSON.stringify({ ...now, fit }, null, 2) + "\n");
    console.log("  " + NAMES.map((k) => `${k} ${fit[k]}`).join(", "));
  }
  process.exit(0);
}

function report(r: Float64Array, c: number, names: [string, number][]): void {
  const share = new Array<number>(names.length).fill(0);
  for (let k = 0; k < r.length; k++) share[k % names.length] += (100 * r[k] * r[k]) / c;
  console.log("  where: " + names.map(([s], i) => `${s} ${share[i].toFixed(0)}%`).join(", "));
}
