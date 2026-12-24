/** Signs speak only when nobody does what they say. */
import type { Source } from "../controls/devices.ts";
import type { KeyStick } from "../controls/keyboard.ts";
import { MODES, type Action, type Mode } from "../controls/profile.ts";
import type { Goal } from "../sim/lessons.ts";
import { text } from "../text/index.ts";

/** A sign that one move obeys has stood too long after this time, s. */
export const PATIENCE = 5;

export class Patience {
  private what: string | null = null;
  private since = 0;
  /** Sign and number on the screen; a number that runs means that it is obeyed. */
  feed(what: string | null, dt: number): boolean {
    this.since = what === this.what ? this.since + dt : 0;
    this.what = what;
    return what !== null && this.since >= PATIENCE;
  }
}

type Throttle = keyof typeof text.say.left;
const LEVER: Partial<Record<Goal["sign"], KeyStick>> = {
  throttleDown: "less",
  throttleBack: "less",
  throttleUp: "more",
};

/** Words of a sign that waited too long, and the key that does it for a pilot without the stick or switch. */
export function spell(
  sign: Goal["sign"] | undefined,
  source: Source,
  hasSwitch: boolean,
  mode: Mode,
  late: boolean,
): { words: string; action: Action | KeyStick | null } {
  if (sign === "motorOn" || sign === "motorOff")
    return {
      words: !late ? "" : hasSwitch ? text.say.switch[sign] : text.signs[sign],
      action: hasSwitch || source === "touch" ? null : "cut",
    };
  if (sign === "launch")
    return { words: late ? text.signs.launch : "", action: source === "keyboard" ? "launch" : null };
  if (!sign || !late) return { words: "", action: null };
  const lever = LEVER[sign];
  // level, turn, land: that takes longer than one move
  if (!lever) return { words: sign === "flare" || sign === "handsOff" ? text.signs[sign] : "", action: null };
  if (source === "keyboard") return { words: text.signs[sign], action: lever };
  if (source === "mouse") return { words: text.signs[sign], action: null };
  return { words: text.say[MODES[mode][0] === "throttle" ? "left" : "right"][sign as Throttle], action: null };
}
