/** The menu: one plain panel with a few pages. */
import type { App } from "../app.ts";
import { addBird, addField, birds, drop, fields, loadOwn, picture } from "../data/library.ts";
import { Calibrator, SAY } from "../controls/calibrate.ts";
import { Devices, type PadState } from "../controls/devices.ts";
import { KEY_STICKS, type KeyStick } from "../controls/keyboard.ts";
import {
  ACTIONS,
  axisMap,
  isOn,
  shape,
  shapeThrottle,
  STICK_NAME,
  STICKS,
  type Action,
  type Mode,
  type Profile,
  type Raw,
  type Stick,
  type Switch,
} from "../controls/profile.ts";
import { LESSONS } from "../sim/lessons.ts";
import { defaults, readSettings, ZOOMS, type Device, type Quality } from "../settings/settings.ts";
import { FIELD_FORMAT, FIELD_VERSION, skyline, type Field, type Tree } from "../view/field.ts";
import { button, check, choice, h, nodes, pick, row, saveFile, slider } from "./dom.ts";

type Page = "Lessons" | "Bird" | "Field" | "Controls" | "Settings" | "Help";
const PAGES: Page[] = ["Lessons", "Bird", "Field", "Controls", "Settings", "Help"];

const keyName = (code: string) =>
  code
    .replace(/^Key|^Digit/, "")
    .replace(/^Arrow(.*)/, "$1 arrow")
    .replace(/^Numpad/, "Pad ");

export class Menu {
  readonly root = h("div", { class: "panel menu", hidden: true });
  private readonly app: App;
  private readonly body = h("section");
  private page: Page = "Lessons";
  private error = "";
  /** drawn again in every frame while the page is open */
  private live: (() => void) | null = null;
  private stop: (() => void) | null = null;

  constructor(app: App) {
    this.app = app;
    this.root.style.display = "none";
  }

  get open(): boolean {
    return this.root.style.display !== "none";
  }
  toggle(page?: Page): void {
    if (this.open && (!page || page === this.page)) return this.close();
    this.page = page ?? this.page;
    this.root.style.display = "";
    this.app.paused = this.app.session.phase === "air";
    this.show();
  }
  close(): void {
    this.leave();
    this.root.style.display = "none";
    this.app.paused = false;
  }
  frame(): void {
    if (this.open) this.live?.();
  }
  private leave(): void {
    this.stop?.();
    this.stop = null;
    this.live = null;
    this.app.devices.listening = false;
    this.app.view.fixed = null;
  }

  private show(): void {
    this.leave();
    const nav = h(
      "nav",
      null,
      PAGES.map((p) => {
        const b = button(p, () => {
          this.page = p;
          this.error = "";
          this.show();
        });
        if (p === this.page) b.className = "now";
        return b;
      }),
      h("button", { type: "button", class: "close", onclick: () => this.close() }, "Close"),
    );
    const at = this.body.scrollTop;
    this.body.replaceChildren(...this.fill());
    if (this.error) this.body.prepend(h("p", { class: "bad", role: "alert" }, this.error));
    this.root.replaceChildren(nav, this.body);
    this.body.scrollTop = at;
  }

  private fill(): (Node | string)[] {
    switch (this.page) {
      case "Lessons":
        return this.lessons();
      case "Bird":
        return this.birds();
      case "Field":
        return this.fields();
      case "Controls":
        return this.controls();
      case "Settings":
        return this.settings();
      case "Help":
        return this.help();
    }
  }

  /** Runs something that may fail and says so in the panel. */
  private async attempt(f: () => Promise<void> | void): Promise<void> {
    this.error = "";
    try {
      await f();
    } catch (e) {
      this.error = e instanceof SyntaxError ? "This file is not JSON." : e instanceof Error ? e.message : String(e);
    }
    this.show();
  }

  // ---- lessons
  private lessons(): Node[] {
    const { app } = this;
    const go = (l: (typeof LESSONS)[number] | null) => {
      app.choose(l);
      this.close();
    };
    return [
      row(
        "Fly freely",
        button("Fly", () => go(null)),
      ),
      h(
        "table",
        null,
        LESSONS.map((l, i) => {
          const r = app.settings.lessons[l.id];
          return h(
            "tr",
            null,
            h("td", null, `${i + 1}`),
            h("td", null, l.title, h("br"), h("small", null, l.goal)),
            h("td", { class: r?.passes ? "good" : "" }, r ? `${r.passes} of ${r.tries}` : ""),
            h(
              "td",
              null,
              button("Fly", () => go(l)),
            ),
          );
        }),
      ),
    ];
  }

  // ---- bird
  private birds(): Node[] {
    const { app } = this;
    const s = app.settings;
    const { bird, own } = app.bird;
    const changed = () => {
      app.showBird();
      app.restart();
      this.show();
    };
    const sets: [string, string][] = Object.entries(bird.sets).map(([k, c]) => [k, c.label ?? k]);
    if (sets.length > 1) sets.push(["random", "Random, with small building faults"]);
    return [
      row(
        "Bird",
        choice(
          bird.id,
          [...birds.values()].map((b) => [b.bird.id, b.bird.name] as const),
          (id) => {
            app.set({ bird: id, set: "middle" });
            changed();
          },
        ),
        own &&
          button("Remove", () => {
            void drop("birds", bird.id).then(() => {
              app.set({ bird: defaults().bird });
              changed();
            });
          }),
      ),
      row(
        "Unknowns",
        choice(s.set in bird.sets || s.set === "random" ? s.set : sets[0][0], sets, (set) => {
          app.set({ set });
          app.shuffle();
          app.restart();
          this.show();
        }),
        s.set === "random" && button("Another", () => app.shuffle()),
      ),
      row(
        "Battery at the start",
        slider(
          s.pack * 100,
          5,
          100,
          5,
          (v) => `${v} %`,
          (v) => app.set({ pack: v / 100 }),
        ),
      ),
      h("p", null, bird.about ?? ""),
      h(
        "p",
        null,
        `Span ${bird.span.toFixed(2)} m, ${(bird.mass * 1000).toFixed(0)} g, breaks above ${bird.breaks.toFixed(1)} m/s. ` +
          (bird.fit ? "Wing fitted to flights of a slow solver." : "Wing not fitted: thin-wing theory."),
      ),
      row(
        "Bird files",
        button("Add", () =>
          pick(".json", (f) => {
            void this.attempt(async () => {
              const b = await addBird(JSON.parse(await f.text()));
              app.set({ bird: b.id, set: "middle" });
              app.showBird();
              app.restart();
            });
          }),
        ),
        button("Save", () => saveFile(`${bird.id}.json`, JSON.stringify(bird, null, 2))),
      ),
    ];
  }

  // ---- field and wind
  private fields(): (Node | string)[] {
    const { app } = this;
    const s = app.settings;
    const { field, own, photo } = app.field;
    const use = async (id: string) => {
      app.set({ field: id });
      await app.showField();
      app.restart();
    };
    const wind = (k: "speed" | "from" | "gusts", v: number) => app.set({ wind: { ...s.wind, [k]: v } });
    const speed = s.units === "metric" ? (v: number) => `${v} m/s` : (v: number) => `${(v * 2.237).toFixed(0)} mph`;
    const side = (v: number) =>
      v === 0 ? "ahead" : Math.abs(v) === 180 ? "behind" : `${Math.abs(v)} deg ${v > 0 ? "right" : "left"}`;
    return nodes(
      row(
        "Field",
        choice(
          field.id,
          [...fields.values()].map((f) => [f.field.id, f.field.name] as const),
          (id) => void this.attempt(() => use(id)),
        ),
        button("Set up", () => this.setUp({ ...field, trees: field.trees.map((t) => [...t] as Tree) }, photo, own)),
        own &&
          button(
            "Remove",
            () =>
              void this.attempt(async () => {
                await drop("fields", field.id);
                await use(defaults().field);
              }),
          ),
      ),
      row(
        "Your own photo",
        button("Add photo", () =>
          pick("image/jpeg,image/png,image/webp", (f) => {
            void this.attempt(async () => {
              const i = await picture(f);
              if (Math.abs(i.naturalWidth / i.naturalHeight - 2) > 0.02)
                throw new Error(
                  `This photo is ${i.naturalWidth} x ${i.naturalHeight}. It must show 360 x 180 degrees and be twice as wide as high.`,
                );
              const name = f.name.replace(/\.[^.]*$/, "");
              const fresh: Field = {
                format: FIELD_FORMAT,
                version: FIELD_VERSION,
                id: `own-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
                name,
                horizon: 0.5,
                ahead: 0.5,
                eyes: 1.7,
                sun: [150, 35],
                clear: 0.7,
                trees: [],
              };
              await addField(fresh, f);
              await use(fresh.id);
              setTimeout(() => this.setUp(fresh, f, true));
            });
          }),
        ),
      ),
      h("h2", null, "Wind"),
      row(
        "Speed at 10 m",
        slider(s.wind.speed, 0, 8, 0.5, speed, (v) => wind("speed", v)),
      ),
      row(
        "Comes from",
        slider(s.wind.from, -180, 180, 15, side, (v) => wind("from", v)),
      ),
      row(
        "Gusts",
        slider(
          s.wind.gusts * 100,
          0,
          60,
          5,
          (v) => `${v} %`,
          (v) => wind("gusts", v / 100),
        ),
      ),
      h(
        "p",
        null,
        "Counts from the next start, in free flight. Lessons bring their own. Gusts: 20 % over open grass, 30 to 40 % behind trees.",
      ),
      field.source && h("p", null, "Photo: ", field.source, field.licence ? `, ${field.licence}` : ""),
    );
  }

  /** Horizon, ahead, sun and trees of a photo. */
  private setUp(f: Field, photo: string | Blob | null, own: boolean): void {
    this.leave();
    const { app } = this;
    const { view } = app;
    let look = 0;
    const near = f.trees.length ? Math.round(f.trees.reduce((s, t) => s + t[1], 0) / f.trees.length) : 80;
    let away = near;
    const put = () => {
      view.fixed = { bearing: look, up: 0, across: 60 };
      view.setPlaces(f);
    };
    const line = h("div", {
      style: "position:fixed;left:0;right:0;top:50%;height:1px;background:#f00;pointer-events:none",
    });
    document.getElementById("ui")!.append(line);
    this.stop = () => {
      line.remove();
      view.setPlaces(app.field.field);
    };
    const deg = (v: number) => `${+v.toFixed(1)} deg`;
    const note = h("span");
    const page = [
      h("p", null, "The red line is your eye height. Move the horizon until far ground meets it."),
      row(
        "Look to",
        slider(0, -180, 180, 5, deg, (v) => {
          look = v;
          put();
        }),
      ),
      row(
        "Horizon",
        slider(
          f.horizon * 100,
          40,
          60,
          0.05,
          (v) => `${v.toFixed(2)} %`,
          (v) => {
            f.horizon = v / 100;
            put();
          },
        ),
      ),
      row(
        "Ahead",
        slider(f.ahead * 360, 0, 360, 1, deg, (v) => {
          f.ahead = v / 360;
          put();
        }),
      ),
      row(
        "Camera above ground",
        slider(
          f.eyes,
          0.5,
          5,
          0.05,
          (v) => `${v.toFixed(2)} m`,
          (v) => {
            f.eyes = v;
            put();
          },
        ),
      ),
      row(
        "Sun, right of ahead",
        slider(f.sun[0], -180, 180, 1, deg, (v) => {
          f.sun = [v, f.sun[1]];
          put();
        }),
      ),
      row(
        "Sun, height",
        slider(f.sun[1], 0, 90, 1, deg, (v) => {
          f.sun = [f.sun[0], v];
          put();
        }),
      ),
      row(
        "Sunlight",
        slider(
          f.clear * 100,
          0,
          100,
          5,
          (v) => `${v} %`,
          (v) => {
            f.clear = v / 100;
            put();
          },
        ),
      ),
      row(
        "Trees stand at",
        slider(
          near,
          10,
          300,
          5,
          (v) => `${v} m`,
          (v) => {
            f.trees = f.trees.map(([b, , up]) => [b, v, up]);
            away = v;
            put();
          },
        ),
        photo !== null &&
          button("Find the tree line", () => {
            void picture(photo).then((i) => {
              const c = document.createElement("canvas");
              c.width = 1024;
              c.height = 512;
              const x = c.getContext("2d", { willReadFrequently: true })!;
              x.drawImage(i, 0, 0, 1024, 512);
              const top = skyline(x.getImageData(0, 0, 1024, 512).data, 1024, 512, f.horizon, f.ahead, 60);
              f.trees = top.map((up, k): Tree => [k * 6 > 180 ? k * 6 - 360 : k * 6, away, Math.round(up * 10) / 10]);
              f.trees.sort((a, b) => a[0] - b[0]);
              note.textContent = `Highest: ${Math.max(...top).toFixed(0)} deg`;
              put();
            });
          }),
        note,
      ),
      row(
        "",
        button("Save", () => {
          void this.attempt(async () => {
            const copy = own ? f : { ...f, id: `own-${f.id}`, name: `${f.name} (changed)` };
            const blob = typeof photo === "string" ? await (await fetch(photo)).blob() : photo;
            await addField(copy, blob);
            app.set({ field: copy.id });
            await app.showField();
            app.restart();
          });
        }),
        button("Save as file", () => saveFile("field.json", JSON.stringify(f, null, 2))),
        button("Cancel", () => this.show()),
      ),
    ];
    this.body.replaceChildren(...page);
    put();
  }

  // ---- controls
  private controls(): Node[] {
    const { app } = this;
    const s = app.settings;
    const pads = Devices.list();
    const known = pads.map((p) => p.id).join("|");
    const pad = app.devices.pad ?? pads[0] ?? null;
    const state = h("p");
    const live: (() => void)[] = [];
    this.live = () => {
      // a controller was plugged in or pulled out
      if (
        Devices.list()
          .map((p) => p.id)
          .join("|") !== known
      )
        return this.show();
      live.forEach((f) => f());
    };
    const out: Node[] = [
      row(
        "Fly with",
        choice<Device>(
          s.device,
          [
            ["auto", "Whatever moves"],
            ["controller", "Radio or game controller"],
            ["keyboard", "Keyboard"],
            ["mouse", "Mouse"],
            ["touch", "Touch sticks"],
          ],
          (device) => {
            app.set({ device });
            this.show();
          },
        ),
      ),
      row(
        "Stick mode",
        choice<Mode>(
          s.mode,
          [
            [1, "Mode 1"],
            [2, "Mode 2: throttle left"],
            [3, "Mode 3"],
            [4, "Mode 4"],
          ],
          (mode) => {
            app.set({ mode });
            this.show();
          },
        ),
        h("small", null, "for game controllers and touch"),
      ),
      h("h2", null, "Radio or game controller"),
      state,
    ];
    if (!pad) {
      state.append("None seen. Plug it in, switch it on, then move a stick or press a button.");
      if (!navigator.getGamepads || !window.isSecureContext)
        state.append(" This page may not read controllers: open it over https, from localhost or as the offline file.");
      return [...out, ...this.keys()];
    }
    const p = app.devices.profile(pad);
    const keep = (change: Partial<Profile> = {}) => {
      Object.assign(p, change);
      s.profiles[pad.id] = p;
      app.keep();
    };
    const again = (change: Partial<Profile> = {}) => {
      keep(change);
      this.show();
    };
    const raw = (): Raw => Devices.list().find((q) => q.id === pad.id && q.index === pad.index)?.raw ?? pad.raw;
    state.append(
      h("span", { class: "good" }, "Connected: "),
      `${pad.id}. ${pad.raw.axes.length} axes, ${pad.raw.buttons.length} buttons. `,
      p.calibrated ? "" : h("span", { class: "bad" }, "Not calibrated yet."),
    );
    const bars = pad.raw.axes.map((_, i) => {
      const dot = h("i");
      live.push(() => (dot.style.left = `${50 + 50 * Math.max(-1, Math.min(1, raw().axes[i] ?? 0))}%`));
      return h("span", null, `${i} `, h("span", { class: "axis" }, dot), " ");
    });
    out.push(
      row("Axes", bars),
      row(
        "",
        button("Calibrate", () => this.calibrate(pad, p, raw)),
        s.profiles[pad.id] &&
          button("Forget", () => {
            s.profiles = Object.fromEntries(Object.entries(s.profiles).filter(([k]) => k !== pad.id));
            app.keep();
            this.show();
          }),
      ),
      row(
        "Tail is mixed in",
        choice(
          p.mixing,
          [
            ["simulator", "the simulator"],
            ["radio", "the radio"],
          ],
          (mixing) => {
            if (mixing === "radio" && !p.tail) p.tail = { right: axisMap(0), left: axisMap(1) };
            if (mixing === "simulator") {
              p.sticks.roll ??= axisMap(0);
              p.sticks.pitch ??= axisMap(1, true);
            }
            again({ mixing });
          },
        ),
      ),
      row(
        "Throttle stick",
        choice(
          p.throttle,
          [
            ["stays", "stays where it is left"],
            ["springs", "springs back: moves the throttle"],
          ],
          (throttle) => keep({ throttle }),
        ),
      ),
    );

    // sticks
    const head = ["", "Axis", "", "Reverse", "Dead zone", "Expo", "Rate"].map((t) => h("th", null, t));
    const rows: Node[] = [h("tr", null, head)];
    const line = (
      name: string,
      map: () => ReturnType<typeof axisMap> | undefined,
      put: (m: ReturnType<typeof axisMap>) => void,
      throttle: boolean,
    ) => {
      const m = map();
      const dot = h("i");
      live.push(() => {
        const q = map();
        const v = q ? (throttle ? shapeThrottle(q, raw().axes[q.axis]) * 2 - 1 : shape(q, raw().axes[q.axis])) : 0;
        dot.style.left = `${50 + 50 * v}%`;
      });
      const percent = (k: "dead" | "expo" | "rate", lo: number, hi: number) =>
        m && !throttle
          ? h(
              "td",
              null,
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
            )
          : h("td");
      rows.push(
        h(
          "tr",
          null,
          h("td", null, name),
          h(
            "td",
            null,
            m ? String(m.axis) : "-",
            " ",
            button("Assign", () => this.assign(raw, put), "Then move the stick"),
          ),
          h("td", null, h("span", { class: "axis", style: "width:70px" }, dot)),
          h(
            "td",
            null,
            m &&
              check(m.reverse, (reverse) => {
                m.reverse = reverse;
                keep();
              }),
          ),
          percent("dead", 0, 20),
          percent("expo", 0, 100),
          percent("rate", 20, 100),
        ),
      );
    };
    const mixed = p.mixing === "radio" && p.tail;
    if (mixed) {
      const t = p.tail!;
      line(
        "Right tail half",
        () => t.right,
        (m) => (t.right = m),
        false,
      );
      line(
        "Left tail half",
        () => t.left,
        (m) => (t.left = m),
        false,
      );
    }
    for (const k of STICKS as Stick[]) {
      if (mixed && k !== "throttle") continue;
      line(
        STICK_NAME[k],
        () => p.sticks[k],
        (m) => (p.sticks[k] = m),
        k === "throttle",
      );
    }
    out.push(h("table", null, rows), h("h2", null, "Buttons and switches"));
    const list = ACTIONS.map(([a, name]) => {
      const lamp = h("span");
      live.push(() => (lamp.textContent = isOn(p.switches[a], raw()) ? "on" : ""));
      const w = p.switches[a];
      const text = !w ? "-" : "button" in w ? `button ${w.button}` : `axis ${w.axis}`;
      return h(
        "tr",
        null,
        h("td", null, name),
        h("td", null, text),
        h(
          "td",
          null,
          button("Assign", () => this.assignSwitch(raw, p, a, again), "Then press the button or move the switch"),
          " ",
          w &&
            button("Clear", () => {
              p.switches = Object.fromEntries(Object.entries(p.switches).filter(([k]) => k !== a));
              again();
            }),
        ),
        h("td", null, lamp),
      );
    });
    out.push(h("table", null, list));
    return [...out, ...this.keys()];
  }

  /** Waits for the axis that moves most. */
  private assign(raw: () => Raw, put: (m: ReturnType<typeof axisMap>) => void): void {
    const from = raw().axes;
    this.app.devices.listening = true;
    const say = h("p", { class: "bad" }, "Move the stick to the right, up, or (nose) toward you.");
    this.body.prepend(say);
    this.live = () => {
      const now = raw().axes;
      let best = 0;
      now.forEach((v, i) => {
        if (Math.abs(v - from[i]) > Math.abs(now[best] - from[best])) best = i;
      });
      const by = now[best] - from[best];
      if (Math.abs(by) < 0.5) return;
      put(axisMap(best, by < 0));
      this.app.keep();
      this.show();
    };
    this.stop = () => say.remove();
  }
  private assignSwitch(raw: () => Raw, p: Profile, a: Action, done: () => void): void {
    const from = raw();
    this.app.devices.listening = true;
    this.body.prepend(h("p", { class: "bad" }, "Press the button or move the switch."));
    this.body.scrollTop = 0;
    this.live = () => {
      const now = raw();
      const b = now.buttons.findIndex((v, i) => v > 0.5 && (from.buttons[i] ?? 0) < 0.5);
      const x = now.axes.findIndex((v, i) => Math.abs(v - (from.axes[i] ?? 0)) > 0.6);
      if (b < 0 && x < 0) return;
      const w: Switch = b >= 0 ? { button: b } : { axis: x, above: (now.axes[x] + (from.axes[x] ?? 0)) / 2 || 0.01 };
      p.switches[a] = w;
      done();
    };
  }

  private calibrate(pad: PadState, p: Profile, raw: () => Raw): void {
    this.leave();
    const c = new Calibrator(p);
    this.app.devices.listening = true;
    const say = h("p", { style: "font-size:16px" });
    const problem = h("p", { class: "bad" });
    const bars = pad.raw.axes.map((_, i) => {
      const dot = h("i");
      return { dot, row: row(`Axis ${i}`, h("span", { class: "axis", style: "width:260px" }, dot)) };
    });
    const next = button("Next", () => c.next());
    let last = performance.now();
    this.live = () => {
      const now = performance.now();
      const r = raw();
      c.feed(r, Math.min(0.1, (now - last) / 1000));
      last = now;
      say.textContent = SAY[c.step];
      problem.textContent = c.problem;
      next.textContent = c.step === "yaw" ? "Skip" : "Next";
      next.style.display = ["rest", "ends", "yaw"].includes(c.step) ? "" : "none";
      c.bar(r).forEach((v, i) => bars[i] && (bars[i].dot.style.left = `${100 * v}%`));
      if (c.step !== "done") return;
      const s = this.app.settings;
      const made = c.result();
      s.profiles[pad.id] = made;
      this.app.keep();
      this.error = "";
      this.show();
      this.body.prepend(
        h(
          "p",
          { class: "good" },
          made.mixing === "radio"
            ? "Calibrated. The radio mixes the tail itself; the simulator leaves its signals alone."
            : "Calibrated.",
        ),
      );
    };
    this.body.replaceChildren(
      say,
      problem,
      ...bars.map((b) => b.row),
      row(
        "",
        next,
        button("Cancel", () => this.show()),
      ),
    );
  }

  private keys(): Node[] {
    const { app } = this;
    const s = app.settings;
    const list: [Action | KeyStick, string][] = [...KEY_STICKS, ...ACTIONS];
    return [
      h("h2", null, "Keyboard"),
      row(
        "Most stick a key gives",
        slider(
          s.keyStick * 100,
          20,
          100,
          5,
          (v) => `${v} %`,
          (v) => app.set({ keyStick: v / 100 }),
        ),
      ),
      h(
        "table",
        null,
        list.map(([k, name]) => {
          const change = button(s.keys[k].map(keyName).join(", ") || "-", () => {
            change.textContent = "Press a key";
            app.devices.listening = true;
            const on = (e: KeyboardEvent) => {
              e.preventDefault();
              e.stopPropagation();
              this.stop?.();
              if (e.code !== "Escape" || k === "menu") {
                for (const q of Object.keys(s.keys) as (Action | KeyStick)[])
                  s.keys[q] = s.keys[q].filter((c) => c !== e.code);
                s.keys[k] = [e.code];
              }
              app.keep();
              this.show();
            };
            window.addEventListener("keydown", on, true);
            this.stop = () => window.removeEventListener("keydown", on, true);
          });
          return h("tr", null, h("td", null, name), h("td", null, change));
        }),
      ),
    ];
  }

  // ---- settings
  private settings(): Node[] {
    const { app } = this;
    const s = app.settings;
    return [
      row(
        "Zoom",
        choice(s.zoom, ZOOMS, (zoom) => app.set({ zoom })),
        h("small", null, "eye: as much detail as you would see on the field"),
      ),
      row(
        "Small second view",
        check(s.inset, (inset) => app.set({ inset })),
      ),
      row(
        "Screen width",
        slider(
          s.screen.width,
          0,
          150,
          1,
          (v) => (v ? `${v} cm` : "guessed"),
          (width) => app.set({ screen: { ...s.screen, width } }),
        ),
      ),
      row(
        "Eyes to screen",
        slider(
          s.screen.distance,
          20,
          300,
          5,
          (v) => `${v} cm`,
          (distance) => app.set({ screen: { ...s.screen, distance } }),
        ),
      ),
      row(
        "Height, distance, speed",
        check(s.show.numbers, (numbers) => app.set({ show: { ...s.show, numbers } })),
      ),
      row(
        "Sticks",
        check(s.show.sticks, (sticks) => app.set({ show: { ...s.show, sticks } })),
      ),
      row(
        "Units",
        choice(
          s.units,
          [
            ["metric", "Metric"],
            ["imperial", "Imperial"],
          ],
          (units) => app.set({ units }),
        ),
      ),
      row(
        "Picture",
        choice<Quality>(
          s.quality,
          [
            ["low", "Fast"],
            ["medium", "Medium"],
            ["high", "Best"],
          ],
          (quality) => {
            app.set({ quality });
            void this.attempt(() => app.showField());
          },
        ),
      ),
      row(
        "Sound",
        slider(
          s.volume * 100,
          0,
          100,
          5,
          (v) => `${v} %`,
          (v) => app.set({ volume: v / 100 }),
        ),
      ),
      row(
        "Throw by full throttle",
        check(s.autoThrow, (autoThrow) => app.set({ autoThrow })),
        h("small", null, "radio and touch: after one second"),
      ),
      h("h2", null, "All settings"),
      row(
        "File",
        button("Save", () => saveFile("ornithopter-settings.json", JSON.stringify(s, null, 2))),
        button("Open", () =>
          pick(".json", (f) => {
            void this.attempt(async () => {
              Object.assign(s, readSettings(JSON.parse(await f.text())));
              app.keep();
              app.showBird();
              await app.showField();
              app.restart();
            });
          }),
        ),
        button("Reset", () => {
          void this.attempt(async () => {
            Object.assign(s, defaults());
            app.keep();
            await loadOwn();
            app.showBird();
            await app.showField();
            app.restart();
          });
        }),
      ),
    ];
  }

  // ---- help
  private help(): Node[] {
    const k = this.app.settings.keys;
    const say = (...list: (Action | KeyStick)[]) => list.flatMap((a) => k[a].map(keyName)).join(", ");
    const lines: [string, string][] = [
      ["Throttle", say("more", "less")],
      ["Turn", say("rollLeft", "rollRight")],
      ["Nose up, down", say("noseUp", "noseDown")],
      ["Throw, again", say("launch", "restart")],
      ["Trim", say("trimLeft", "trimRight", "trimUp", "trimDown")],
      ["Zoom, swap views", say("zoom", "swap")],
      ["Pause, menu", say("pause", "menu")],
    ];
    return [
      h("p", null, "Full throttle, throw, wings level. Small movements. Coming toward you: stick to the low wing."),
      h(
        "table",
        null,
        lines.map(([a, b]) => h("tr", null, h("td", null, a), h("td", null, b))),
      ),
      h("h2", null, "Radio"),
      h(
        "p",
        null,
        "Plug in the USB cable, switch the radio on, Controls, move a stick: a bar must move. Then Calibrate.",
      ),
      h("p", null, "Ornithopter Flight Simulator, GPL-3.0. Uses three.js, MIT."),
    ];
  }
}
