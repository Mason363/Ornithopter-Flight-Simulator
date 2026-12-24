import { loadOwn } from "../../data/library.ts";
import { defaults, readSettings, type Quality } from "../../settings/settings.ts";
import { text } from "../../text/index.ts";
import { check, choice, hint, pick, round, row, saveFile, slider } from "../dom.ts";
import type { Menu } from "../menu.ts";

export function settingsPage(menu: Menu): Node[] {
  const { app } = menu;
  const s = app.settings;
  const all = async () => {
    app.keep();
    app.showBird();
    await app.showField();
    app.restart();
  };
  return [
    row(
      text.sound,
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
      text.restart,
      slider(
        s.again,
        0,
        10,
        1,
        (v) => (v ? `${v} s` : text.off),
        (again) => app.set({ again }),
      ),
    ),
    row(
      text.autoThrow,
      check(s.autoThrow, (autoThrow) => app.set({ autoThrow })),
      hint(text.autoThrowHint),
    ),
    row(
      text.units,
      choice(
        s.units,
        [
          ["metric", text.metric],
          ["imperial", text.imperial],
        ],
        (units) => app.set({ units }),
      ),
    ),
    row(
      text.quality,
      choice<Quality>(
        s.quality,
        (["low", "medium", "high"] as const).map((q) => [q, text.qualities[q]]),
        (quality) => {
          app.set({ quality });
          void menu.attempt(() => app.showField());
        },
      ),
    ),
    row(
      text.files,
      round("save", text.save, () => saveFile("ornithopter-settings.json", JSON.stringify(s, null, 2))),
      round("open", text.open, () =>
        pick(".json", (f) => {
          void menu.attempt(async () => {
            Object.assign(s, readSettings(JSON.parse(await f.text())));
            await all();
          });
        }),
      ),
      round("reset", text.reset, () => {
        void menu.attempt(async () => {
          // the radio's calibration stays: it is work to make again
          const { profiles } = s;
          Object.assign(s, defaults(), { profiles });
          await loadOwn();
          await all();
        });
      }),
    ),
  ];
}
