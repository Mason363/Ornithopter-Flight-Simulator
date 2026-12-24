import { ZOOMS } from "../../settings/settings.ts";
import { text } from "../../text/index.ts";
import { check, choice, row, slider } from "../dom.ts";
import type { Menu } from "../menu.ts";

export function viewPage({ app }: Menu): Node[] {
  const s = app.settings;
  const zooms = ZOOMS.map((z) => [z, text.zooms[z]] as const);
  return [
    row(
      text.zoom,
      choice(s.zoom, zooms, (zoom) => app.set({ zoom })),
    ),
    row(
      text.inset,
      check(s.inset, (inset) => app.set({ inset })),
    ),
    row(
      text.numbers,
      check(s.numbers, (numbers) => app.set({ numbers })),
    ),
    row(
      text.screen,
      slider(
        s.screen.width,
        0,
        150,
        1,
        (v) => (v ? `${v} cm` : text.guessed),
        (width) => app.set({ screen: { ...s.screen, width } }),
      ),
    ),
    row(
      text.distance,
      slider(
        s.screen.distance,
        20,
        300,
        5,
        (v) => `${v} cm`,
        (distance) => app.set({ screen: { ...s.screen, distance } }),
      ),
    ),
  ];
}
