/** The bird from above, nose up, with what broke in red. */
import type { Bird } from "../model/bird.ts";
import type { Part } from "../model/flight.ts";
import { chordAt } from "../view/birdmesh.ts";
import { triangles, type Shape } from "../view/shape.ts";
import { h } from "./dom.ts";

const RED = "#ff3b30";
type Point = [number, number];

/** What the ground would touch first here: nose, belly or fin. */
function bodyPart(bird: Bird, x: number): Part {
  const { nose, belly, fin } = bird.hull;
  const near: [Part, number][] = [
    ["nose", nose[0]],
    ["belly", belly[0]],
    ["fin", fin[0]],
  ];
  return near.reduce((a, b) => (Math.abs(b[1] - x) < Math.abs(a[1] - x) ? b : a))[0];
}
function groupPart(name: string): Part | null {
  const side = name.endsWith("right") ? "right" : "left";
  if (name.startsWith("wing")) return `${side} wing`;
  return name.startsWith("tail") ? `${side} tail` : null;
}

export function plan(bird: Bird, shape: Shape | null, broken: readonly Part[], width = 260): HTMLCanvasElement {
  const bad = new Set(broken);
  const w = bird.wing;
  const front = Math.min(bird.hull.nose[0], w.mid.x) - 0.03 * bird.span;
  const rear = Math.max(bird.fin.x + Math.sqrt(bird.fin.S), bird.hull.fin[0]) + 0.06 * bird.span;
  const scale = (0.96 * width) / bird.span;
  const height = Math.round((rear - front) * scale);
  const dots = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = h("canvas", { width: width * dots, height: height * dots, class: "plan" });
  canvas.style.width = `${width}px`;
  const c = canvas.getContext("2d")!;
  c.scale(dots, dots);
  c.lineJoin = c.lineCap = "round";
  // back is down, the bird's right is right
  const at = (x: number, y: number): Point => [width / 2 + y * scale, (x - front) * scale];
  const path = (points: Point[], close = true) => {
    c.beginPath();
    points.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
    if (close) c.closePath();
  };
  const cloth = (points: Point[], part: Part) => {
    path(points);
    c.fillStyle = bad.has(part) ? "#ff3b3066" : "#ffffff44";
    c.fill();
  };

  const edge = w.hinge[0];
  path([at(w.mid.x, -edge), at(w.mid.x, edge), at(w.mid.x + w.mid.c, edge), at(w.mid.x + w.mid.c, -edge)]);
  c.fillStyle = "#ffffff44";
  c.fill();
  for (const side of [1, -1]) {
    const part: Part = side > 0 ? "right wing" : "left wing";
    const tips = [0, 0.2, 0.4, 0.6, 0.8, 1].map((q) => q * w.R);
    cloth(
      [
        at(0, side * edge),
        at(0, side * (edge + w.R)),
        ...tips.reverse().map((r) => at(chordAt(bird, r), side * (edge + r))),
      ],
      part,
    );
  }
  for (const p of shape?.plates ?? []) {
    const part = groupPart(p.group);
    if (part)
      cloth(
        p.points.map(([x, y]) => at(x / 1000, y / 1000)),
        part,
      );
  }
  for (const [name, g] of Object.entries(shape?.groups ?? {})) {
    const { at: v } = triangles(g);
    const own = groupPart(name);
    for (let i = 0; i < v.length; i += 9) {
      const part = own ?? bodyPart(bird, (v[i] + v[i + 3] + v[i + 6]) / 3);
      c.fillStyle = c.strokeStyle = bad.has(part) ? RED : "#e8e8e8";
      c.lineWidth = 0.6;
      path([at(v[i], v[i + 1]), at(v[i + 3], v[i + 4]), at(v[i + 6], v[i + 7])]);
      c.fill();
      c.stroke();
    }
  }
  // spars, and body and tail of a bird without a shape
  const line = (points: Point[], part: Part, wide: number) => {
    path(points, false);
    c.strokeStyle = bad.has(part) ? RED : "#e8e8e8";
    c.lineWidth = bad.has(part) ? wide + 1.5 : wide;
    c.stroke();
  };
  for (const side of [1, -1])
    line([at(0, side * edge), at(0, side * (edge + w.R))], side > 0 ? "right wing" : "left wing", 2);
  if (!shape) {
    const t = bird.tail;
    const chord = Math.sqrt(t.S);
    const half = t.S / chord / 2;
    for (const side of [1, -1])
      cloth(
        [
          at(t.x - chord / 3, side * 0.01),
          at(t.x - chord / 4, side * (t.y + half)),
          at(t.x + chord / 2, side * (t.y + half)),
          at(t.x + (2 * chord) / 3, side * 0.01),
        ],
        side > 0 ? "right tail" : "left tail",
      );
    const { nose, belly, fin } = bird.hull;
    const [a, b] = [(nose[0] + belly[0]) / 2, (belly[0] + fin[0]) / 2];
    line([at(b, 0), at(fin[0], 0)], "fin", 3);
    line([at(a, 0), at(b, 0)], "belly", 5);
    line([at(nose[0], 0), at(a, 0)], "nose", 7);
  }
  return canvas;
}
