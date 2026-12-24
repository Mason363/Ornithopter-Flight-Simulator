/** A field made of numbers, in the same form as a photo: for those who have none, and for slow connections. */
import { random } from "../model/math.ts";
import { treesAt, type Field } from "./field.ts";

const mix = (a: number[], b: number[], f: number) => a.map((v, i) => v + (b[i] - v) * f);

/** Smooth noise from 0 to 1. */
function noise(seed: number): (x: number, y: number) => number {
  const next = random(seed);
  const size = 256;
  const table = Float32Array.from({ length: size * size }, next);
  const at = (i: number, j: number) => table[(((j % size) + size) % size) * size + (((i % size) + size) % size)];
  return (x, y) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [x - i, y - j].map((t) => t * t * (3 - 2 * t));
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}

/** Pixels of an equirectangular picture of `width` x `width / 2`, RGBA. */
export function drawField(field: Field, width: number): Uint8ClampedArray<ArrayBuffer> {
  const height = width / 2;
  const out = new Uint8ClampedArray(width * height * 4);
  const n = noise(7);
  const [sunAt, sunUp] = field.sun.map((a) => (a * Math.PI) / 180);
  const top = [62, 116, 180];
  const low = [186, 211, 232];
  for (let x = 0; x < width; x++) {
    const bearing = (x / width - field.ahead) * 360;
    const b = (bearing * Math.PI) / 180;
    const [away, high] = treesAt(field, bearing);
    // crowns of trees: rough edge on top of the given height
    const a = bearing * 1.7;
    const crown = high * (0.72 + 0.3 * n(a * 0.35, 3) + 0.14 * n(a * 1.6, 9) + 0.06 * n(a * 6, 17));
    const foot = (-Math.atan(field.eyes / away) * 180) / Math.PI;
    for (let y = 0; y < height; y++) {
      const up = (field.horizon - (y + 0.5) / height) * 180;
      let c: number[];
      if (up > crown || (up > foot && !Number.isFinite(away))) {
        const e = (up * Math.PI) / 180;
        c = mix(low, top, Math.min(1, Math.pow(Math.max(up, 0) / 60, 0.6)));
        const near = Math.cos(e) * Math.cos(sunUp) * Math.cos(b - sunAt) + Math.sin(e) * Math.sin(sunUp);
        const glow = Math.pow(Math.max(0, near), 60) * 0.5 + (near > 0.99988 ? 1 : 0);
        c = mix(c, [255, 252, 240], Math.min(1, glow));
      } else if (up > foot) {
        const leaf = n(a * 4, up * 7) * 0.6 + n(a * 15, up * 26) * 0.4;
        const shade = 0.45 + 0.5 * ((up - foot) / Math.max(crown - foot, 1));
        c = mix([28, 44, 22], [96, 128, 58], leaf * shade + 0.1);
      } else {
        const d = field.eyes / Math.tan((-up * Math.PI) / 180);
        const [gx, gy] = [d * Math.cos(b), d * Math.sin(b)];
        // detail finer than a dot is left out, or it would flicker
        const dot = (d * Math.PI * 2) / width;
        const fine = (size: number) => Math.max(0, 1 - dot / size);
        const patch = n(gx * 0.12 + 40, gy * 0.12 + 40);
        const tuft = 0.5 + (n(gx * 3, gy * 3) - 0.5) * fine(0.3);
        const blade = 0.5 + (n(gx * 24, gy * 24) - 0.5) * fine(0.05);
        const mown = Math.floor(gy / 2.5) % 2 ? 0.06 : -0.06;
        c = mix([74, 98, 40], [142, 158, 74], patch * 0.4 + tuft * 0.25 + blade * 0.35 + mown * fine(3));
      }
      const k = 4 * (y * width + x);
      out[k] = c[0];
      out[k + 1] = c[1];
      out[k + 2] = c[2];
      out[k + 3] = 255;
    }
  }
  return out;
}
