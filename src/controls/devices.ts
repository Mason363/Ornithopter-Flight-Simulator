/** Everything that can fly the bird: controllers, keys, mouse, touch sticks. Turns events into sticks and actions. */
import { clamp } from "../model/math.ts";
import { REST, type Input } from "../sim/session.ts";
import type { Settings } from "../settings/settings.ts";
import { KeySticks } from "./keyboard.ts";
import {
  ACTIONS,
  guessProfile,
  isOn,
  motorSwitch,
  readProfile,
  type Action,
  type Profile,
  type Raw,
} from "./profile.ts";

export type Source = "controller" | "keyboard" | "mouse" | "touch";
export interface PadState {
  id: string;
  index: number;
  standard: boolean;
  raw: Raw;
}

const typing = (e: Event) => e.target instanceof HTMLElement && e.target.closest("input, select, textarea") !== null;

export class Devices {
  source: Source = "keyboard";
  pad: PadState | null = null;
  /** the controller's motor switch; null: it has none, or something else flies */
  motor: boolean | null = null;
  /** the controller was pulled out while it flew */
  lost = false;
  /** a radio that nobody has calibrated here is in the pilot's hands */
  asks = false;
  private refused = "";
  /** set while keys, sticks or switches are being assigned: nothing flies then */
  listening = false;
  /** sticks on the screen, filled in by the touch pads */
  readonly touch = { ...REST };
  private readonly settings: () => Settings;
  private readonly act: (a: Action) => void;
  private readonly down = new Set<string>();
  private readonly keys = new KeySticks();
  private readonly mouse = { x: 0, y: 0, throttle: 0 };
  private held = 0;
  private readonly on = new Set<Action>();
  private start: number[] = [];

  constructor(settings: () => Settings, act: (a: Action) => void) {
    this.settings = settings;
    this.act = act;
    window.addEventListener("keydown", (e) => this.key(e, true));
    window.addEventListener("keyup", (e) => this.key(e, false));
    window.addEventListener("blur", () => this.down.clear());
    window.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const half = Math.min(window.innerWidth, window.innerHeight) * 0.4;
      this.mouse.x = clamp((e.clientX - window.innerWidth / 2) / half, -1, 1);
      this.mouse.y = clamp((e.clientY - window.innerHeight / 2) / half, -1, 1);
    });
    window.addEventListener(
      "wheel",
      (e) => {
        if (this.settings().device !== "mouse" || (e.target as HTMLElement).closest(".panel")) return;
        this.mouse.throttle = clamp(
          this.mouse.throttle - Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 60) * 0.0012,
          0,
          1,
        );
      },
      { passive: true },
    );
  }

  private key(e: KeyboardEvent, down: boolean): void {
    if (typing(e) || this.listening || e.metaKey || e.ctrlKey || e.altKey) return;
    const keys = this.settings().keys;
    const mine = Object.entries(keys).filter(([, list]) => list.includes(e.code));
    if (!mine.length) return;
    // space must not press the button that has the focus as well
    e.preventDefault();
    if (down) this.down.add(e.code);
    else this.down.delete(e.code);
    if (!down || e.repeat) {
      const trims = mine.filter(([k]) => k.startsWith("trim"));
      if (down) trims.forEach(([k]) => this.act(k as Action));
      return;
    }
    for (const [k] of mine) if (ACTIONS.some((a) => a === k)) this.act(k as Action);
  }

  /** Throttle to the bottom, wherever it is held. */
  cut(): void {
    this.held = 0;
    this.keys.command.throttle = 0;
    this.mouse.throttle = 0;
    this.touch.throttle = 0;
  }

  /** Every controller the browser shows. */
  static list(): PadState[] {
    if (!navigator.getGamepads) return [];
    return [...navigator.getGamepads()].flatMap((g) =>
      g?.connected && g.axes.length + g.buttons.length > 1
        ? [
            {
              id: g.id,
              index: g.index,
              standard: g.mapping === "standard",
              raw: { axes: [...g.axes], buttons: g.buttons.map((b) => b.value) },
            },
          ]
        : [],
    );
  }

  profile(pad: PadState): Profile {
    const s = this.settings();
    return s.profiles[pad.id] ?? guessProfile(pad.id, pad.standard, pad.raw.axes.length, s.mode);
  }

  private pick(): PadState | null {
    const pads = Devices.list();
    // the one in use stays; else the first whose sticks can fly
    return (
      pads.find((p) => p.index === this.pad?.index && p.id === this.pad.id) ??
      pads.find((p) => p.id in this.settings().profiles) ??
      pads.find((p) => p.raw.axes.length >= 2) ??
      null
    );
  }

  read(dt: number): Input {
    const s = this.settings();
    const old = this.pad;
    this.pad = this.pick();
    if (this.pad && this.pad.id !== old?.id) this.start = [...this.pad.raw.axes];
    this.choose(s);
    this.motor = this.pad && this.source === "controller" ? motorSwitch(this.profile(this.pad), this.pad.raw) : null;
    if (this.listening) return { command: { ...REST } };
    this.keys.most = s.keyStick;
    this.keys.step(dt, (k) => s.keys[k].some((c) => this.down.has(c)));
    if (this.pad) {
      const p = this.profile(this.pad);
      for (const a of ACTIONS) {
        const now = isOn(p.switches[a], this.pad.raw);
        if (now && !this.on.has(a)) this.act(a);
        if (now) this.on.add(a);
        else this.on.delete(a);
      }
      if (this.source === "controller") {
        const r = readProfile(p, this.pad.raw, this.held, dt);
        this.held = r.throttle;
        return r.input;
      }
    }
    if (this.source === "mouse")
      return { command: { roll: this.mouse.x, pitch: this.mouse.y, yaw: 0, throttle: this.mouse.throttle } };
    if (this.source === "touch") return { command: { ...this.touch } };
    return { command: { ...this.keys.command } };
  }

  /** Just calibrated: it flies. */
  take(pad: PadState): void {
    this.refused = "";
    this.start = [...pad.raw.axes];
    if (this.settings().device === "auto") this.source = "controller";
  }
  /** Not to be calibrated: whatever else there is flies. */
  refuse(): void {
    this.refused = this.pad?.id ?? "";
    this.asks = false;
  }

  /** The device asked for, or the one used last. A radio never calibrated asks first. */
  private choose(s: Settings): void {
    const stranger = this.pad !== null && !this.profile(this.pad).calibrated;
    if (!stranger) this.asks = false;
    if (s.device !== "auto") {
      this.lost = s.device === "controller" && !this.pad && (this.lost || this.source === "controller");
      this.source = s.device;
      this.asks = s.device === "controller" && stranger && this.pad!.id !== this.refused;
      if (s.device === "controller" && !this.pad) this.source = "keyboard";
      return;
    }
    const pad = this.pad;
    if (this.source === "controller" && !pad) {
      this.source = "keyboard";
      this.lost = true;
    }
    if (this.lost && pad) {
      this.source = "controller";
      this.lost = false;
    }
    if (stranger && this.source === "controller") this.source = "keyboard";
    const stick = ["more", "less", "rollLeft", "rollRight", "noseUp", "noseDown"] as const;
    if (stick.some((k) => s.keys[k].some((c) => this.down.has(c)))) {
      this.source = "keyboard";
      this.lost = this.asks = false;
    } else if (pad?.raw.axes.some((v, i) => Math.abs(v - (this.start[i] ?? v)) > 0.25)) {
      if (stranger) this.asks = pad.id !== this.refused;
      else this.source = "controller";
      this.start = [...pad.raw.axes];
    }
  }
  useTouch(): void {
    if (this.settings().device === "auto") this.source = "touch";
  }
}
