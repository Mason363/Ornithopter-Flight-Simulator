/** The few helpers the panels are made with. */
export type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Props | null,
  ...kids: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") e.className = String(v);
    else if (k in e && k !== "list" && k !== "style") (e as unknown as Props)[k] = v;
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  for (const k of kids.flat())
    if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}
export const button = (text: string, onclick: () => void, title?: string): HTMLButtonElement =>
  h(
    "button",
    {
      type: "button",
      title,
      onclick: (e: Event) => {
        onclick();
        // so that the space bar throws the bird again, not the button
        (e.currentTarget as HTMLElement).blur();
      },
    },
    text,
  );

export function row(label: string, ...kids: (Child | Child[])[]): HTMLElement {
  return h("label", { class: "row" }, h("span", null, label), ...kids);
}
export function choice<T extends string | number>(
  value: T,
  options: readonly (readonly [T, string])[],
  set: (v: T) => void,
): HTMLSelectElement {
  const s = h("select", { onchange: () => set(options[s.selectedIndex][0]) });
  for (const [v, text] of options) s.append(h("option", { value: String(v), selected: v === value }, text));
  return s;
}
export function check(value: boolean, set: (v: boolean) => void): HTMLInputElement {
  const i = h("input", { type: "checkbox", checked: value, onchange: () => set(i.checked) });
  return i;
}
export function slider(
  value: number,
  min: number,
  max: number,
  step: number,
  say: (v: number) => string,
  set: (v: number) => void,
): HTMLElement {
  const out = h("output", null, say(value));
  const i = h("input", {
    type: "range",
    min,
    max,
    step,
    oninput: () => {
      out.textContent = say(Number(i.value));
      set(Number(i.value));
    },
  });
  i.value = String(value);
  return h("span", { class: "slider" }, i, out);
}
/** Only what is there. */
export const nodes = (...kids: Child[]): (Node | string)[] =>
  kids.flatMap((k) =>
    k === null || k === undefined || k === false || k === "" ? [] : [k instanceof Node ? k : String(k)],
  );

/** Lets the pilot pick a file and hands over its text or the file itself. */
export function pick(accept: string, take: (file: File) => void): void {
  const i = h("input", { type: "file", accept, onchange: () => i.files?.[0] && take(i.files[0]) });
  i.click();
}
export function saveFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
