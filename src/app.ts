/** Holds it all together: settings, the flight that is going on, lesson, pictures and sound. */
import { birds, fields, picture, type BirdEntry, type FieldEntry } from "./data/library.ts";
import { Devices } from "./controls/devices.ts";
import type { Action } from "./controls/profile.ts";
import { conditions, type Conditions } from "./sim/conditions.ts";
import { LESSONS, type Judge, type Lesson, type Progress } from "./sim/lessons.ts";
import { Session } from "./sim/session.ts";
import { load, save, ZOOMS, type Settings, type Store } from "./settings/settings.ts";
import { Sound } from "./sound/sound.ts";
import { inTrees } from "./view/field.ts";
import { View } from "./view/view.ts";
import { guessWidth } from "./view/zoom.ts";

const store = (): Store | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
/** One click on the trim, degrees at the tail. */
const TRIM = 0.5;
const CALM = { speed: 0, from: 0, gusts: 0 };
/** A lesson that starts in the air waits this long, s, and for this much throttle. */
const READ = 1.5;
const READY = 0.6;

export class App {
  settings: Settings;
  readonly devices: Devices;
  readonly view: View;
  readonly sound = new Sound();
  session!: Session;
  now!: Conditions;
  lesson: Lesson | null = null;
  judge: Judge | null = null;
  progress: Progress | null = null;
  paused = false;
  swap = false;
  /** told whenever something changed that the panels show */
  onChange: () => void = () => undefined;
  onMenu: () => void = () => undefined;
  private trim = { roll: 0, pitch: 0 };
  private seen = 0;
  private full = 0;
  private counted = false;
  private seed = Math.floor(Math.random() * 1e9);

  constructor(canvas: HTMLCanvasElement) {
    this.settings = load(store());
    this.view = new View(canvas);
    this.view.setQuality(this.settings.quality);
    this.devices = new Devices(
      () => this.settings,
      (a) => this.act(a),
    );
  }

  get bird(): BirdEntry {
    return birds.get(this.settings.bird) ?? [...birds.values()][0];
  }
  get field(): FieldEntry {
    return fields.get(this.settings.field) ?? [...fields.values()][0];
  }

  /** Changes a setting and keeps it. */
  set(change: Partial<Settings>): void {
    Object.assign(this.settings, change);
    this.keep();
  }
  keep(): void {
    save(store(), this.settings);
    this.onChange();
  }

  async showField(): Promise<void> {
    const { field, photo } = this.field;
    this.view.setQuality(this.settings.quality);
    try {
      this.view.setField(field, photo ? await picture(photo) : null);
    } finally {
      this.onChange();
    }
  }
  showBird(): void {
    const { bird, shape } = this.bird;
    this.view.setBird(bird, shape);
    this.trim = { roll: 0, pitch: 0 };
  }

  /** Another random bird, another wind. */
  shuffle(): void {
    this.seed = Math.floor(Math.random() * 1e9);
  }
  choose(lesson: Lesson | null): void {
    this.lesson = lesson;
    this.trim = { roll: 0, pitch: 0 };
    this.restart();
  }
  next(): void {
    const i = this.lesson ? LESSONS.indexOf(this.lesson) : -1;
    this.choose(LESSONS[(i + 1) % LESSONS.length]);
  }

  restart(): void {
    const s = this.settings;
    const { bird } = this.bird;
    const l = this.lesson;
    this.now = conditions(bird, s.set, this.seed, l?.faults);
    const field = this.field.field;
    this.session = new Session(bird, {
      conditions: this.now,
      wind: { ...(l ? (l.wind ?? CALM) : s.wind), seed: this.seed },
      soc: s.pack,
      start: l?.start,
      trees: (x, y, z) => inTrees(field, x, y, z),
    });
    this.judge = l?.judge() ?? null;
    this.progress = null;
    this.paused = false;
    this.seen = 0;
    this.full = 0;
    this.counted = false;
    this.wait = l?.start ? READ : 0;
    if (!l?.start) this.devices.cut();
    this.view.jump();
    this.onChange();
  }

  act(a: Action): void {
    this.sound.wake();
    const step = (k: "roll" | "pitch", d: number) => {
      this.trim[k] = Math.max(-10, Math.min(10, this.trim[k] + d));
      this.onChange();
    };
    switch (a) {
      case "launch":
        if (this.session.phase === "down") this.restart();
        else this.session.launch();
        break;
      case "restart":
        return this.restart();
      case "pause":
        this.paused = !this.paused;
        break;
      case "zoom": {
        const i = ZOOMS.findIndex(([z]) => z === this.settings.zoom);
        this.set({ zoom: ZOOMS[(i + 1) % ZOOMS.length][0] });
        break;
      }
      case "swap":
        this.swap = !this.swap;
        break;
      case "cut":
        this.devices.cut();
        break;
      case "trimLeft":
        return step("roll", -TRIM);
      case "trimRight":
        return step("roll", TRIM);
      case "trimUp":
        return step("pitch", TRIM);
      case "trimDown":
        return step("pitch", -TRIM);
      case "menu":
        return this.onMenu();
    }
    this.onChange();
  }

  get trimmed(): { roll: number; pitch: number } {
    return this.trim;
  }

  /** One picture: read the sticks, fly the time that passed, draw. */
  frame(dt: number): void {
    const s = this.session;
    const input = this.devices.read(dt);
    s.input(input);
    Object.assign(s.trim, this.trim);
    if (this.wait > 0) {
      this.wait -= dt;
      if (s.command.throttle < READY) this.wait = Math.max(this.wait, 0.01);
    } else if (!this.paused) {
      if (s.phase === "hand") {
        const hand = this.devices.source === "controller" || this.devices.source === "touch";
        this.full = s.command.throttle > 0.95 ? this.full + dt : 0;
        if (this.settings.autoThrow && hand && this.full > 1.2) s.launch();
      }
      s.advance(dt);
      this.look();
    }
    const c = this.settings;
    const wide = window.innerWidth;
    const width = c.screen.width
      ? (c.screen.width / 100) * Math.min(1, wide / Math.max(screen.width, 1))
      : guessWidth(wide, Math.max(screen.width, wide), matchMedia("(pointer: coarse)").matches);
    const look = {
      zoom: c.zoom,
      inset: c.inset,
      swap: this.swap,
      screen: { width, distance: c.screen.distance / 100 },
    };
    this.box = this.view.draw(s.flight, look, dt);
    this.sound.update(s.flight, c.volume, this.paused || this.wait > 0 || s.phase === "down");
  }
  box: ReturnType<View["draw"]> = null;
  /** seconds until a flight that starts in the air begins */
  wait = 0;

  /** Lets the judge see what is new. */
  private look(): void {
    const s = this.session;
    const over = s.phase === "down";
    if (this.judge && !this.progress?.done && s.trail.length > this.seen) {
      this.seen = s.trail.length;
      this.progress = this.judge.look(s, s.trail[s.trail.length - 1]);
    }
    if (this.lesson && this.progress?.done && !this.counted) {
      this.counted = true;
      const l = (this.settings.lessons[this.lesson.id] ??= { tries: 0, passes: 0 });
      l.tries++;
      if (this.progress.done === "pass") l.passes++;
      this.keep();
    }
    if (over && !this.counted) {
      this.counted = true;
      this.onChange();
    }
  }
}
