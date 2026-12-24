/** A field as data: a photo all around and what the simulator must know about it. See docs/field-format.md. */

export const FIELD_FORMAT = "ornithopter-field";
export const FIELD_VERSION = 1;

/** What stands around the field, seen from the pilot: [degrees to the right of ahead, metres away, degrees high]. */
export type Tree = [number, number, number];

export interface Field {
  format: typeof FIELD_FORMAT;
  version: number;
  id: string;
  name: string;
  about?: string;
  /** equirectangular picture, 360 x 180 degrees; none: the field is drawn */
  photo?: string;
  /** height of the true horizon in the picture: 0 top, 1 bottom */
  horizon: number;
  /** where "ahead" lies in the picture: 0 left edge, 1 right edge */
  ahead: number;
  /** height of the camera above the ground, m */
  eyes: number;
  /** degrees to the right of ahead, degrees above the horizon */
  sun: [number, number];
  /** share of the light that comes straight from the sun, 0 dull to 1 clear */
  clear: number;
  /** compass direction of ahead, degrees; only for show */
  north?: number;
  trees: Tree[];
  source?: string;
  licence?: string;
}

export function fieldProblems(data: unknown): string[] {
  if (typeof data !== "object" || data === null) return ["This is not a field file: it holds no object."];
  const f = data as Partial<Field>;
  if (f.format !== FIELD_FORMAT) return [`This is not a field file: "format" must be "${FIELD_FORMAT}".`];
  if (typeof f.version !== "number" || f.version > FIELD_VERSION)
    return [`This field file is version ${String(f.version)}, newer than this simulator. Update the simulator.`];
  const out: string[] = [];
  const within = (v: unknown, lo: number, hi: number) => typeof v === "number" && v >= lo && v <= hi;
  if (typeof f.id !== "string" || !f.id) out.push('"id" must be a text.');
  if (typeof f.name !== "string" || !f.name) out.push('"name" must be a text.');
  if (!within(f.horizon, 0.2, 0.8)) out.push('"horizon" must be between 0.2 and 0.8.');
  if (!within(f.ahead, 0, 1)) out.push('"ahead" must be between 0 and 1.');
  if (!within(f.eyes, 0.3, 30)) out.push('"eyes" must be between 0.3 and 30 m.');
  if (!within(f.clear, 0, 1)) out.push('"clear" must be between 0 and 1.');
  if (!Array.isArray(f.sun) || f.sun.length !== 2 || !within(f.sun[1], -5, 90))
    out.push('"sun" must be two numbers: degrees to the right of ahead, degrees up.');
  if (!Array.isArray(f.trees) || f.trees.some((t) => !Array.isArray(t) || t.length !== 3 || !(t[1] > 0)))
    out.push('"trees" must be a list of [degrees to the right, metres away, degrees high].');
  return out;
}

export function readField(data: unknown): Field {
  const p = fieldProblems(data);
  if (p.length) throw new Error(p.slice(0, 5).join(" "));
  const f = data as Field;
  return { ...f, trees: [...f.trees].sort((a, b) => a[0] - b[0]) };
}

/** What stands in a direction: [metres away, degrees high]. */
export function treesAt(field: Field, bearing: number): [number, number] {
  const t = field.trees;
  if (!t.length) return [Infinity, 0];
  const b = ((((bearing - t[0][0]) % 360) + 360) % 360) + t[0][0];
  let i = t.length - 1;
  while (i > 0 && t[i][0] > b) i--;
  const a = t[i];
  const c = t[(i + 1) % t.length];
  const width = (((c[0] - a[0]) % 360) + 360) % 360 || 360;
  const f = (b - a[0]) / width;
  return [a[1] + (c[1] - a[1]) * f, a[2] + (c[2] - a[2]) * f];
}

/** Is a place in the world in or behind the trees? World: x to the rear, y to the right, z up, pilot at 0. */
export function inTrees(field: Field, x: number, y: number, z: number): boolean {
  const far = Math.hypot(x, y);
  const [away, high] = treesAt(field, (Math.atan2(y, -x) * 180) / Math.PI);
  return far > away && z < field.eyes + away * Math.tan((high * Math.PI) / 180);
}

/**
 * Where sky ends in a picture, looked for from the top down in every direction; for a new photo.
 * Returns degrees above the horizon for `count` directions, starting ahead.
 */
export function skyline(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  horizon: number,
  ahead: number,
  count = 120,
): number[] {
  const at = (x: number, y: number, k: number) => pixels[4 * (y * width + (((x % width) + width) % width)) + k];
  const top = Math.round(horizon * height);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const x0 = Math.round((ahead + i / count) * width);
    const half = Math.max(1, Math.round(width / count / 2));
    let best = 0;
    for (let x = x0 - half; x <= x0 + half; x += Math.max(1, half >> 1)) {
      let y = Math.round(top * 0.25);
      const [r, g, b] = [0, 1, 2].map((k) => at(x, y, k));
      let [sr, sg, sb] = [r, g, b];
      for (; y < top; y++) {
        const [a, c, d] = [at(x, y, 0), at(x, y, 1), at(x, y, 2)];
        const jump = Math.abs(a - sr) + Math.abs(c - sg) + Math.abs(d - sb);
        // sky is blue or bright, and changes slowly
        if ((d < a + 8 && a + c + d < 600 && jump > 40) || jump > 120) break;
        [sr, sg, sb] = [sr + (a - sr) * 0.1, sg + (c - sg) * 0.1, sb + (d - sb) * 0.1];
      }
      best = Math.max(best, ((top - y) * 180) / height);
    }
    out.push(best);
  }
  return out;
}
