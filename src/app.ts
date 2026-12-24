/** Holds it all together: settings, the flight that is going on, lesson, pictures and sound. */
import { birds, fields, picture, type BirdEntry, type FieldEntry } from "./data/library.ts";
import { Devices } from "./controls/devices.ts";
import type { Action } from "./controls/profile.ts";
import { conditions, type Conditions } from "./sim/conditions.ts";
import { LESSONS, type Goal, type Judge, type Lesson, type Progress } from "./sim/lessons.ts";
import { report, type Report } from "./sim/report.ts";
import { BOTTOM, TOP } from "./model/radio.ts";
import { REST, Session } from "./sim/session.ts";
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
/** A lesson that starts in the air waits for this much throttle, and then this long, s. */
const READY = 0.6;
const LOOK = 0.7;
/** The throttle was raised again. */
const RAISED = 0.3;
/** Full throttle for this long, s, throws the bird. */
const FULL = 1.2;
/** Throttle on the start page for a bird without a slow beat of its own. */
const SHOW = 0.3;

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
  /** how the last flight went, for the help */
  last: Report | null = null;
  page: "start" | "field" = "start";
  paused = false;
  swap = false;
  /** a panel is open: switches throw nothing */
  busy = false;
  /** the motor stays dead until it has been told once to be off: by its switch, or by the throttle at the bottom */
  armed = false;
  /** motor switch of those who have none: a key, or a button on the screen */
  off = false;
  /** seconds since the flight, or the lesson, was over */
  idle = 0;
  onMenu: () => void = () => undefined;
  private trim = { roll: 0, pitch: 0 };
  private seen = 0;
  private full = 0;
  private counted = false;
  /** the same since the flight was over: the next one may begin */
  private low = false;
  private hadSwitch = false;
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
  }

  async showField(): Promise<void> {
    const { field, photo } = this.field;
    this.view.setQuality(this.settings.quality);
    this.view.setField(field, photo ? await picture(photo) : null);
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
  /** From the start page to the field. */
  go(lesson: Lesson | null = null): void {
    this.page = "field";
    this.choose(lesson);
  }
  leave(): void {
    this.page = "start";
    this.choose(null);
  }

  /** Nothing more to come: the bird is down or the lesson decided. */
  get over(): boolean {
    return this.page === "field" && (this.session.phase === "down" || !!this.progress?.done);
  }
  /** Passed: the next lesson, after the last one free flight. Otherwise the same again. */
  goOn(): void {
    if (this.lesson && this.progress?.done === "pass") this.choose(LESSONS[LESSONS.indexOf(this.lesson) + 1] ?? null);
    else this.restart();
  }
  /** Not begun yet: in the hand, or waiting in the air. */
  get waits(): boolean {
    return this.page === "field" && (this.session.phase === "hand" || this.wait > 0);
  }
  /** The motor switch of the radio; null: there is none. */
  private get real(): boolean | null {
    return this.bird.bird.radio.switch ? this.devices.motor : null;
  }
  private get runs(): boolean {
    return this.armed && (this.real ?? !this.off);
  }
  /** A radio in hand that is not calibrated: that comes before the flight. */
  get asks(): boolean {
    return this.waits && !this.paused && !this.busy && this.devices.asks;
  }
  /** What the pilot has to do now. */
  get goal(): Goal | null {
    if (this.page === "start" || this.over) return null;
    const s = this.session;
    const { throttle } = s.command;
    if (!this.waits) {
      if (!this.bird.bird.radio.switch || s.dead) return this.progress?.goal ?? null;
      // off is for the grass only
      if (s.touch) return s.run ? { sign: "motorOff" } : null;
      return s.run ? (this.progress?.goal ?? null) : { sign: "motorOn" };
    }
    if (!this.armed) return { sign: this.devices.motor === null || this.wait > 0 ? "throttleDown" : "motorOff" };
    if (!s.run) return { sign: throttle > BOTTOM ? "throttleDown" : "motorOn" };
    if (this.wait > 0) return throttle < READY ? { sign: "throttleUp" } : null;
    return { sign: throttle < TOP ? "throttleUp" : "launch" };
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
      dies: l?.dies && l.dies[0] + Math.random() * (l.dies[1] - l.dies[0]),
      trees: (x, y, z) => inTrees(field, x, y, z),
    });
    this.judge = l?.judge() ?? null;
    this.progress = null;
    this.paused = false;
    this.seen = 0;
    this.full = 0;
    this.idle = 0;
    this.counted = this.reported = false;
    this.wait = l?.start ? LOOK : 0;
    this.armed = this.low;
    this.off = false;
    this.session.run = this.runs;
    this.low = false;
    this.devices.cut();
    this.view.jump();
  }

  act(a: Action): void {
    this.sound.wake();
    const step = (k: "roll" | "pitch", d: number) => {
      this.trim[k] = Math.max(-10, Math.min(10, this.trim[k] + d));
    };
    switch (a) {
      case "launch":
        if (this.busy) return;
        if (this.page === "start") this.go();
        else if (this.over) this.goOn();
        else if (this.session.run) this.session.launch();
        break;
      case "restart":
        if (this.page === "field" && !this.busy) this.restart();
        return;
      case "pause":
        if (this.page === "field") this.paused = !this.paused;
        break;
      case "zoom":
        return this.set({ zoom: ZOOMS[(ZOOMS.indexOf(this.settings.zoom) + 1) % ZOOMS.length] });
      case "swap":
        this.swap = !this.swap;
        break;
      case "cut":
        if (this.bird.bird.radio.switch) this.off = !this.off;
        else this.devices.cut();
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
  }

  get trimmed(): { roll: number; pitch: number } {
    return this.trim;
  }

  /** One picture: read the sticks, fly the time that passed, draw. */
  frame(dt: number): void {
    const s = this.session;
    const start = this.page === "start";
    const input = this.devices.read(dt);
    s.input(start ? { command: { ...REST, throttle: this.bird.bird.radio.throttle[0] ? 0 : SHOW } } : input);
    if (start) s.run = true;
    Object.assign(s.trim, this.trim);
    if (start) s.advance(dt);
    else if (!this.paused) this.fly(dt);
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
    // the bird above the sign, the grass below
    const at = start ? { bearing: 18, up: -6, across: 80 } : null;
    this.box = this.view.draw(this.session.flight, { ...look, at, inset: look.inset && !start }, dt);
    const quiet = start || this.paused || this.wait > 0 || s.phase === "down";
    this.sound.update(s.flight, c.volume, quiet);
  }
  /** The time that passed, in the hand, in the air or after it. */
  private fly(dt: number): void {
    const s = this.session;
    const { throttle } = s.command;
    // a real switch must have been off once, as the controller in the bird demands; in the air the stick will do
    const real = this.real;
    // another hand took over before the throw: what the last one did does not count
    if (this.waits && (real !== null) !== this.hadSwitch) this.armed = this.low = false;
    this.hadSwitch = real !== null;
    if (real === null ? throttle < BOTTOM : !real) this.armed = this.low = true;
    if (this.wait > 0 && throttle < BOTTOM) this.armed = true;
    s.run = this.runs;
    s.lost = this.devices.lost && s.phase === "air";
    // a radio without the switch: nothing to teach, the simulator does it
    if (s.touch && real === null && this.devices.source === "controller") this.off = true;
    if (this.over) {
      this.idle += dt;
      const { again } = this.settings;
      const now = real ?? throttle > RAISED;
      if ((this.low && now) || (again && this.idle > again)) return this.goOn();
    }
    if (this.wait > 0) {
      if (s.run && throttle >= READY) this.wait -= dt;
      return;
    }
    if (s.phase === "hand") {
      const { source } = this.devices;
      this.full = s.run && throttle >= TOP ? this.full + dt : 0;
      if (this.settings.autoThrow && this.full > FULL && (source === "controller" || source === "touch")) s.launch();
    }
    s.advance(dt);
    this.look();
  }
  box: ReturnType<View["draw"]> = null;
  /** seconds until a flight that starts in the air begins */
  wait = 0;

  private reported = false;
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
    if (!over) this.low = false;
    if (over && !this.reported) {
      this.reported = true;
      this.last = report(s);
    }
  }
}
