/** One panel with a few pages, chosen by signs. */
import type { App } from "../app.ts";
import { KEY_STICKS } from "../controls/keyboard.ts";
import { text } from "../text/index.ts";
import { h, round } from "./dom.ts";
import type { Icon } from "./icons.ts";
import { birdPage } from "./pages/bird.ts";
import { calibrate, controlsPage, radioState } from "./pages/controls.ts";
import { fieldPage } from "./pages/field.ts";
import { helpPage } from "./pages/help.ts";
import { lessonsPage } from "./pages/lessons.ts";
import { settingsPage } from "./pages/settings.ts";
import { viewPage } from "./pages/view.ts";

export type Page = "lessons" | "bird" | "field" | "view" | "controls" | "settings" | "help";
const PAGES: Record<Page, [Icon, (m: Menu) => Node[]]> = {
  lessons: ["flag", lessonsPage],
  bird: ["bird", birdPage],
  field: ["field", fieldPage],
  view: ["eye", viewPage],
  controls: ["radio", controlsPage],
  settings: ["gear", settingsPage],
  help: ["help", helpPage],
};

export class Menu {
  readonly app: App;
  readonly root = h("div", { class: "panel menu", hidden: true });
  readonly body = h("section");
  /** drawn again in every frame while the page is open */
  live: (() => void) | null = null;
  /** when the page is left */
  stop: (() => void) | null = null;
  private page: Page = "lessons";
  private error = "";
  /** it opened by itself before a flight: closed, the flight goes on */
  private asked = false;

  constructor(app: App) {
    this.app = app;
  }

  get open(): boolean {
    return !this.root.hidden;
  }
  toggle(page: Page): void {
    if (this.open && page === this.page) return this.close();
    this.page = page;
    this.error = "";
    this.root.hidden = false;
    this.app.busy = true;
    if (this.app.page === "field") this.app.paused = true;
    this.show();
  }
  /** The radio's page; straight to the calibration when that is what is missing. */
  radio(): void {
    this.toggle("controls");
    const { pad } = this.app.devices;
    const state = this.open && pad && radioState(this.app, pad);
    if (state === "off" || state === "half") calibrate(this, pad!, () => this.close(), state === "half");
  }
  /** Before the flight, with an unknown radio in hand. Closed, or with a key of the keyboard, it flies without it. */
  private ask(): void {
    const { devices, settings } = this.app;
    const { pad } = devices;
    if (!pad) return;
    this.toggle("controls");
    this.asked = true;
    calibrate(this, pad, () => this.close());
    const fly = [...KEY_STICKS, "launch" as const].flatMap((k) => settings.keys[k]);
    const key = (e: KeyboardEvent) => {
      if (e.code === "Escape") e.stopImmediatePropagation();
      else if (!fly.includes(e.code)) return;
      this.close();
    };
    window.addEventListener("keydown", key, true);
    const stop = this.stop;
    this.stop = () => {
      stop?.();
      window.removeEventListener("keydown", key, true);
      if (!devices.profile(pad).calibrated) devices.refuse();
    };
  }
  close(): void {
    this.leave();
    this.root.hidden = true;
    this.app.busy = false;
    if (this.asked) this.app.paused = false;
    this.asked = false;
  }
  frame(): void {
    if (this.app.asks) this.ask();
    if (this.open) this.live?.();
  }
  leave(): void {
    this.stop?.();
    this.stop = null;
    this.live = null;
    this.app.devices.listening = false;
    this.app.view.fixed = null;
  }

  show(): void {
    this.leave();
    const tabs = (Object.keys(PAGES) as Page[]).map((p) => {
      const b = round(PAGES[p][0], text[p], () => p !== this.page && this.toggle(p));
      b.setAttribute("aria-pressed", String(p === this.page));
      return b;
    });
    const at = this.body.scrollTop;
    this.body.replaceChildren(...PAGES[this.page][1](this));
    if (this.error) this.body.prepend(h("p", { class: "bad", role: "alert" }, this.error));
    this.root.replaceChildren(
      h(
        "nav",
        null,
        tabs,
        round("cross", text.close, () => this.close(), "close"),
      ),
      this.body,
    );
    this.body.scrollTop = at;
  }

  /** Runs something that may fail and says so in the panel. */
  async attempt(f: () => Promise<void> | void): Promise<void> {
    this.error = "";
    try {
      await f();
    } catch (e) {
      this.error = e instanceof SyntaxError ? text.notJson : e instanceof Error ? e.message : String(e);
    }
    this.show();
  }
}
