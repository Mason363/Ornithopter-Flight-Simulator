/**
 * Flies every recorded flight again with the simulator's model and lists both side by side.
 *
 *   node tools/fit/compare.ts BIRD.json RUNS_FOLDER [--all] [--markdown]
 *
 * Only flights kept back from the fit (T_...) unless --all. The model starts where the recording starts and gets the
 * same tail angles, throttle and gust, nothing else. Numbers are averages over the last second, heading and height
 * the change over the whole flight.
 */
import { readFileSync } from "node:fs";
import { readBird, type Bird } from "../../src/model/bird.ts";
import { advance, keptBack, readRuns, type Run } from "./runs.ts";

export interface Outcome {
  /** m/s, m/s, deg, deg, deg, m, W */
  speed: number;
  climb: number;
  pitch: number;
  bank: number;
  turned: number;
  height: number;
  watts: number;
  /** highest nose-up and roll rate reached, averaged over two beats, deg/s */
  pitching: number;
  rolling: number;
}
export const PARTS: [keyof Outcome, string, number][] = [
  ["speed", "speed m/s", 1],
  ["climb", "climb m/s", 1],
  ["pitch", "nose deg", 0],
  ["bank", "bank deg", 0],
  ["turned", "turned deg", 0],
  ["height", "height m", 1],
  ["watts", "power W", 0],
  ["pitching", "nose deg/s", 0],
  ["rolling", "roll deg/s", 0],
];

interface Row {
  t: number;
  v: number;
  vz: number;
  z: number;
  pitch: number;
  bank: number;
  head: number;
  W: number;
}

function sum(rows: Row[]): Outcome {
  const T = rows[rows.length - 1].t;
  const last = rows.filter((q) => q.t > T - 1);
  const mean = (f: (q: Row) => number) => last.reduce((s, q) => s + f(q), 0) / last.length;
  let turned = 0;
  for (let k = 1; k < rows.length; k++) {
    const d = rows[k].head - rows[k - 1].head;
    turned += d - 360 * Math.round(d / 360);
  }
  // steepest change of the smoothed angle
  const fastest = (f: (q: Row) => number) => {
    let most = 0;
    let a = 0;
    let b = 0;
    const smooth: [number, number][] = [];
    let s = 0;
    for (; b < rows.length; b++) {
      s += f(rows[b]);
      while (rows[b].t - rows[a].t > 0.3) s -= f(rows[a++]);
      smooth.push([rows[b].t, s / (b - a + 1)]);
    }
    for (let i = 0, j = 0; j < smooth.length; j++) {
      while (smooth[j][0] - smooth[i][0] > 0.3) i++;
      const dt = smooth[j][0] - smooth[i][0];
      if (dt < 0.25 || smooth[i][0] < 0.3) continue;
      const rate = (smooth[j][1] - smooth[i][1]) / dt;
      if (Math.abs(rate) > Math.abs(most)) most = rate;
    }
    return most;
  };
  return {
    speed: mean((q) => q.v),
    climb: mean((q) => q.vz),
    pitch: mean((q) => q.pitch),
    bank: mean((q) => q.bank),
    turned,
    height: rows[rows.length - 1].z - rows[0].z,
    watts: mean((q) => q.W),
    pitching: fastest((q) => q.pitch),
    rolling: fastest((q) => q.bank),
  };
}

export function recorded(run: Run): Outcome {
  const rows: Row[] = [];
  for (let k = 0; k < run.rows; k++) {
    const a = (c: string) => run.at(k, c);
    const v = Math.hypot(a("vx"), a("vy"));
    rows.push({ t: a("t"), v, vz: a("vz"), z: a("z"), pitch: a("pitch"), bank: a("bank"), head: a("head"), W: a("W") });
  }
  return sum(rows);
}

export function flown(run: Run, bird: Bird, stall = false): Outcome {
  const m = run.model(bird, undefined, stall);
  const wind = run.wind();
  const rows: Row[] = [];
  for (let k = 0; k < run.rows - 1; k++) {
    advance(m, run, k, wind);
    const [pitch, bank, head] = m.angles();
    const v = Math.hypot(m.v[0], m.v[1]);
    rows.push({ t: run.at(k + 1, "t"), v, vz: m.v[2], z: m.p[2], pitch, bank, head, W: m.watts });
  }
  return sum(rows);
}

if (import.meta.main) {
  const [file, folder] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!file || !folder) {
    console.error("node tools/fit/compare.ts BIRD.json RUNS_FOLDER [--all] [--markdown]");
    process.exit(1);
  }
  const all = process.argv.includes("--all");
  const markdown = process.argv.includes("--markdown");
  const bird = readBird(JSON.parse(readFileSync(file, "utf8")));
  const runs = readRuns(folder, (n) => all || keptBack(n));
  const total = PARTS.map(() => [0, 0]);
  const cell = (v: number, digits: number) => v.toFixed(digits).replace(/^-(0(\.0+)?)$/, "$1");
  if (markdown) {
    console.log("| Flight | " + PARTS.map(([, n]) => n).join(" | ") + " |");
    console.log("|---|" + PARTS.map(() => "---").join("|") + "|");
  } else console.log("slow > here".padEnd(20) + PARTS.map(([, n]) => n.padStart(13)).join(""));
  for (const run of runs) {
    const a = recorded(run);
    const b = flown(run, bird);
    const cells = PARTS.map(([k, , digits], i) => {
      total[i][0] += b[k] - a[k];
      total[i][1] += (b[k] - a[k]) ** 2;
      return `${cell(a[k], digits)} > ${cell(b[k], digits)}`;
    });
    const name = run.file.name.replace(/^T_/, "");
    console.log(
      markdown ? `| ${name} | ${cells.join(" | ")} |` : name.padEnd(20) + cells.map((c) => c.padStart(13)).join(""),
    );
  }
  const line = (name: string, f: (s: number[]) => number) =>
    markdown
      ? `| **${name}** | ${PARTS.map(([, , d], i) => f(total[i]).toFixed(d + 1)).join(" | ")} |`
      : name.padEnd(20) +
        PARTS.map(([, , d], i) =>
          f(total[i])
            .toFixed(d + 1)
            .padStart(13),
        ).join("");
  console.log(line("mean error", (s) => s[0] / runs.length));
  console.log(line("typical error", (s) => Math.sqrt(s[1] / runs.length)));
}
