/** Two sticks, drawn, that show the move to make. */
import type { Step } from "../controls/calibrate.ts";
import { MODES, type Mode, type Stick } from "../controls/profile.ts";
import { h } from "./dom.ts";
import { icon, svg } from "./icons.ts";

/** Seconds for one showing of the move. */
const LOOP = 1800;
const REACH = 26;

export function sticksPicture(mode: Mode) {
  const m = MODES[mode];
  /** which gimbal, and which way is more: right, or up on the picture */
  const place = (s: Stick): [number, number, number] => {
    const i = m.indexOf(s);
    const side = i < 2 ? 0 : 1;
    if (i % 2) return [side, 1, 0];
    // pulling the nose stick moves it down
    return [side, 0, s === "pitch" ? 1 : -1];
  };
  const knobs = [0, 1].map(() => svg("circle", { r: 7, class: "knob" }));
  const trails = [0, 1].map(() => svg("path", { d: "", class: "trail" }));
  const gimbal = (i: number) =>
    svg(
      "g",
      { transform: `translate(${50 + 110 * i} 50)` },
      svg("rect", { x: -40, y: -40, width: 80, height: 80, rx: 10, class: "gimbal" }),
      svg("path", { d: "M0-32V32M-32 0H32", class: "cross" }),
      trails[i],
      knobs[i],
    );
  const lever = svg("circle", { r: 11, class: "knob" });
  const toggle = svg(
    "g",
    { transform: "translate(105 50)", visibility: "hidden" },
    svg("rect", { x: -17, y: -40, width: 34, height: 80, rx: 17, class: "gimbal" }),
    svg("path", { d: "M36-22V20M28 11l8 9 8-9", class: "trail" }),
    lever,
  );
  const both = svg("g", {}, gimbal(0), gimbal(1));
  const drawing = svg("svg", { viewBox: "0 0 210 100", class: "gimbals" }, both, toggle);
  const tick = h("span", { class: "seen", hidden: true }, icon("tick"));
  const root = h("div", { class: "sticks-picture", "aria-hidden": "true" }, drawing, tick);
  const [side, , down] = place("throttle");
  const low: [number, number] = [0, -down * REACH];
  const rest = (i: number, throttle = true): [number, number] => (i === side && throttle ? low : [0, 0]);
  const move = (knob: SVGElement, frames: [number, number][]) => {
    knob.getAnimations().forEach((a) => a.cancel());
    const at = ([x, y]: [number, number]) => `translate(${x}px, ${y}px)`;
    knob.style.transform = at(frames[frames.length - 1]);
    if (frames.length > 1)
      knob.animate(
        frames.map((f) => ({ transform: at(f), easing: "ease-in-out" })),
        { duration: LOOP, iterations: Infinity },
      );
  };
  const put = (i: number, frames: [number, number][]) => move(knobs[i], frames);
  /** An arrow from one place to another. */
  const arrow = (i: number, [x0, y0]: [number, number], [x1, y1]: [number, number]) => {
    const [dx, dy] = [Math.sign(x1 - x0), Math.sign(y1 - y0)];
    const [x, y] = [x1 + 10 * dx, y1 + 10 * dy];
    const head = `M${x - 7 * dx - 6 * dy} ${y - 7 * dy - 6 * dx}L${x} ${y}L${x - 7 * dx + 6 * dy} ${y - 7 * dy + 6 * dx}`;
    trails[i].setAttribute("d", `M${x0} ${y0}L${x} ${y}${head}`);
  };
  const clear = () => {
    tick.hidden = true;
    trails.forEach((t) => t.setAttribute("d", ""));
  };
  const one = (stick: Stick, from: [number, number], to: [number, number]) => {
    const [i] = place(stick);
    [0, 1].forEach((k) => put(k, k === i ? [from, to, to, from] : [rest(k)]));
    arrow(i, from, to);
  };
  return {
    root,
    show(step: Step): void {
      clear();
      toggle.setAttribute("visibility", step === "motor" ? "visible" : "hidden");
      both.setAttribute("visibility", step === "motor" ? "hidden" : "visible");
      if (step === "motor") {
        move(lever, [
          [0, -23],
          [0, -23],
          [0, 23],
          [0, 23],
        ]);
      } else if (step === "top") one("throttle", low, [0, -low[1]]);
      else if (step === "ends") {
        const r = REACH;
        const round: [number, number][] = [
          [-r, -r],
          [r, -r],
          [r, r],
          [-r, r],
          [-r, -r],
        ];
        [0, 1].forEach((i) => {
          put(i, round);
          trails[i].setAttribute("d", `M${-r} ${-r}H${r}V${r}H${-r}Z`);
        });
      } else if (step === "rest") {
        const high: [number, number] = [0, down * REACH];
        [0, 1].forEach((i) => put(i, i === side ? [high, low, low, low] : [[0, 0]]));
        arrow(side, [0, 0], low);
      } else if (step === "throttle") one("throttle", [0, 0], [0, down * REACH]);
      else if (step === "done") {
        [0, 1].forEach((i) => put(i, [rest(i)]));
        tick.hidden = false;
      } else {
        const [, x, y] = place(step);
        const from: [number, number] = place(step)[0] === side && x ? low : [0, 0];
        one(step, from, [x * REACH + 0, x ? from[1] : y * REACH]);
      }
    },
    /** The move was seen. */
    seen(): void {
      clear();
      [0, 1].forEach((i) => put(i, [rest(i)]));
      tick.hidden = false;
    },
    /** Which stick is the throttle. */
    still(): void {
      clear();
      [0, 1].forEach((i) => put(i, [rest(i)]));
      const [, , up] = place("throttle");
      trails[side].setAttribute("d", `M0 ${-up * REACH}V${up * REACH}`);
    },
  };
}
