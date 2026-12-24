import { App } from "./app.ts";
import { MODES } from "./controls/profile.ts";
import { fields, loadOwn } from "./data/library.ts";
import { explain } from "./sim/words.ts";
import { button, h, nodes } from "./ui/dom.ts";
import { Menu } from "./ui/menu.ts";
import { touchPads } from "./ui/touch.ts";

const ui = document.getElementById("ui")!;
const canvas = document.getElementById("view") as HTMLCanvasElement;

function stop(what: string): void {
  ui.replaceChildren(
    h("div", { class: "panel result", role: "alert" }, h("h2", null, "It cannot start"), h("p", null, what)),
  );
}

async function start(): Promise<void> {
  let app: App;
  try {
    app = new App(canvas);
  } catch (e) {
    console.error(e);
    stop("This browser shows no 3D pictures. Switch on WebGL 2 or hardware acceleration, or try another browser.");
    return;
  }
  await loadOwn();
  if (!fields.has(app.settings.field)) app.settings.field = [...fields.keys()][0];
  app.showBird();
  app.restart();

  const menu = new Menu(app);
  app.onMenu = () => menu.toggle();
  const pause = button("Pause", () => app.act("pause"));
  const throwIt = button("Throw", () => app.act("launch"));
  const bar = h(
    "div",
    { class: "bar" },
    throwIt,
    button("Again", () => app.act("restart")),
    pause,
    button("Zoom", () => app.act("zoom")),
    button("Lessons", () => menu.toggle("Lessons")),
    button("Menu", () => menu.toggle()),
  );
  const mark = h("div");
  const inset = h("div", { class: "inset" }, mark);
  const say = h("div", { class: "say", role: "status" });
  const numbers = h("div", { class: "numbers" });
  const dots = [h("i"), h("i")];
  const sticks = h("div", { class: "sticks" }, h("div", null, dots[0]), h("div", null, dots[1]));
  const pads = touchPads(
    app.devices.touch,
    () => app.settings.mode,
    () => app.devices.useTouch(),
  );
  const result = h("div", { class: "panel result" });
  ui.append(inset, say, numbers, sticks, pads.root, bar, result, menu.root);

  const finger = matchMedia("(pointer: coarse)");
  const put = (dot: HTMLElement, x: number, y: number) => {
    dot.style.left = `${50 + 46 * x}%`;
    dot.style.top = `${50 - 46 * y}%`;
  };

  /** What only changes now and then. */
  function words(): void {
    const s = app.session;
    const p = app.progress;
    pause.textContent = app.paused ? "Go on" : "Pause";
    throwIt.disabled = s.phase !== "hand";
    const over = s.phase === "down" || p?.done;
    result.style.display = over && !menu.open ? "" : "none";
    if (over) {
      const w = explain(s);
      const title = p?.done === "pass" ? "Passed" : w.title || "Not yet";
      const f = app.now.faults;
      const hidden =
        app.settings.set === "random" &&
        `This bird: balance ${Math.abs(f.balance).toFixed(0)} mm too far ${f.balance > 0 ? "back" : "forward"}, right wing ${(f.uneven * 100).toFixed(0)} % stronger, tail halves ${f.trim[0].toFixed(0)} and ${f.trim[1].toFixed(0)} deg off.`;
      result.replaceChildren(
        ...nodes(
          h("h2", null, app.lesson ? `${app.lesson.title}: ${title.toLowerCase()}` : title),
          p?.done && h("p", null, p.say),
          w.what && h("p", null, w.what),
          w.next && h("p", null, w.next),
          hidden && h("p", null, hidden),
          h(
            "div",
            null,
            button("Again", () => app.act("restart")),
            app.lesson && p?.done === "pass" && button("Next lesson", () => app.next()),
            button("Lessons", () => menu.toggle("Lessons")),
          ),
        ),
      );
    }
    const touching = app.settings.device === "touch" || (app.settings.device === "auto" && finger.matches);
    pads.root.style.display = touching ? "" : "none";
    ui.classList.toggle("touch", touching);
  }
  app.onChange = words;

  let old = performance.now();
  let slow = 0;
  let state = "";
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - old) / 1000);
    old = now;
    app.frame(dt);
    menu.frame();
    const s = app.session;
    const box = app.box;
    inset.style.display = box ? "" : "none";
    if (box) {
      const [x, y, w, t] = box.box;
      inset.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${t}px`;
      const share = app.swap ? 0 : box.share;
      const high = share * (w / t) * (window.innerHeight / window.innerWidth);
      mark.style.cssText = share ? `width:${100 * share}%;height:${100 * high}%` : "display:none";
    }
    const c = s.command;
    const at = { roll: c.roll, pitch: -c.pitch, yaw: c.yaw, throttle: c.throttle * 2 - 1 };
    const m4 = MODES[app.settings.mode];
    put(dots[0], at[m4[1]], at[m4[0]]);
    put(dots[1], at[m4[3]], at[m4[2]]);
    pads.show();
    const key = `${s.phase}${app.progress?.done}${app.paused}${menu.open}`;
    if (key !== state) {
      state = key;
      words();
    }
    if ((slow += dt) < 0.1) return;
    slow = 0;
    sticks.style.display = app.settings.show.sticks ? "" : "none";
    const lesson = app.lesson;
    say.textContent =
      s.phase === "hand"
        ? `${lesson ? `${lesson.how} ` : ""}${c.throttle < 0.9 ? "Throttle up." : "Throw it."}`
        : lesson && app.wait > 0
          ? `${lesson.how} ${c.throttle < 0.6 ? "Throttle over half to begin." : ""}`
          : lesson && !app.progress?.done
            ? (app.progress?.say ?? "")
            : "";
    const f = s.flight;
    const metric = app.settings.units === "metric";
    const m = (v: number) => (metric ? `${v.toFixed(0)} m` : `${(v * 3.281).toFixed(0)} ft`);
    const v = Math.hypot(f.v[0], f.v[1]);
    const t = app.trimmed;
    const trim =
      t.roll || t.pitch ? `\ntrim ${t.roll > 0 ? "right" : "left"} ${Math.abs(t.roll)}, nose ${t.pitch}` : "";
    const show = app.settings.show.numbers && (lesson?.aids ?? true);
    const charge = `${f.volts.toFixed(1)} V  ${f.usedMah.toFixed(0)} mAh  ${s.airTime.toFixed(0)} s`;
    numbers.textContent = show
      ? `height ${m(f.p[2])}  away ${m(s.distance)}  ${metric ? `${v.toFixed(1)} m/s` : `${(v * 2.237).toFixed(0)} mph`}\nthrottle ${(c.throttle * 100).toFixed(0)} %  ${charge}${trim}`
      : `throttle ${(c.throttle * 100).toFixed(0)} %${trim}`;
  };
  words();
  await app.showField().catch((e: unknown) => {
    console.warn(e);
    say.textContent = e instanceof Error ? e.message : String(e);
  });
  requestAnimationFrame(frame);
  // for the self-test
  Object.assign(window, { simulator: app });
}

void start();
