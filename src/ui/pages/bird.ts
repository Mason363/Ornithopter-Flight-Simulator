import { addBird, birds, drop } from "../../data/library.ts";
import { defaults } from "../../settings/settings.ts";
import { text } from "../../text/index.ts";
import { choice, h, pick, round, row, saveFile, slider } from "../dom.ts";
import type { Menu } from "../menu.ts";

export function birdPage(menu: Menu): Node[] {
  const { app } = menu;
  const s = app.settings;
  const { bird, own } = app.bird;
  const changed = () => {
    app.showBird();
    app.restart();
    menu.show();
  };
  const sets: [string, string][] = Object.entries(bird.sets).map(([k, c]) => [k, c.label ?? k]);
  if (sets.length > 1) sets.push(["random", text.random]);
  const random = s.set === "random" && sets.length > 1;
  const { balance, uneven, trim } = app.now.faults;
  const sign = (v: number, digits = 0) => `${v > 0 ? "+" : ""}${+v.toFixed(digits)}`;
  const names = [...birds.values()].map((b) => [b.bird.id, b.bird.name] as const);
  const bin = () =>
    round("bin", text.remove, () => {
      void drop("birds", bird.id).then(() => {
        app.set({ bird: defaults().bird });
        changed();
      });
    });
  const which = choice(bird.id, names, (id) => {
    app.set({ bird: id, set: "middle" });
    changed();
  });
  which.title = bird.about ?? "";
  const air = choice(random || s.set in bird.sets ? s.set : sets[0][0], sets, (set) => {
    app.set({ set });
    app.shuffle();
    changed();
  });
  const dice = () =>
    round("dice", text.another, () => {
      app.shuffle();
      changed();
    });
  return [
    row(text.bird, which, own && bin()),
    row("", h("span", { class: "quiet" }, `${bird.span.toFixed(2)} m, ${(bird.mass * 1000).toFixed(0)} g`)),
    row(text.air, air, random && dice()),
    ...(random
      ? [row(text.faults, text.fault(sign(balance), sign(100 * uneven), sign(trim[0], 1), sign(trim[1], 1)))]
      : []),
    row(
      text.battery,
      slider(
        s.pack * 100,
        5,
        100,
        5,
        (v) => `${v} %`,
        (v) => app.set({ pack: v / 100 }),
      ),
    ),
    row(
      text.files,
      round("plus", text.add, () =>
        pick(".json", (f) => {
          void menu.attempt(async () => {
            const b = await addBird(JSON.parse(await f.text()));
            app.set({ bird: b.id, set: "middle" });
            app.showBird();
            app.restart();
          });
        }),
      ),
      round("save", text.save, () => saveFile(`${bird.id}.json`, JSON.stringify(bird, null, 2))),
    ),
  ];
}
