import { addField, drop, fields, picture } from "../../data/library.ts";
import { defaults } from "../../settings/settings.ts";
import { text } from "../../text/index.ts";
import { FIELD_FORMAT, FIELD_VERSION, skyline, type Field, type Tree } from "../../view/field.ts";
import { choice, h, hint, pick, round, row, saveFile, slider } from "../dom.ts";
import type { Menu } from "../menu.ts";

export function fieldPage(menu: Menu): Node[] {
  const { app } = menu;
  const s = app.settings;
  const { field, own, photo } = app.field;
  const use = async (id: string) => {
    app.set({ field: id });
    await app.showField();
    app.restart();
  };
  const wind = (k: "speed" | "from" | "gusts", v: number) => app.set({ wind: { ...s.wind, [k]: v } });
  const speed = (v: number) => (s.units === "metric" ? `${v} m/s` : `${(v * 2.237).toFixed(0)} mph`);
  const side = (v: number) => {
    if (v === 0) return text.ahead;
    return Math.abs(v) === 180 ? text.behind : `${Math.abs(v)}° ${v > 0 ? text.right : text.left}`;
  };
  const names = [...fields.values()].map((f) => [f.field.id, f.field.name] as const);
  const which = choice(field.id, names, (id) => void menu.attempt(() => use(id)));
  which.title = [field.source, field.licence].filter(Boolean).join(", ");
  const remove = async () => {
    await drop("fields", field.id);
    await use(defaults().field);
  };
  const add = async (f: File) => {
    const i = await picture(f);
    if (Math.abs(i.naturalWidth / i.naturalHeight - 2) > 0.02)
      throw new Error(text.notRound(i.naturalWidth, i.naturalHeight));
    const name = f.name.replace(/\.[^.]*$/, "");
    const fresh: Field = {
      format: FIELD_FORMAT,
      version: FIELD_VERSION,
      id: `own-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name,
      horizon: 0.5,
      ahead: 0.5,
      eyes: 1.7,
      sun: [150, 35],
      clear: 0.7,
      trees: [],
    };
    await addField(fresh, f);
    await use(fresh.id);
    setTimeout(() => setUp(menu, fresh, f, true));
  };
  const copy = () => ({ ...field, trees: field.trees.map((t) => [...t] as Tree) });
  return [
    row(
      text.field,
      which,
      round("pen", text.change, () => setUp(menu, copy(), photo, own)),
      own && round("bin", text.remove, () => void menu.attempt(remove)),
    ),
    row(
      text.photo,
      round("plus", text.add, () => pick("image/jpeg,image/png,image/webp", (f) => void menu.attempt(() => add(f)))),
    ),
    row(
      text.wind,
      slider(s.wind.speed, 0, 8, 0.5, speed, (v) => wind("speed", v)),
      hint(text.windHint),
    ),
    row(
      text.from,
      slider(s.wind.from, -180, 180, 15, side, (v) => wind("from", v)),
    ),
    row(
      text.gusts,
      slider(
        s.wind.gusts * 100,
        0,
        60,
        5,
        (v) => `${v} %`,
        (v) => wind("gusts", v / 100),
      ),
    ),
  ];
}

/** Horizon, ahead, sun and trees of a photo. */
function setUp(menu: Menu, f: Field, photo: string | Blob | null, own: boolean): void {
  menu.leave();
  const { app } = menu;
  const { view } = app;
  let look = 0;
  const near = f.trees.length ? Math.round(f.trees.reduce((s, t) => s + t[1], 0) / f.trees.length) : 80;
  let away = near;
  const put = () => {
    view.fixed = { bearing: look, up: 0, across: 60 };
    view.setPlaces(f);
  };
  const line = h("div", { class: "eyes" });
  document.getElementById("ui")!.append(line);
  menu.stop = () => {
    line.remove();
    view.setPlaces(app.field.field);
  };
  const deg = (v: number) => `${+v.toFixed(1)}°`;
  const percent = (digits: number) => (v: number) => `${v.toFixed(digits)} %`;
  const metres = (digits: number) => (v: number) => `${v.toFixed(digits)} m`;
  const note = h("span");
  const find = async (from: string | Blob) => {
    const i = await picture(from);
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 512;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.drawImage(i, 0, 0, 1024, 512);
    const top = skyline(x.getImageData(0, 0, 1024, 512).data, 1024, 512, f.horizon, f.ahead, 60);
    f.trees = top.map((up, k): Tree => [k * 6 > 180 ? k * 6 - 360 : k * 6, away, Math.round(up * 10) / 10]);
    f.trees.sort((a, b) => a[0] - b[0]);
    note.textContent = `${Math.max(...top).toFixed(0)}°`;
    put();
  };
  const keep = async () => {
    const copy = own ? f : { ...f, id: `own-${f.id}`, name: `${f.name} (${text.changed})` };
    await addField(copy, typeof photo === "string" ? await (await fetch(photo)).blob() : photo);
    app.set({ field: copy.id });
    await app.showField();
    app.restart();
  };
  const set = (change: () => void) => {
    change();
    put();
  };
  menu.body.replaceChildren(
    row(
      text.look,
      slider(0, -180, 180, 5, deg, (v) => set(() => (look = v))),
    ),
    row(
      text.horizon,
      slider(f.horizon * 100, 40, 60, 0.05, percent(2), (v) => set(() => (f.horizon = v / 100))),
      hint(text.setUpHint),
    ),
    row(
      text.ahead,
      slider(f.ahead * 360, 0, 360, 1, deg, (v) => set(() => (f.ahead = v / 360))),
    ),
    row(
      text.camera,
      slider(f.eyes, 0.5, 5, 0.05, metres(2), (v) => set(() => (f.eyes = v))),
    ),
    row(
      text.sun,
      slider(f.sun[0], -180, 180, 1, deg, (v) => set(() => (f.sun = [v, f.sun[1]]))),
    ),
    row(
      text.sunHeight,
      slider(f.sun[1], 0, 90, 1, deg, (v) => set(() => (f.sun = [f.sun[0], v]))),
    ),
    row(
      text.light,
      slider(f.clear * 100, 0, 100, 5, percent(0), (v) => set(() => (f.clear = v / 100))),
    ),
    row(
      text.trees,
      slider(near, 10, 300, 5, metres(0), (v) =>
        set(() => {
          f.trees = f.trees.map(([b, , up]) => [b, v, up]);
          away = v;
        }),
      ),
      photo !== null && round("tree", text.findTrees, () => void find(photo)),
      note,
    ),
    h(
      "div",
      { class: "row" },
      round("tick", text.save, () => void menu.attempt(keep)),
      round("save", text.files, () => saveFile("field.json", JSON.stringify(f, null, 2))),
      round("cross", text.close, () => menu.show()),
    ),
  );
  put();
}
