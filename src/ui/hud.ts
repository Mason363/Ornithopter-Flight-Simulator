/** What lies over the picture: one button while flying, more when paused, the bird after a crash. */
import type { App } from "../app.ts";
import { MODES, padName } from "../controls/profile.ts";
import { RAD } from "../model/math.ts";
import type { Goal } from "../sim/lessons.ts";
import { text } from "../text/index.ts";
import { h, round } from "./dom.ts";
import { icon, svg, type Icon } from "./icons.ts";
import type { Menu } from "./menu.ts";
import { radioState } from "./pages/controls.ts";
import { keyName } from "./pages/help.ts";
import { plan } from "./plan.ts";
import { touchPads } from "./touch.ts";
import { Patience, spell } from "./words.ts";

/** Buttons are bright for this long after the pointer moved, s. */
const AWAKE = 2.5;
/** A short note, about trim say, stays this long, s. */
const NOTE = 1.5;

export class Hud {
  readonly root: HTMLElement;
  private readonly app: App;
  private readonly menu: Menu;
  private readonly flying: HTMLElement;
  private readonly paused: HTMLElement[];
  private readonly start: HTMLElement[];
  private readonly radio = round("radio", text.controls, () => this.menu.radio(), "big");
  private readonly lamp = h("i", { class: "lamp" });
  private readonly mark = h("div");
  private readonly inset = h("div", { class: "inset" }, this.mark);
  private readonly goal = h("div", { class: "goal", role: "status" });
  private readonly card = h("div", { class: "card", role: "status" });
  private readonly level = svg("rect", { x: 4.5, y: 9.5, width: 13, height: 5, stroke: "none" });
  private readonly height = h("span");
  private readonly arrow = icon("arrow");
  private readonly breeze = h("span", { class: "breeze", title: text.wind }, this.arrow);
  private readonly numbers = h("div", { class: "numbers" });
  private readonly gauges: HTMLElement;
  private readonly dots = [h("i"), h("i")];
  private readonly sticks = h("div", { class: "sticks" }, h("div", null, this.dots[0]), h("div", null, this.dots[1]));
  private readonly power = round("motorOn", text.motor, () => this.app.act("cut"));
  private readonly pads;
  private readonly finger = matchMedia("(pointer: coarse)");
  private readonly ring = svg("circle", { cx: 26, cy: 26, r: 24, pathLength: 1, class: "ring" });
  private awake = 0;
  private note: { goal: Goal; left: number } | null = null;
  private trim = "";
  private shown = "";
  private readonly patience = new Patience();
  private state = "";
  private slow = 0;

  constructor(app: App, menu: Menu) {
    this.app = app;
    this.menu = menu;
    const at = (place: string, ...kids: HTMLElement[]) => h("div", { class: `corner ${place}` }, kids);
    const pause = () => app.act("pause");
    this.flying = at("right faint", this.power, round("pause", text.pause, pause));
    this.paused = [
      at(
        "left",
        round("cross", text.start, () => app.leave()),
        round("help", text.help, () => menu.toggle("help")),
      ),
      at(
        "right",
        round("eye", text.view, () => menu.toggle("view")),
        round("flag", text.lessons, () => menu.toggle("lessons")),
        round("gear", text.settings, () => menu.toggle("settings")),
        round("again", text.again, () => app.act("restart")),
        round("play", text.goOn, () => {
          menu.close();
          if (app.paused) pause();
        }),
      ),
    ];
    this.start = [
      at(
        "middle",
        h("div", { class: "holder" }, this.radio, this.lamp),
        round("play", text.fly, () => app.go(), "huge"),
        round("flag", text.lessons, () => menu.toggle("lessons"), "big"),
      ),
      at(
        "bottom",
        round("bird", text.bird, () => menu.toggle("bird")),
        round("field", text.field, () => menu.toggle("field")),
        round("eye", text.view, () => menu.toggle("view")),
        round("gear", text.settings, () => menu.toggle("settings")),
        round("help", text.help, () => menu.toggle("help")),
      ),
    ];
    const battery = svg(
      "svg",
      { viewBox: "0 0 24 24", class: "icon", role: "img", "aria-label": text.battery },
      svg("path", { d: "M2 7h18v10H2zM22.5 10.5v3" }),
      this.level,
    );
    this.gauges = h("div", { class: "gauges" }, battery, this.height, this.breeze, this.numbers);
    this.pads = touchPads(
      app.devices.touch,
      () => app.settings.mode,
      () => app.devices.useTouch(),
    );
    this.root = h(
      "div",
      { class: "hud" },
      this.inset,
      this.goal,
      this.gauges,
      this.sticks,
      this.pads.root,
      this.card,
      this.flying,
      this.paused,
      this.start,
    );
    window.addEventListener("pointermove", (e) => e.pointerType === "mouse" && (this.awake = AWAKE));
  }

  frame(dt: number): void {
    const { app } = this;
    const s = app.session;
    this.awake -= dt;
    // the power button is as bright as it is needed
    const power = app.goal?.sign === "motorOn" || app.goal?.sign === "motorOff";
    this.flying.classList.toggle("faint", this.awake <= 0 && !power);
    this.power.classList.toggle("call", power);
    this.power.setAttribute("aria-pressed", String(s.run));
    const start = app.page === "start";
    const touching = app.settings.device === "touch" || (app.settings.device === "auto" && this.finger.matches);
    const state = [start, app.paused, this.menu.open, app.over, app.progress?.done, s.phase, touching].join();
    if (state !== this.state) {
      this.state = state;
      const show = (e: HTMLElement, on: boolean) => (e.hidden = !on);
      show(this.flying, !start && !app.paused);
      this.paused.forEach((e) => show(e, !start && app.paused && !this.menu.open));
      this.start.forEach((e) => show(e, start && !this.menu.open));
      show(this.gauges, !start && !(app.over && s.phase === "down"));
      show(this.power, touching && app.bird.bird.radio.switch);
      show(this.pads.root, touching && !start && !app.paused);
      this.root.classList.toggle("touch", touching);
      this.showCard();
    }
    this.showInset();
    if (app.over && app.settings.again)
      this.ring.setAttribute("stroke-dashoffset", String(1 - Math.min(1, app.idle / app.settings.again)));
    this.pads.show();
    if (!this.sticks.hidden) this.showSticks();
    this.showGoal(dt);
    this.arrow.style.transform = `rotate(${this.windTurn()}deg)`;
    if ((this.slow += dt) < 0.1) return;
    this.slow = 0;
    this.sticks.hidden = start || touching || app.paused || app.devices.pad !== null;
    if (start) this.showRadio();
    else this.showGauges();
  }

  private showRadio(): void {
    const { pad } = this.app.devices;
    const state = pad && radioState(this.app, pad);
    const good = state === "on" || state === "half";
    this.lamp.className = `lamp ${state ?? ""}`;
    this.radio.classList.toggle("dim", !pad);
    this.radio.title = pad ? (good ? padName(pad.id) : text.calibrate) : text.noRadio;
  }

  private showGauges(): void {
    const { app } = this;
    const s = app.session;
    const f = s.flight;
    // full: all that may be used is still there
    const { usable } = s.setup.conditions.case;
    const left = Math.max(0, (f.soc - (1 - usable)) / usable);
    this.level.setAttribute("width", String(13 * left));
    this.level.setAttribute("fill", left < 0.2 ? "#ff3b30" : "#fff");
    const aids = app.lesson?.aids ?? true;
    const metric = app.settings.units === "metric";
    const m = (v: number) => (metric ? `${v.toFixed(0)} m` : `${(v * 3.281).toFixed(0)} ft`);
    this.height.textContent = aids ? m(Math.max(0, f.p[2])) : "";
    this.breeze.hidden = !s.setup.wind?.speed;
    const v = Math.hypot(f.v[0], f.v[1]);
    this.numbers.textContent =
      app.settings.numbers && aids
        ? [
            `↔ ${m(s.distance)}`,
            metric ? `${v.toFixed(1)} m/s` : `${(v * 2.237).toFixed(0)} mph`,
            `${(s.command.throttle * 100).toFixed(0)} %`,
            `${f.volts.toFixed(1)} V`,
            `${f.usedMah.toFixed(0)} mAh`,
            `${s.airTime.toFixed(0)} s`,
          ].join("   ")
        : "";
  }

  /** Where the air goes, seen by the pilot: up is away from him, degrees to the right. */
  private windTurn(): number {
    const [x, y] = this.app.session.breeze;
    const b = this.app.view.gaze.bearing * RAD;
    return Math.atan2(x * Math.sin(b) + y * Math.cos(b), -x * Math.cos(b) + y * Math.sin(b)) / RAD;
  }

  private showInset(): void {
    const { box } = this.app;
    this.inset.hidden = !box;
    if (!box) return;
    const [x, y, w, t] = box.box;
    this.inset.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${t}px`;
    const share = this.app.swap ? 0 : box.share;
    const high = share * (w / t) * (window.innerHeight / window.innerWidth);
    this.mark.style.cssText = share ? `width:${100 * share}%;height:${100 * high}%` : "display:none";
  }

  private showSticks(): void {
    const c = this.app.session.command;
    const at = { roll: c.roll, pitch: -c.pitch, yaw: c.yaw, throttle: c.throttle * 2 - 1 };
    const m = MODES[this.app.settings.mode];
    [
      [m[1], m[0]],
      [m[3], m[2]],
    ].forEach(([x, y], i) => {
      this.dots[i].style.left = `${50 + 46 * at[x]}%`;
      this.dots[i].style.top = `${50 - 46 * at[y]}%`;
    });
  }

  /** One sign and at most one number; before a lesson also its name. */
  private showGoal(dt: number): void {
    const { app } = this;
    const t = app.trimmed;
    const trim = `${t.roll} ${t.pitch}`;
    if (this.trim && trim !== this.trim) {
      const [r, p] = this.trim.split(" ").map(Number);
      const sign = t.roll < r ? "trimLeft" : t.roll > r ? "trimRight" : t.pitch > p ? "up" : "down";
      const value = sign === "up" || sign === "down" ? t.pitch : Math.abs(t.roll);
      if (t.roll !== r || t.pitch !== p) this.note = { goal: { sign, value, unit: "deg" }, left: NOTE };
    }
    this.trim = trim;
    if (this.note && (this.note.left -= dt) <= 0) this.note = null;
    const goal = app.paused ? null : (this.note?.goal ?? app.goal);
    const title = app.lesson && app.waits && !app.paused ? app.lesson : null;
    const value = goal?.value === undefined ? "" : this.quantity(goal);
    // without a switch for it the sign names the key
    const { source, motor } = app.devices;
    const late = this.patience.feed(this.note || !goal ? null : `${goal.sign} ${value}`, dt);
    const { words, action } = spell(goal?.sign, source, motor !== null, app.settings.mode, late);
    const press = action ? app.settings.keys[action].map(keyName).join(" ") : "";
    const key = `${title?.id}${goal?.sign}${value}${press}${words}`;
    if (key === this.shown) return;
    this.shown = key;
    const pill = (sign: Icon, words: string, name = "") =>
      h(
        "div",
        { class: "pill", "aria-label": name || undefined },
        icon(sign),
        words && h("span", null, words),
        press && sign === goal?.sign && h("kbd", null, press),
      );
    this.goal.replaceChildren(
      ...(title ? [pill(title.sign, text.course[title.id].title)] : []),
      ...(goal ? [pill(goal.sign, `${words} ${value}`.trim(), `${text.signs[goal.sign]} ${value}`)] : []),
    );
  }
  private quantity({ value = 0, unit }: Goal): string {
    if (unit === "deg") return `${+value.toFixed(1)}°`;
    if (unit === "m" && this.app.settings.units === "imperial") return `${(value * 3.281).toFixed(0)} ft`;
    return `${Math.ceil(value)} ${unit}`;
  }

  /** After a flight or a lesson: what became of it, and the ring that fills until the next. */
  private showCard(): void {
    const { app } = this;
    this.card.hidden = !app.over || this.menu.open || app.paused;
    if (this.card.hidden) return;
    const done = app.progress?.done;
    const down = app.session.phase === "down";
    const r = app.last;
    const passed = done === "pass";
    const what = down && r ? (r.broken.length ? text.parts[r.broken[0]] : text.endings[r.ending]) : "";
    const lesson = done && (passed ? text.passed : app.progress?.miss !== "crash" && text.misses[app.progress!.miss!]);
    const ring = svg("svg", { viewBox: "0 0 52 52", class: "around" }, this.ring);
    this.card.classList.toggle("high", !down);
    this.card.replaceChildren(
      ...(down && r ? [plan(app.bird.bird, app.bird.shape, r.broken, Math.min(260, 0.4 * window.innerHeight))] : []),
      ...(what ? [h("p", null, what)] : []),
      ...(lesson ? [h("p", { class: passed ? "good" : "bad" }, icon(passed ? "tick" : "cross"), lesson)] : []),
      h(
        "div",
        null,
        passed && round("again", text.again, () => app.act("restart")),
        h(
          "span",
          { class: "holder" },
          round(passed ? "next" : "again", passed ? text.next : text.again, () => app.goOn()),
          app.settings.again > 0 && ring,
        ),
      ),
    );
  }
}
