import type { App } from "../../app.ts";
import { Calibrator, type Step } from "../../controls/calibrate.ts";
import { Devices, type PadState } from "../../controls/devices.ts";
import { KEY_STICKS, type KeyStick } from "../../controls/keyboard.ts";
import {
  ACTIONS,
  axisMap,
  isOn,
  motorSwitch,
  padName,
  shape,
  shapeThrottle,
  STICKS,
  type Action,
  type AxisMap,
  type Mode,
  type Profile,
  type Raw,
} from "../../controls/profile.ts";
import type { Device } from "../../settings/settings.ts";
import { text } from "../../text/index.ts";
import { check, choice, h, round, row, signs, slider } from "../dom.ts";
import { icon } from "../icons.ts";
import type { Menu } from "../menu.ts";
import { sticksPicture } from "../sticks.ts";
import { keyName } from "./help.ts";

const readingOf = (pad: PadState) => (): Raw =>
  Devices.list().find((q) => q.id === pad.id && q.index === pad.index)?.raw ?? pad.raw;
const seen = () =>
  Devices.list()
    .map((p) => p.id)
    .join("|");
/** Lamp of the radio: calibrated, not yet, or only the motor switch missing. */
export function radioState(app: App, pad: PadState): "on" | "half" | "off" {
  const p = app.devices.profile(pad);
  if (!p.calibrated) return "off";
  return app.bird.bird.radio.switch && !p.motor && !p.hold ? "half" : "on";
}
/** which folds are open: stays so while the page is drawn again */
const open = new Set<string>();
const fold = (name: string, ...kids: Node[]) =>
  h(
    "details",
    {
      open: open.has(name),
      ontoggle: (e: Event) => ((e.currentTarget as HTMLDetailsElement).open ? open.add(name) : open.delete(name)),
    },
    h("summary", null, name),
    kids,
  );

export function controlsPage(menu: Menu): Node[] {
  const { app } = menu;
  const s = app.settings;
  const known = seen();
  const pad = app.devices.pad ?? Devices.list()[0] ?? null;
  const live: (() => void)[] = [];
  menu.live = () => {
    // a controller was plugged in or pulled out
    if (seen() !== known) return menu.show();
    live.forEach((f) => f());
  };
  const { devices } = text;
  const picture = sticksPicture(s.mode);
  picture.still();
  const out: Node[] = [
    radioRow(menu, pad),
    row(
      text.flyWith,
      signs<Device>(
        s.device,
        [
          ["auto", "auto", devices.auto],
          ["controller", "radio", devices.controller],
          ["keyboard", "keyboard", devices.keyboard],
          ["mouse", "mouse", devices.mouse],
          ["touch", "touch", devices.touch],
        ],
        (device) => {
          app.set({ device });
          menu.show();
        },
      ),
    ),
    row(
      text.mode,
      choice<Mode>(
        s.mode,
        ([1, 2, 3, 4] as const).map((m) => [m, String(m)]),
        (mode) => {
          app.set({ mode });
          menu.show();
        },
      ),
      picture.root,
    ),
  ];
  if (pad && app.bird.bird.radio.switch) {
    const p = app.devices.profile(pad);
    const lamp = h("i", { class: "lamp" });
    live.push(() => (lamp.className = `lamp ${motorSwitch(p, readingOf(pad)()) ? "on" : ""}`));
    const missing = radioState(app, pad) === "half";
    const change = round("pen", text.change, () => calibrate(menu, pad, undefined, true), missing ? "call" : "");
    out.splice(1, 0, row(text.motor, h("span", { class: "holder" }, icon("motorOn"), lamp), change));
  }
  if (pad) out.push(...radio(menu, pad, live));
  out.push(fold(text.keys, ...keys(menu)));
  return out;
}

function radioRow(menu: Menu, pad: PadState | null): HTMLElement {
  if (!pad) {
    const blocked = !navigator.getGamepads || !window.isSecureContext;
    return row(
      text.radio,
      h(
        "span",
        { class: "holder dim" },
        round("radio", text.controls, () => undefined),
      ),
      blocked ? text.notSafe : text.noRadio,
    );
  }
  const state = radioState(menu.app, pad);
  const { profiles } = menu.app.settings;
  return row(
    text.radio,
    h(
      "span",
      { class: "holder" },
      round("radio", text.calibrate, () => calibrate(menu, pad)),
      h("i", { class: `lamp ${state}` }),
    ),
    padName(pad.id),
    round("sticks", text.calibrate, () => calibrate(menu, pad), state === "off" ? "call" : ""),
    pad.id in profiles &&
      round("bin", text.remove, () => {
        menu.app.settings.profiles = Object.fromEntries(Object.entries(profiles).filter(([k]) => k !== pad.id));
        menu.app.keep();
        menu.show();
      }),
  );
}

/** Reads the raw axes until one has moved far enough. */
function assign(menu: Menu, raw: () => Raw, put: (m: AxisMap) => void): void {
  const from = raw().axes;
  menu.app.devices.listening = true;
  menu.live = () => {
    const now = raw().axes;
    let best = 0;
    now.forEach((v, i) => {
      if (Math.abs(v - from[i]) > Math.abs(now[best] - from[best])) best = i;
    });
    const by = now[best] - from[best];
    if (Math.abs(by) < 0.5) return;
    put(axisMap(best, by < 0));
    menu.app.keep();
    menu.show();
  };
}
function assignSwitch(menu: Menu, raw: () => Raw, p: Profile, a: Action, done: () => void): void {
  const from = raw();
  menu.app.devices.listening = true;
  menu.live = () => {
    const now = raw();
    const b = now.buttons.findIndex((v, i) => v > 0.5 && (from.buttons[i] ?? 0) < 0.5);
    const x = now.axes.findIndex((v, i) => Math.abs(v - (from.axes[i] ?? 0)) > 0.6);
    if (b < 0 && x < 0) return;
    p.switches[a] = b >= 0 ? { button: b } : { axis: x, above: (now.axes[x] + (from.axes[x] ?? 0)) / 2 || 0.01 };
    done();
  };
}

/** What only a few need once the radio is calibrated. */
function radio(menu: Menu, pad: PadState, live: (() => void)[]): Node[] {
  const { app } = menu;
  const p = app.devices.profile(pad);
  const raw = readingOf(pad);
  const keep = (change: Partial<Profile> = {}) => {
    Object.assign(p, change);
    app.settings.profiles[pad.id] = p;
    app.keep();
  };
  const again = (change: Partial<Profile> = {}) => {
    keep(change);
    menu.show();
  };
  const { mixers, throttles, sticks, moves } = text;
  const bar = (value: () => number) => {
    const dot = h("i");
    live.push(() => (dot.style.left = `${50 + 50 * Math.max(-1, Math.min(1, value()))}%`));
    return h("span", { class: "axis" }, dot);
  };
  const rows: Node[] = [
    h(
      "tr",
      null,
      ["", "", text.reverse, text.dead, text.expo, text.rate].map((t) => h("th", null, t)),
    ),
  ];
  const line = (
    name: string,
    move: string,
    map: () => AxisMap | undefined,
    put: (m: AxisMap) => void,
    throttle = false,
  ) => {
    const m = map();
    const at = () => {
      const q = map();
      if (!q) return 0;
      const v = raw().axes[q.axis];
      return throttle ? 2 * shapeThrottle(q, v) - 1 : shape(q, v);
    };
    const title = h("td", null, name);
    const change = round(
      "pen",
      `${text.change}: ${move}`,
      () => {
        title.textContent = move;
        title.className = "bad";
        assign(menu, raw, (q) => {
          put(q);
          keep();
        });
      },
      "small",
    );
    const percent = (k: "dead" | "expo" | "rate", lo: number, hi: number) =>
      h(
        "td",
        null,
        m &&
          !throttle &&
          slider(
            m[k] * 100,
            lo,
            hi,
            1,
            (v) => `${v} %`,
            (v) => {
              m[k] = v / 100;
              keep();
            },
          ),
      );
    const turned =
      m &&
      check(m.reverse, (reverse) => {
        m.reverse = reverse;
        keep();
      });
    rows.push(
      h(
        "tr",
        null,
        title,
        h("td", null, bar(at), change),
        h("td", null, turned),
        percent("dead", 0, 20),
        percent("expo", 0, 100),
        percent("rate", 20, 100),
      ),
    );
  };
  const { tail } = p;
  const mixed = p.mixing === "radio" && tail;
  if (mixed)
    for (const k of ["right", "left"] as const)
      line(
        sticks[k],
        moves.pitch,
        () => tail[k],
        (m) => (tail[k] = m),
      );
  for (const k of STICKS)
    if (!mixed || k === "throttle")
      line(
        sticks[k],
        moves[k],
        () => p.sticks[k],
        (m) => (p.sticks[k] = m),
        k === "throttle",
      );
  const mixer = choice(
    p.mixing,
    (["simulator", "radio"] as const).map((m) => [m, mixers[m]]),
    (mixing) => {
      if (mixing === "radio" && !p.tail) p.tail = { right: axisMap(0), left: axisMap(1) };
      if (mixing === "simulator") {
        p.sticks.roll ??= axisMap(0);
        p.sticks.pitch ??= axisMap(1, true);
      }
      again({ mixing });
    },
  );
  const throttle = choice(
    p.throttle,
    (["stays", "springs"] as const).map((t) => [t, throttles[t]]),
    (v) => keep({ throttle: v }),
  );
  const list = ACTIONS.map((a) => {
    const w = p.switches[a];
    const what = h("td", { class: "quiet" }, w ? ("button" in w ? `B${w.button}` : `A${w.axis}`) : "");
    const lamp = h("i", { class: "lamp" });
    live.push(() => (lamp.className = `lamp ${isOn(w, raw()) ? "on" : ""}`));
    const change = () => {
      what.textContent = text.press;
      what.className = "bad";
      assignSwitch(menu, raw, p, a, again);
    };
    const clear = () => {
      p.switches = Object.fromEntries(Object.entries(p.switches).filter(([k]) => k !== a));
      again();
    };
    return h(
      "tr",
      null,
      h("td", null, text.actions[a]),
      what,
      h("td", null, round("pen", text.change, change, "small"), w && round("bin", text.remove, clear, "small")),
      h("td", null, h("span", { class: "holder" }, lamp)),
    );
  });
  return [
    fold(text.fine, h("table", null, rows), row(text.mixer, mixer), row(text.sticks.throttle, throttle)),
    fold(text.switches, h("table", null, list)),
  ];
}

/** The pilot moves the sticks as the picture shows; every step ends by itself. */
export function calibrate(menu: Menu, pad: PadState, then = () => menu.show(), switchOnly = false): void {
  menu.leave();
  const { app } = menu;
  const raw = readingOf(pad);
  const motor = switchOnly ? "only" : app.bird.bird.radio.switch ? "too" : null;
  let c = new Calibrator(app.devices.profile(pad), motor);
  app.devices.listening = true;
  const picture = sticksPicture(app.settings.mode);
  const say = h("p", { class: "move", role: "status" });
  const bars = pad.raw.axes.map(() => h("i"));
  const skip = round("next", text.next, () => c.skip());
  let shown = "";
  let last = performance.now();
  let end = 0;
  // the sticks are read more often than a busy computer draws
  const read = () => {
    const now = performance.now();
    const r = raw();
    c.feed(r, Math.min(0.5, (now - last) / 1000));
    last = now;
    return r;
  };
  const clock = setInterval(read, 10);
  menu.stop = () => clearInterval(clock);
  menu.live = () => {
    const r = read();
    c.bar(r).forEach((v, i) => bars[i] && (bars[i].style.left = `${100 * v}%`));
    const key = `${c.step} ${c.waiting} ${c.silent > 8}`;
    if (key !== shown) {
      shown = key;
      const step: Step = c.step;
      // the tick of the last move stays until the stick is back
      if (c.waiting && step !== "done") picture.seen();
      else picture.show(step);
      say.textContent = c.silent > 8 ? text.usb : c.waiting && step !== "done" ? "" : text.moves[step];
      skip.hidden = step !== "yaw" && step !== "motor";
    }
    if (c.step !== "done") return;
    if (!end) {
      app.settings.profiles[pad.id] = c.result();
      app.keep();
      app.devices.take(pad);
      end = last;
    }
    if (last - end > 1200) then();
  };
  const restart = () => {
    c = new Calibrator(app.devices.profile(pad), motor);
    end = 0;
  };
  menu.body.replaceChildren(
    h(
      "div",
      { class: "calibrate" },
      picture.root,
      say,
      h(
        "div",
        { class: "bars" },
        bars.map((dot) => h("span", { class: "axis" }, dot)),
      ),
      h("div", { class: "row" }, round("reset", text.reset, restart), skip),
    ),
  );
}

function keys(menu: Menu): Node[] {
  const { app } = menu;
  const s = app.settings;
  const list: (Action | KeyStick)[] = [...KEY_STICKS, ...ACTIONS];
  const line = (k: Action | KeyStick) => {
    const change = h("button", { type: "button" }, s.keys[k].map(keyName).join(" ") || "-");
    change.onclick = () => {
      change.textContent = text.pressKey;
      app.devices.listening = true;
      const on = (e: KeyboardEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.code !== "Escape" || k === "menu") {
          for (const q of list) s.keys[q] = s.keys[q].filter((c) => c !== e.code);
          s.keys[k] = [e.code];
        }
        app.keep();
        menu.show();
      };
      window.addEventListener("keydown", on, true);
      menu.stop = () => window.removeEventListener("keydown", on, true);
    };
    return h("tr", null, h("td", null, text.actions[k]), h("td", null, change));
  };
  return [
    row(
      text.keyStick,
      slider(
        s.keyStick * 100,
        20,
        100,
        5,
        (v) => `${v} %`,
        (v) => app.set({ keyStick: v / 100 }),
      ),
    ),
    h("table", null, list.map(line)),
  ];
}
