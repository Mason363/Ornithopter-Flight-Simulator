import { LESSONS, type Lesson } from "../../sim/lessons.ts";
import { text } from "../../text/index.ts";
import { h } from "../dom.ts";
import { icon, type Icon } from "../icons.ts";
import type { Menu } from "../menu.ts";

export function lessonsPage(menu: Menu): Node[] {
  const { app } = menu;
  const tile = (lesson: Lesson | null, sign: Icon, title: string, n: number) => {
    const passed = lesson && (app.settings.lessons[lesson.id]?.passes ?? 0) > 0;
    const now = app.page === "field" && app.lesson === lesson;
    return h(
      "button",
      {
        type: "button",
        class: `tile${now ? " now" : ""}`,
        title: lesson ? text.course[lesson.id].goal : undefined,
        onclick: () => {
          menu.close();
          app.go(lesson);
        },
      },
      icon(sign),
      h("span", null, n ? h("b", null, `${n} `) : "", title),
      passed && h("i", { class: "tick", "aria-label": text.passed }, icon("tick")),
    );
  };
  return [
    h(
      "div",
      { class: "tiles" },
      LESSONS.map((l, i) => tile(l, l.sign, text.course[l.id].title, i + 1)),
      tile(null, "bird", text.free, 0),
    ),
  ];
}
