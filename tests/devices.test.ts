import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Devices } from "../src/controls/devices.ts";
import { guessProfile, readProfile } from "../src/controls/profile.ts";
import { BOTTOM, TOP } from "../src/model/radio.ts";
import { defaults } from "../src/settings/settings.ts";
import { Patience, PATIENCE, spell } from "../src/ui/words.ts";

/** An FS-i6X as browsers show it: no channel goes further than this. */
const END = 0.7087;
const ID = "Flysky FS-i6X (Vendor: 284e Product: 79a1)";

describe("a radio nobody has calibrated", () => {
  let pads: object[] = [];
  let axes: number[] = [];
  let keys: Record<string, (e: object) => void> = {};
  const settings = defaults();
  const radio = () => ({ id: ID, index: 0, connected: true, mapping: "", axes, buttons: [] });
  const press = (code: string, on = true) =>
    keys[on ? "keydown" : "keyup"]({ code, target: null, preventDefault: () => undefined });

  beforeEach(() => {
    pads = [];
    axes = [0, 0, -END, 0];
    keys = {};
    Object.assign(settings, defaults());
    vi.stubGlobal("HTMLElement", Map);
    vi.stubGlobal("window", { addEventListener: (k: string, f: (e: object) => void) => (keys[k] = f) });
    vi.stubGlobal("navigator", { getGamepads: () => pads });
  });
  afterEach(() => vi.unstubAllGlobals());

  const make = () =>
    new Devices(
      () => settings,
      () => undefined,
    );
  const plugged = () => {
    const d = make();
    pads = [radio()];
    d.read(0.02);
    return d;
  };
  const move = (d: Devices) => {
    axes = [0.6, 0, -END, 0];
    pads = [radio()];
    d.read(0.02);
  };

  it("asks for it as soon as its stick moves, and does not fly before", () => {
    const d = plugged();
    expect(d.asks).toBe(false);
    move(d);
    expect(d.asks).toBe(true);
    expect(d.source).toBe("keyboard");
  });
  it("flies at once when calibrated", () => {
    const d = plugged();
    move(d);
    settings.profiles[ID] = { ...guessProfile(ID, false, 4, 2), calibrated: true };
    d.take(d.pad!);
    d.read(0.02);
    expect(d.asks).toBe(false);
    expect(d.source).toBe("controller");
  });
  it("leaves the keyboard free", () => {
    const d = plugged();
    move(d);
    press("KeyW");
    d.read(0.02);
    expect(d.asks).toBe(false);
    expect(d.source).toBe("keyboard");
  });
  it("does not ask again once refused", () => {
    const d = plugged();
    move(d);
    d.refuse();
    axes = [-0.6, 0, -END, 0];
    pads = [radio()];
    d.read(0.02);
    expect(d.asks).toBe(false);
    expect(d.source).toBe("keyboard");
  });
  it("asks also when only the radio may fly", () => {
    settings.device = "controller";
    const d = plugged();
    expect(d.asks).toBe(true);
    d.refuse();
    d.read(0.02);
    expect(d.asks).toBe(false);
    expect(d.source).toBe("controller");
  });
  it("never asks for a game controller", () => {
    const d = make();
    pads = [{ ...radio(), mapping: "standard" }];
    d.read(0.02);
    axes = [0.6, 0, 0, 0];
    pads = [{ ...radio(), mapping: "standard" }];
    d.read(0.02);
    expect(d.asks).toBe(false);
    expect(d.source).toBe("controller");
  });
  it("reaches bottom and top even when it is only guessed", () => {
    const p = guessProfile(ID, false, 6, 2);
    const at = (v: number) => readProfile(p, { axes: [0, 0, v, 0, 0, 0], buttons: [] }, 0, 0.02).throttle;
    for (const end of [END, 1]) {
      expect(at(-end)).toBeLessThan(BOTTOM);
      expect(at(end)).toBeGreaterThan(TOP);
    }
  });
});

describe("a sign", () => {
  it("speaks when nobody obeys it for five seconds, and falls silent when it changes", () => {
    const p = new Patience();
    const wait = (what: string | null, s: number) => {
      let late = false;
      for (let t = 0; t < s; t += 0.02) late = p.feed(what, 0.02);
      return late;
    };
    expect(wait("throttleDown", PATIENCE - 0.1)).toBe(false);
    expect(wait("throttleDown", 0.3)).toBe(true);
    expect(wait("motorOn", 1)).toBe(false);
    expect(wait(null, 2 * PATIENCE)).toBe(false);
    for (let n = 10; n > 0; n--) expect(wait(`handsOff ${n} s`, 1)).toBe(false);
  });
  it("names the stick, the switch or the key of whoever flies", () => {
    expect(spell("throttleDown", "controller", true, 2, true).words).toBe("Left stick down");
    expect(spell("throttleDown", "controller", true, 1, true).words).toBe("Right stick down");
    expect(spell("motorOff", "controller", true, 2, true)).toEqual({ words: "Motor switch off", action: null });
    expect(spell("motorOff", "controller", false, 2, true)).toEqual({ words: "Motor off", action: "cut" });
    expect(spell("throttleDown", "keyboard", false, 2, true)).toEqual({ words: "Throttle down", action: "less" });
  });
  it("says nothing before, and nothing where one move is not enough", () => {
    for (const s of ["throttleDown", "motorOff", "launch", "flare"] as const)
      expect(spell(s, "controller", true, 2, false).words).toBe("");
    for (const s of ["level", "land", "home"] as const) expect(spell(s, "controller", true, 2, true).words).toBe("");
  });
});
