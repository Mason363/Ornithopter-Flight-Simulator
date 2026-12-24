/** The bird in three.js: rigid parts out of the shape file, sails that beat, twist and belly as in the model. */
import * as THREE from "three";
import type { Bird } from "../model/bird.ts";
import type { Flight } from "../model/flight.ts";
import { clamp, RAD } from "../model/math.ts";
import type { Joint, Shape } from "./shape.ts";

const ACROSS = 7;
const MM = 0.001;
const X = new THREE.Vector3(1, 0, 0);

function bytes(text: string): ArrayBuffer {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

function rigid(g: { v: string; f: string; c: string }, pal: string[]): THREE.BufferGeometry {
  const v = new Int16Array(bytes(g.v));
  const f = new Uint16Array(bytes(g.f));
  const c = new Uint8Array(bytes(g.c));
  const colours = pal.map((p) => new THREE.Color(p));
  const at = new Float32Array(f.length * 3);
  const col = new Float32Array(f.length * 3);
  f.forEach((q, i) => {
    for (let k = 0; k < 3; k++) at[3 * i + k] = (v[3 * q + k] / 20) * MM;
    colours[c[Math.floor(i / 3)]].toArray(col, 3 * i);
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(at, 3));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  return out;
}

/** Chord along the spar, straight through the strips. */
function chordAt(bird: Bird, r: number): number {
  const s = bird.wing.strips;
  let i = 0;
  while (i < s.length - 2 && r > s[i + 1].r) i++;
  return s[i].c + ((s[i + 1].c - s[i].c) * (r - s[i].r)) / (s[i + 1].r - s[i].r);
}

export class BirdMesh {
  readonly root = new THREE.Group();
  private readonly bird: Bird;
  private readonly inner = new THREE.Group();
  private readonly parts = new Map<string, THREE.Group>();
  private readonly shape: Shape | null;
  private readonly sail: THREE.BufferGeometry;
  private readonly rods: THREE.BufferGeometry;
  private readonly stations: { r: number; still: boolean; y: number }[] = [];
  private readonly spars: THREE.Mesh[] = [];
  private readonly throwaway: { dispose(): void }[] = [];

  constructor(bird: Bird, shape: Shape | null) {
    this.bird = bird;
    this.shape = shape;
    this.root.add(this.inner);
    this.root.matrixAutoUpdate = false;
    const cloth = this.keep(
      new THREE.MeshLambertMaterial({
        color: shape?.skin ?? "#d9dde2",
        side: THREE.DoubleSide,
        emissive: shape?.skin ?? "#d9dde2",
        emissiveIntensity: 0.18,
      }),
    );
    const solid = this.keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
    if (shape) {
      for (const [name, g] of Object.entries(shape.groups))
        this.part(name).add(new THREE.Mesh(this.keep(rigid(g, shape.pal)), solid));
      for (const p of shape.plates ?? []) this.part(p.group).add(new THREE.Mesh(this.keep(plate(p.points)), cloth));
    } else this.plain(cloth);

    // sails: centre line, edge of the still middle, then along the spar
    const w = bird.wing;
    this.stations.push({ r: 0, still: true, y: 0 }, { r: 0, still: true, y: w.hinge[0] * 0.98 });
    for (let i = 0; i <= 10; i++) this.stations.push({ r: (w.R * i) / 10, still: false, y: 0 });
    const n = this.stations.length;
    this.sail = this.keep(new THREE.BufferGeometry());
    this.sail.setAttribute("position", new THREE.BufferAttribute(new Float32Array(2 * n * ACROSS * 3), 3));
    const index: number[] = [];
    for (let h = 0; h < 2; h++)
      for (let i = 0; i < n - 1; i++)
        for (let j = 0; j < ACROSS - 1; j++) {
          const a = (h * n + i) * ACROSS + j;
          index.push(a, a + 1, a + ACROSS, a + 1, a + ACROSS + 1, a + ACROSS);
        }
    this.sail.setIndex(index);
    const sail = new THREE.Mesh(this.sail, cloth);
    sail.frustumCulled = false;
    this.inner.add(sail);
    const lines = shape?.battens ?? [];
    this.rods = this.keep(new THREE.BufferGeometry());
    this.rods.setAttribute("position", new THREE.BufferAttribute(new Float32Array(lines.length * 2 * 8 * 2 * 3), 3));
    const rods = new THREE.LineSegments(this.rods, this.keep(new THREE.LineBasicMaterial({ color: "#26282b" })));
    rods.frustumCulled = false;
    this.inner.add(rods);
  }

  private keep<T extends { dispose(): void }>(x: T): T {
    this.throwaway.push(x);
    return x;
  }
  dispose(): void {
    this.throwaway.forEach((x) => x.dispose());
  }

  private part(name: string): THREE.Group {
    let g = this.parts.get(name);
    if (!g) {
      g = new THREE.Group();
      g.matrixAutoUpdate = false;
      this.parts.set(name, g);
      this.inner.add(g);
    }
    return g;
  }

  /** Body, spars, tail and fin from the numbers alone. */
  private plain(cloth: THREE.Material): void {
    const b = this.bird;
    const dark = this.keep(new THREE.MeshLambertMaterial({ color: "#3a3d42" }));
    const long = b.tail.x - b.hull.nose[0];
    const body = this.keep(new THREE.SphereGeometry(1, 20, 12));
    const m = new THREE.Mesh(body, dark);
    m.scale.set(long * 0.32, b.span * 0.035, b.span * 0.035);
    m.position.set(b.hull.nose[0] + long * 0.32, 0, b.hull.nose[1]);
    const boom = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(0.004, 0.006, long, 8)), dark);
    boom.rotation.z = Math.PI / 2;
    boom.position.set(b.hull.nose[0] + long / 2, 0, (b.hull.nose[1] + b.tail.z) / 2);
    this.part("body").add(m, boom);
    for (const s of [1, -1]) {
      const spar = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(0.002, 0.004, b.wing.R, 8)), dark);
      spar.matrixAutoUpdate = false;
      spar.userData.side = s;
      this.spars.push(spar);
      this.inner.add(spar);
      const chord = Math.sqrt(b.tail.S);
      const half = b.tail.S / chord / 2;
      const v = b.tail.vee * RAD;
      const at = (x: number, y: number): [number, number, number] => [
        (b.tail.x + x) / MM,
        (s * y * Math.cos(v)) / MM,
        (b.tail.z + (y - b.tail.y) * Math.sin(v)) / MM,
      ];
      const [y0, y1] = [Math.max(0.01, b.tail.y - half), b.tail.y + half];
      const corners = [at(-chord / 3, y0), at(-chord / 4, y1), at(chord / 2, y1), at((2 * chord) / 3, y0)];
      this.part(s > 0 ? "tail right" : "tail left").add(new THREE.Mesh(this.keep(plate(corners)), cloth));
    }
    const f = Math.sqrt(b.fin.S) / 2 / MM;
    const [x, z] = [b.fin.x / MM, b.fin.z / MM];
    const fin: [number, number, number][] = [
      [x - 1.2 * f, 0, z - f],
      [x + f, 0, z - f],
      [x + f, 0, z + f],
      [x - 0.6 * f, 0, z + f],
    ];
    this.part("body").add(new THREE.Mesh(this.keep(plate(fin)), cloth));
  }

  private joint(name: string): Joint | undefined {
    if (this.shape) return this.shape.joints[name];
    if (!name.startsWith("tail")) return undefined;
    const t = this.bird.tail;
    const s = name.endsWith("right") ? 1 : -1;
    const v = t.vee * RAD;
    return {
      turns: "tail",
      at: [t.x / MM, 0, (t.z - t.y * Math.sin(v)) / MM],
      axis: [0, s * Math.cos(v), Math.sin(v)],
    };
  }

  /** Puts everything where the flight says. */
  update(f: Flight): void {
    const [bx, bz] = f.middle;
    this.inner.position.set(-bx, 0, -bz);
    const R = f.R;
    this.root.matrix.set(R[0], R[1], R[2], f.p[0], R[3], R[4], R[5], f.p[1], R[6], R[7], R[8], f.p[2], 0, 0, 0, 1);
    const angle = f.wingAngle(f.crank)[0];
    const pose = this.shape?.pose ?? { crank: 0, flap: 0, tail: 0 };
    for (const [name, g] of this.parts) {
      const j = this.joint(name);
      if (!j) continue;
      if (j.turns === "tail") {
        const k = name.endsWith("left") ? 1 : 0;
        // rear edge up; the right half turns the other way about an axis that points outward
        const s = Math.sign(j.axis[1]);
        const turn = -s * (f.tail[k] - pose.tail) * RAD;
        about(g.matrix, new THREE.Vector3(...j.at).multiplyScalar(MM), new THREE.Vector3(...j.axis).normalize(), turn);
      } else if (j.turns === "rod") {
        const [a0, a1] = [pose.flap, angle];
        const pin = spin(j.at, j.crank, j.by * (f.crank - pose.crank));
        const end = spin(j.to, j.hinge, j.by * (a1 - a0));
        const was = Math.atan2(j.to[1] - j.at[1], j.to[0] - j.at[0]);
        const now = Math.atan2(end[1] - pin[1], end[0] - pin[0]);
        const away = new THREE.Matrix4().makeTranslation(0, -j.at[0] * MM, -j.at[1] * MM);
        g.matrix
          .makeRotationX(now - was)
          .multiply(away)
          .premultiply(new THREE.Matrix4().makeTranslation(0, pin[0] * MM, pin[1] * MM));
      } else {
        const turn = j.by * (j.turns === "crank" ? f.crank - pose.crank : angle - pose.flap);
        about(g.matrix, new THREE.Vector3(0, j.at[0] * MM, j.at[1] * MM), X, turn);
      }
      g.matrixWorldNeedsUpdate = true;
    }
    this.sails(f, angle);
  }

  /** A point of the cloth: side, out along the spar, back as a share of the chord. */
  private cloth(f: Flight, angle: number, side: number, r: number, q: number, out: THREE.Vector3): void {
    const w = this.bird.wing;
    const h = side > 0 ? 0 : 1;
    const share = clamp(r / w.R, 0, 1);
    const twist = f.twist[h] * Math.pow(share, f.fit.twistShape);
    const up = w.n0 + f.bend[h] * w.R * Math.pow(share, 1.7);
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const c = chordAt(this.bird, r) * q;
    const i = clamp(Math.floor(share * 6), 0, 5) + 1 + 7 * h;
    const belly = f.bellyAt(i) * 4 * q * (1 - q) * chordAt(this.bird, r);
    // back along the twisted chord, then out of its plane by the belly
    const back = c * Math.cos(twist) - belly * Math.sin(twist);
    const rise = up + c * Math.sin(twist) + belly * Math.cos(twist);
    out.set(back, side * (w.hinge[0] + r * cos - rise * sin), w.hinge[1] + r * sin + rise * cos);
  }

  private sails(f: Flight, angle: number): void {
    const at = this.sail.getAttribute("position") as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    const { mid } = this.bird.wing;
    let k = 0;
    for (const side of [1, -1])
      for (const s of this.stations)
        for (let j = 0; j < ACROSS; j++) {
          const q = j / (ACROSS - 1);
          if (s.still) p.set(mid.x + mid.c * q, side * s.y, mid.z);
          else this.cloth(f, angle, side, s.r, q, p);
          at.setXYZ(k++, p.x, p.y, p.z);
        }
    at.needsUpdate = true;
    this.sail.computeVertexNormals();
    const lines = this.shape?.battens ?? [];
    if (lines.length) {
      const l = this.rods.getAttribute("position") as THREE.BufferAttribute;
      k = 0;
      for (const side of [1, -1])
        for (const [a, b] of lines)
          for (let i = 0; i < 8; i++)
            for (const e of [i / 8, (i + 1) / 8]) {
              const r = (a[0] + (b[0] - a[0]) * e) * MM;
              const x = (a[1] + (b[1] - a[1]) * e) * MM;
              this.cloth(f, angle, side, r, clamp(x / chordAt(this.bird, r), 0, 1), p);
              l.setXYZ(k++, p.x, p.y, p.z + 0.002);
            }
      l.needsUpdate = true;
    }
    for (const spar of this.spars) {
      const s = spar.userData.side as number;
      const w = this.bird.wing;
      const m = new THREE.Matrix4().makeTranslation(0, s * w.hinge[0], w.hinge[1]);
      m.multiply(new THREE.Matrix4().makeRotationX(s > 0 ? angle : Math.PI - angle));
      m.multiply(new THREE.Matrix4().makeTranslation(0, w.R / 2, s * w.n0));
      spar.matrix.copy(m);
    }
  }
}

const spin = (p: [number, number], c: [number, number], a: number): [number, number] => {
  const [x, y] = [p[0] - c[0], p[1] - c[1]];
  return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)];
};
function about(m: THREE.Matrix4, at: THREE.Vector3, axis: THREE.Vector3, angle: number): void {
  m.makeRotationAxis(axis, angle);
  const moved = at.clone().applyMatrix4(m);
  m.setPosition(at.x - moved.x, at.y - moved.y, at.z - moved.z);
}
function plate(points: [number, number, number][]): THREE.BufferGeometry {
  const at: number[] = [];
  for (let i = 1; i < points.length - 1; i++)
    for (const p of [points[0], points[i], points[i + 1]]) at.push(...p.map((v) => v * MM));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.computeVertexNormals();
  return g;
}
