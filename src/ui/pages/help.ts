import type { Action } from "../../controls/profile.ts";
import type { KeyStick } from "../../controls/keyboard.ts";
import { text } from "../../text/index.ts";
import { h } from "../dom.ts";
import { icon, type Icon } from "../icons.ts";
import type { Menu } from "../menu.ts";

export const keyName = (code: string): string =>
  code
    .replace(/^(Key|Digit|Numpad)/, "")
    .replace(/^Arrow(\w+)/, (_, k: string) => text.arrows[k])
    .replace(/^Comma$/, ",")
    .replace(/^Period$/, ".")
    .replace(/^Semicolon$/, ";")
    .replace(/^Quote$/, "'");

export function helpPage({ app }: Menu): Node[] {
  const keys = app.settings.keys;
  const line = (sign: Icon, name: string, ...list: (Action | KeyStick)[]) =>
    h(
      "tr",
      null,
      h("td", null, icon(sign)),
      h("td", null, name),
      h(
        "td",
        null,
        list.flatMap((a) => keys[a].map((k) => h("kbd", null, keyName(k)))),
      ),
    );
  const tip = app.last?.tip;
  const lesson = app.lesson && text.course[app.lesson.id];
  const about = (sign: Icon, words: string) => h("p", { class: "about" }, icon(sign), h("span", null, words));
  const all: (Node | false)[] = [
    ...(lesson ? [about("flag", lesson.goal), about(app.lesson!.sign, lesson.how)] : []),
    ...(tip ? [about("bird", text.tips[tip])] : []),
    !matchMedia("(pointer: coarse)").matches &&
      h(
        "table",
        null,
        line("throttleUp", text.sticks.throttle, "more", "less"),
        line("turnRight", text.sticks.roll, "rollLeft", "rollRight"),
        line("up", text.sticks.pitch, "noseUp", "noseDown"),
        line("launch", text.actions.launch, "launch"),
        app.bird.bird.radio.switch && line("motorOn", text.motor, "cut"),
        line("again", text.again, "restart"),
        line("trim", text.signs.trim, "trimLeft", "trimRight", "trimUp", "trimDown"),
        line("eye", text.zoom, "zoom", "swap"),
        line("pause", text.pause, "pause", "menu"),
      ),
    about("radio", text.helpRadio),
    h("p", { class: "quiet" }, text.licence),
  ];
  return all.filter((x) => x !== false);
}
