import { en, type Text } from "./en.ts";

/** By the browser's language; what is missing is English. */
const LANGUAGES: Record<string, Text> = { en };

const wanted = typeof navigator === "undefined" ? [] : (navigator.languages ?? []);
export const text: Text = wanted.map((l) => LANGUAGES[l.slice(0, 2)]).find(Boolean) ?? en;
