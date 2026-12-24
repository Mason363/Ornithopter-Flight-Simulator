/** Two sticks on the glass for phones and tablets. */
import { MODES, type Mode, type Stick } from "../controls/profile.ts";
import type { Command } from "../model/radio.ts";
import { clamp } from "../model/math.ts";
import { h } from "./dom.ts";

/** `sticks` is written to; throttle stays where the thumb leaves it, the rest springs back. */
export function touchPads(sticks: Command, mode: () => Mode, used: () => void): { root: HTMLElement; show(): void } {
  const pads = [0, 1].map((side) => {
    const dot = h("i");
    const pad = h("div", { class: "pad" }, dot);
    let id: number | null = null;
    const names = (): [Stick, Stick] => {
      const m = MODES[mode()];
      return side ? [m[2], m[3]] : [m[0], m[1]];
    };
    const put = (name: Stick, v: number, up: boolean) => {
      if (name === "throttle") sticks.throttle = clamp((v + 1) / 2, 0, 1);
      // pulling the stick back, toward the pilot, lifts the nose
      else if (name === "pitch") sticks.pitch = up ? -v : v;
      else sticks[name] = v;
    };
    const move = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      const x = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
      const y = clamp(1 - ((e.clientY - r.top) / r.height) * 2, -1, 1);
      const [up, across] = names();
      put(up, y, true);
      put(across, x, false);
      used();
    };
    pad.addEventListener("pointerdown", (e) => {
      id = e.pointerId;
      pad.setPointerCapture(id);
      move(e);
    });
    pad.addEventListener("pointermove", (e) => e.pointerId === id && move(e));
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      for (const n of names()) if (n !== "throttle") sticks[n] = 0;
    };
    pad.addEventListener("pointerup", end);
    pad.addEventListener("pointercancel", end);
    const show = () => {
      const [up, across] = names();
      const y = up === "throttle" ? sticks.throttle * 2 - 1 : up === "pitch" ? -sticks.pitch : sticks[up];
      const x = across === "throttle" ? 0 : sticks[across];
      dot.style.left = `${50 + 50 * x}%`;
      dot.style.top = `${50 - 50 * y}%`;
    };
    return { pad, show };
  });
  return {
    root: h(
      "div",
      { class: "pads" },
      pads.map((p) => p.pad),
    ),
    show: () => pads.forEach((p) => p.show()),
  };
}
