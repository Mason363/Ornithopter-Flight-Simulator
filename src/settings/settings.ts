/** Everything the pilot can set. Plain data with a version, so that old files keep working. */
import { ACTIONS, type Action, type Mode, type Profile } from "../controls/profile.ts";
import { KEY_STICKS, type KeyStick } from "../controls/keyboard.ts";

export const SETTINGS_FORMAT = "ornithopter-settings";
export const SETTINGS_VERSION = 2;

export type Zoom = "eye" | "close" | "true" | "wide";
export const ZOOMS: Zoom[] = ["eye", "close", "true", "wide"];
export type Quality = "low" | "medium" | "high";
export type Device = "auto" | "keyboard" | "mouse" | "touch" | "controller";

export interface Settings {
  format: typeof SETTINGS_FORMAT;
  version: number;
  bird: string;
  set: string;
  field: string;
  /** mean speed at 10 m, m/s; degrees to the right of ahead it comes from; gusts as a share */
  wind: { speed: number; from: number; gusts: number };
  /** charge at the start, 0 to 1 */
  pack: number;
  zoom: Zoom;
  inset: boolean;
  /** screen width and distance from the eyes, cm; width 0: guessed */
  screen: { width: number; distance: number };
  /** distance, speed, charge and trim besides the height */
  numbers: boolean;
  /** seconds from the end of a flight to the next; 0: waits for a key */
  again: number;
  /** full throttle for a second throws the bird: for radios without a spare switch */
  autoThrow: boolean;
  units: "metric" | "imperial";
  quality: Quality;
  volume: number;
  device: Device;
  mode: Mode;
  keys: Record<Action | KeyStick, string[]>;
  /** most stick a held key gives */
  keyStick: number;
  profiles: Record<string, Profile>;
  lessons: Record<string, { tries: number; passes: number }>;
}

export const defaults = (): Settings => ({
  format: SETTINGS_FORMAT,
  version: SETTINGS_VERSION,
  bird: "ornithopter-1390",
  set: "middle",
  field: "autumn-park",
  wind: { speed: 0, from: 0, gusts: 0.2 },
  pack: 1,
  zoom: "eye",
  inset: false,
  screen: { width: 0, distance: 60 },
  numbers: false,
  again: 3,
  autoThrow: true,
  units: "metric",
  quality: "high",
  volume: 0.5,
  device: "auto",
  mode: 2,
  keys: {
    more: ["KeyW"],
    less: ["KeyS"],
    yawLeft: ["KeyA"],
    yawRight: ["KeyD"],
    rollLeft: ["ArrowLeft"],
    rollRight: ["ArrowRight"],
    noseUp: ["ArrowDown"],
    noseDown: ["ArrowUp"],
    launch: ["Space"],
    restart: ["KeyR"],
    pause: ["KeyP"],
    zoom: ["KeyZ"],
    swap: ["KeyV"],
    cut: ["KeyX"],
    trimLeft: ["Comma"],
    trimRight: ["Period"],
    trimUp: ["Quote"],
    trimDown: ["Semicolon"],
    menu: ["Escape"],
  },
  keyStick: 0.7,
  profiles: {},
  lessons: {},
});

const CHOICES: Partial<Record<string, readonly unknown[]>> = {
  zoom: ZOOMS,
  units: ["metric", "imperial"],
  quality: ["low", "medium", "high"],
  device: ["auto", "keyboard", "mouse", "touch", "controller"],
  mode: [1, 2, 3, 4],
};
const RANGE: Record<string, [number, number]> = {
  "wind.speed": [0, 8],
  "wind.from": [-180, 180],
  "wind.gusts": [0, 0.6],
  pack: [0.05, 1],
  again: [0, 10],
  "screen.width": [0, 300],
  "screen.distance": [15, 500],
  volume: [0, 1],
  keyStick: [0.2, 1],
};

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);

/** Takes over what fits, leaves the default for what does not. */
function take(base: unknown, from: unknown, path: string): unknown {
  if (path === "profiles") return isObject(from) ? goodProfiles(from) : base;
  if (path === "lessons") return isObject(from) ? from : base;
  if (path === "keys") {
    const known = [...ACTIONS, ...KEY_STICKS].map((k) => k as string);
    const out = { ...(base as Loose) };
    if (isObject(from))
      for (const k of known) {
        const v = from[k];
        if (Array.isArray(v) && v.every((s) => typeof s === "string")) out[k] = v;
      }
    return out;
  }
  if (isObject(base)) {
    const out: Loose = {};
    for (const k of Object.keys(base))
      out[k] = take(base[k], isObject(from) ? from[k] : undefined, path ? `${path}.${k}` : k);
    return out;
  }
  if (typeof from !== typeof base) return base;
  if (CHOICES[path] && !CHOICES[path].includes(from)) return base;
  if (typeof from === "number") {
    if (!Number.isFinite(from)) return base;
    const r = RANGE[path];
    return r ? Math.min(r[1], Math.max(r[0], from)) : from;
  }
  return from;
}

function goodProfiles(from: Loose): Record<string, Profile> {
  const out: Record<string, Profile> = {};
  for (const [id, p] of Object.entries(from))
    if (isObject(p) && isObject(p.sticks) && isObject(p.switches) && typeof p.name === "string")
      out[id] = p as unknown as Profile;
  return out;
}

/** Steps from an old version to the next. Add one here whenever the meaning of a setting changes. */
const UPGRADES: Record<number, (s: Loose) => Loose> = {
  // the small view and the numbers were on for everybody: off until asked for
  1: (s) => ({ ...s, inset: undefined }),
};

/** Settings out of any file or store, made fit for this version. Throws when it is something else. */
export function readSettings(data: unknown): Settings {
  if (!isObject(data) || data.format !== SETTINGS_FORMAT)
    throw new Error(`This is not a settings file: "format" must be "${SETTINGS_FORMAT}".`);
  let s: Loose = data;
  let version = typeof s.version === "number" ? s.version : 1;
  for (; version < SETTINGS_VERSION; version++) s = UPGRADES[version]?.(s) ?? s;
  return { ...(take(defaults(), s, "") as Settings), format: SETTINGS_FORMAT, version: SETTINGS_VERSION };
}

const KEY = "ornithopter-flight-simulator";
export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export function load(store: Store | null): Settings {
  try {
    const text = store?.getItem(KEY);
    if (text) return readSettings(JSON.parse(text));
  } catch {
    // unreadable: start fresh rather than not at all
  }
  return defaults();
}
export function save(store: Store | null, s: Settings): boolean {
  try {
    store?.setItem(KEY, JSON.stringify(s));
    return store !== null;
  } catch {
    return false;
  }
}
