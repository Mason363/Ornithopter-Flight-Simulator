import { App } from "./app.ts";
import { fields, loadOwn } from "./data/library.ts";
import { text } from "./text/index.ts";
import { h } from "./ui/dom.ts";
import { Hud } from "./ui/hud.ts";
import { Menu } from "./ui/menu.ts";

const ui = document.getElementById("ui")!;
const canvas = document.getElementById("view") as HTMLCanvasElement;

const alarm = (title: string, what: string) =>
  h("div", { class: "card", role: "alert" }, title && h("p", null, title), h("p", null, what));

async function start(): Promise<void> {
  let app: App;
  try {
    app = new App(canvas);
  } catch (e) {
    console.error(e);
    ui.replaceChildren(alarm(text.noStart, text.noWebGL));
    return;
  }
  await loadOwn();
  if (!fields.has(app.settings.field)) app.settings.field = [...fields.keys()][0];
  app.showBird();
  app.restart();

  const menu = new Menu(app);
  const hud = new Hud(app, menu);
  // Escape goes one step back
  app.onMenu = () => (menu.open ? menu.close() : app.act("pause"));
  // browsers allow sound only after a click or a key
  window.addEventListener("pointerdown", () => app.sound.wake());
  ui.append(hud.root, menu.root);

  let old = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - old) / 1000);
    old = now;
    app.frame(dt);
    menu.frame();
    hud.frame(dt);
  };
  await app.showField().catch((e: unknown) => {
    console.warn(e);
    const note = alarm("", e instanceof Error ? e.message : String(e));
    ui.append(note);
    setTimeout(() => note.remove(), 5000);
  });
  requestAnimationFrame(frame);
  // for the self-test
  Object.assign(window, { simulator: app });
}

void start();
