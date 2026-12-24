/** Signs, drawn on a square of 24: lines two wide, filled where the name is in FULL. */
import type { Sign } from "../sim/lessons.ts";

export type Icon =
  | Sign
  | "pause"
  | "play"
  | "again"
  | "next"
  | "cross"
  | "tick"
  | "help"
  | "eye"
  | "flag"
  | "gear"
  | "bird"
  | "field"
  | "radio"
  | "keyboard"
  | "mouse"
  | "touch"
  | "auto"
  | "plus"
  | "save"
  | "open"
  | "bin"
  | "reset"
  | "dice"
  | "sticks"
  | "pen"
  | "tree"
  | "arrow"
  | "sound";

const box = "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z";
const curl = "M7 20v-7a6 6 0 0 1 6-6h6";
const LINES: Record<Icon, string> = {
  // flying
  launch: "M4 20h16M6 15 17 5M10 5h7v7",
  up: "M12 20V5M6 11l6-6 6 6",
  down: "M12 4v15M6 13l6 6 6-6",
  level: "M2 10h6l4 6 4-6h6",
  turnRight: `${curl}M15 3l4 4-4 4`,
  turnLeft: "M17 20v-7a6 6 0 0 0-6-6H5M9 3 5 7l4 4",
  away: "M12 14V3M7 8l5-5 5 5M12 21a2 2 0 1 0 0-.01",
  home: "M6 14V9a5 5 0 0 1 10 0v7M12 12l4 4 4-4M6 21a2 2 0 1 0 0-.01",
  motorOn: "M12 3v8M7.5 6a8 8 0 1 0 9 0",
  motorOff: "M12 3v4M7.5 6a8 8 0 0 0 9.7 12.6M19.6 14.5A8 8 0 0 0 16.5 6M4 4l16 16",
  throttleUp: `${box}M12 17V8M8.5 11.5 12 8l3.5 3.5`,
  throttleDown: `${box}M12 7v9M8.5 12.5 12 16l3.5-3.5`,
  throttleBack: `${box}M12 7v5M8.5 8.5 12 12l3.5-3.5M8 16h8`,
  land: "M3 20h18M5 5l11 9M16 8v6h-6",
  flare: "M3 20h18M3 9c5 7 9 7 16 1M14 9l5.5.5L19 15",
  trim: "M4 12h16M12 7v10",
  trimLeft: "M4 12h7M8 8l-4 4 4 4M16 6v12",
  trimRight: "M20 12h-7M16 8l4 4-4 4M8 6v12",
  handsOff: `${box}M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM12 7.5v.01M12 16.5v.01M7.5 12h.01M16.5 12h.01`,
  wind: "M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7a2 2 0 1 1-2 2",
  star: "M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2-5.6-3.2L6.4 20l1.3-6.2L3 9.5l6.3-.7z",
  // buttons
  pause: "M7 5h3v14H7zM14 5h3v14h-3z",
  play: "M8 4.5v15L20 12z",
  again: "M12 5.5v13L3.5 12zM20.5 5.5v13L12 12z",
  next: "M12 5.5v13l8.5-6.5zM3.5 5.5v13L12 12z",
  cross: "M6 6l12 12M18 6 6 18",
  tick: "M4 12.5 10 18 20 6",
  help: "M8 9a4 4 0 1 1 6 3.4c-1.4.8-2 1.5-2 3.1M12 19.5v.01",
  eye: "M2 12c5-8 15-8 20 0-5 8-15 8-20 0zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  flag: "M6 21V3M6 4c5-2 7 3 13 1v9c-6 2-8-3-13-1",
  gear: "M9.8 4.9L10.1 2.2L13.9 2.2L14.2 4.9L15.5 5.5L17.6 3.7L20.3 6.4L18.5 8.5L19.1 9.8L21.8 10.1L21.8 13.9L19.1 14.2L18.5 15.5L20.3 17.6L17.6 20.3L15.5 18.5L14.2 19.1L13.9 21.8L10.1 21.8L9.8 19.1L8.5 18.5L6.4 20.3L3.7 17.6L5.5 15.5L4.9 14.2L2.2 13.9L2.2 10.1L4.9 9.8L5.5 8.5L3.7 6.4L6.4 3.7L8.5 5.5zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  bird: "M12 4v13M12 7C8 4.5 4 6 2 10.5c4-1.5 7-.5 10 2M12 7c4-2.5 8-1 10 3.5-4-1.5-7-.5-10 2M8.5 20.5 12 17l3.5 3.5",
  field: "M2 20 9 9l5 7 3-4 5 8zM17 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  radio:
    "M4 9h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM12 9V3M8 16.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM16 16.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M18 10h.01M7 14h.01M10 14h5M18 14h.01",
  mouse: "M12 3a5 5 0 0 1 5 5v8a5 5 0 0 1-10 0V8a5 5 0 0 1 5-5zM12 7v3",
  touch:
    "M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z",
  auto: "M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4",
  plus: "M12 5v14M5 12h14",
  save: "M12 3v11M7 10l5 5 5-5M4 20h16",
  open: "M3 19V6h6l2 2h8v3M3 19l3-8h16l-3 8z",
  bin: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  reset: "M5 12a7 7 0 1 0 2.5-5.4M8 2.5v4.5h4.5",
  dice: "M4 4h16v16H4zM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01",
  sticks: "M2 7h9v10H2zM13 7h9v10h-9zM6.5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM17.5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  pen: "M4 20l1-4L16 5l3 3L8 19zM13.5 7.5l3 3",
  tree: "M12 21v-6M12 15a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM5 21h14",
  arrow: "M12 21V4M6 10l6-6 6 6",
  sound: "M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11",
};
const FULL = new Set<Icon>(["pause", "play", "again", "next", "star"]);

const SVG = "http://www.w3.org/2000/svg";
export function svg(tag: string, props: Record<string, string | number>, ...kids: Node[]): SVGElement {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}
export function icon(name: Icon): SVGElement {
  return svg(
    "svg",
    { viewBox: "0 0 24 24", class: FULL.has(name) ? "icon full" : "icon", "aria-hidden": "true" },
    svg("path", { d: LINES[name] }),
  );
}
