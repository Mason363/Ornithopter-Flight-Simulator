/** What a bird looks like, as data. Optional: without it the simulator draws a plain bird from its numbers. */

export const SHAPE_FORMAT = "ornithopter-shape";

/** A part that moves. Places in mm: [right, up], [back, right, up]. */
export type Joint =
  | { turns: "crank" | "flap"; at: [number, number]; by: number }
  | {
      turns: "rod";
      at: [number, number];
      to: [number, number];
      crank: [number, number];
      hinge: [number, number];
      by: number;
    }
  | { turns: "tail"; at: [number, number, number]; axis: [number, number, number] };

export interface Shape {
  format: typeof SHAPE_FORMAT;
  version: number;
  /** how it was drawn: crank from the wings' lowest point and wing angle in rad, tail in degrees */
  pose: { crank: number; flap: number; tail: number };
  pal: string[];
  /** triangles that move together: Int16 corners in 1/20 mm, Uint16 triples, Uint8 colour per triangle; base64 */
  groups: Record<string, { v: string; f: string; c: string }>;
  joints: Record<string, Joint>;
  /** flat cloth: corners in mm, in the group's drawn place */
  plates?: { group: string; points: [number, number, number][] }[];
  /** rods in the sail: [out from the hinge, back from the spar] in mm */
  battens?: [[number, number], [number, number]][];
  /** colour of the cloth */
  skin?: string;
}

function bytes(text: string): ArrayBuffer {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}
/** Corners in m, three to a triangle, and a colour for each triangle. */
export function triangles(g: Shape["groups"][string]): { at: Float32Array; colour: Uint8Array } {
  const v = new Int16Array(bytes(g.v));
  const f = new Uint16Array(bytes(g.f));
  const at = new Float32Array(f.length * 3);
  f.forEach((q, i) => {
    for (let k = 0; k < 3; k++) at[3 * i + k] = v[3 * q + k] / 20000;
  });
  return { at, colour: new Uint8Array(bytes(g.c)) };
}

export function readShape(data: unknown): Shape {
  const s = data as Partial<Shape> | null;
  if (typeof s !== "object" || s === null || s.format !== SHAPE_FORMAT)
    throw new Error(`This is not a shape file: "format" must be "${SHAPE_FORMAT}".`);
  if (!s.groups || !s.pose || !Array.isArray(s.pal)) throw new Error('A shape file needs "groups", "pose" and "pal".');
  return { joints: {}, ...s } as Shape;
}
