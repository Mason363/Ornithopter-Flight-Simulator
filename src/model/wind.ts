/** Wind over a field: slower near the ground, with gusts that travel along with it. Repeatable for a seed. */
import { random } from "./math.ts";
import type { Vec, Wind } from "./flight.ts";

export interface WindSetup {
  /** mean speed at 10 m, m/s, and where it comes from: degrees to the right of the way the pilot looks */
  speed: number;
  from: number;
  /** strength of the gusts as a share of the mean speed */
  gusts: number;
  seed: number;
}

interface Wave {
  k: Vec;
  size: Vec;
  phase: number;
}

/** Grass a hand high. */
const ROUGH = 0.03;

export class Weather {
  readonly mean: [number, number];
  private readonly waves: Wave[] = [];
  private readonly rough: number;

  /** World axes: x to the rear of a bird flying straight away from the pilot, y to the pilot's right, z up. */
  constructor(setup: WindSetup) {
    const a = (setup.from * Math.PI) / 180;
    // from straight ahead (0) it blows to the rear, +x
    this.mean = [setup.speed * Math.cos(a), -setup.speed * Math.sin(a)];
    this.rough = setup.speed * setup.gusts;
    const next = random(setup.seed);
    const n = 24;
    for (let i = 0; i < n; i++) {
      // lengths from 4 to 90 m, the long ones stronger, as in Kolmogorov's -5/3 law
      const length = 4 * Math.pow(90 / 4, i / (n - 1));
      const heading = 2 * Math.PI * next();
      const climb = (next() - 0.5) * 1.2;
      const k = (2 * Math.PI) / length;
      const way: Vec = [Math.cos(heading) * Math.cos(climb), Math.sin(heading) * Math.cos(climb), Math.sin(climb)];
      // moves the air square to the wave, so that it neither piles up nor thins out
      const r: Vec = [next() - 0.5, next() - 0.5, (next() - 0.5) * 0.8];
      const along = r[0] * way[0] + r[1] * way[1] + r[2] * way[2];
      const size = r.map((v, j) => v - along * way[j]) as Vec;
      const norm = Math.hypot(...size) || 1;
      const strength = Math.pow(length / 90, 1 / 3);
      this.waves.push({
        k: way.map((v) => v * k) as Vec,
        size: size.map((v) => (v / norm) * strength) as Vec,
        phase: 2 * Math.PI * next(),
      });
    }
    const total = Math.sqrt(
      this.waves.reduce((s, w) => s + (w.size[0] ** 2 + w.size[1] ** 2 + w.size[2] ** 2) / 2, 0) / 3,
    );
    for (const w of this.waves) for (const j of [0, 1, 2] as const) w.size[j] /= total;
  }

  at(x: number, y: number, z: number, t: number, out: Vec = [0, 0, 0]): Vec {
    const h = Math.max(z, 0.05);
    const near = Math.max(0, Math.log(h / ROUGH + 1) / Math.log(10 / ROUGH + 1));
    out[0] = this.mean[0] * near;
    out[1] = this.mean[1] * near;
    out[2] = 0;
    if (!this.rough) return out;
    // the pattern drifts with the wind; up and down gusts die out at the ground
    const px = x - this.mean[0] * t;
    const py = y - this.mean[1] * t;
    const up = Math.min(1, h / 6);
    for (const w of this.waves) {
      const a = this.rough * Math.sin(w.k[0] * px + w.k[1] * py + w.k[2] * z + w.phase + 0.15 * t);
      out[0] += a * w.size[0];
      out[1] += a * w.size[1];
      out[2] += a * w.size[2] * up;
    }
    return out;
  }

  /** Wind at the bird's body, wings and tail, for Flight.step. */
  around(p: ArrayLike<number>, R: ArrayLike<number>, reach: number, back: number, t: number): Wind {
    const spots: Vec[] = [
      [0, 0, 0],
      [0, reach, 0],
      [0, -reach, 0],
      [back, 0, 0],
    ];
    const seen = spots.map(([x, y]) =>
      this.at(p[0] + R[0] * x + R[1] * y, p[1] + R[3] * x + R[4] * y, p[2] + R[6] * x + R[7] * y, t),
    );
    return (k) => seen[k];
  }
}
