import { describe, expect, it } from "vitest";
import { defaults, load, readSettings, save, type Store } from "../src/settings/settings.ts";
import { eyeView, trueView, view } from "../src/view/zoom.ts";

const memory = (): Store & { text: string | null } => ({
  text: null,
  getItem() {
    return this.text;
  },
  setItem(_, v) {
    this.text = v;
  },
});

describe("settings", () => {
  it("come back after a restart", () => {
    const m = memory();
    const s = defaults();
    s.wind.speed = 3;
    s.zoom = "close";
    s.keys.launch = ["KeyL"];
    expect(save(m, s)).toBe(true);
    expect(load(m)).toEqual(s);
  });
  it("start fresh when the store is broken or missing", () => {
    const m = memory();
    m.text = "{not json";
    expect(load(m)).toEqual(defaults());
    expect(load(null)).toEqual(defaults());
  });
  it("take what fits and leave out what does not", () => {
    const s = readSettings({
      format: "ornithopter-settings",
      version: 1,
      zoom: "telescope",
      units: "imperial",
      wind: { speed: 99, from: "north" },
      mode: 7,
      keys: { launch: ["KeyL"], nonsense: ["KeyQ"], restart: 4 },
      later: "unknown",
    });
    expect(s.zoom).toBe("eye");
    expect(s.units).toBe("imperial");
    expect(s.wind).toEqual({ speed: 8, from: 0, gusts: 0.2 });
    expect(s.mode).toBe(2);
    expect(s.keys.launch).toEqual(["KeyL"]);
    expect(s.keys.restart).toEqual(["KeyR"]);
    expect("nonsense" in s.keys).toBe(false);
    expect("later" in s).toBe(false);
  });
  it("read a file of version 1 as it was first written", () => {
    // never change this file: it stands for those that pilots have kept
    const old = {
      format: "ornithopter-settings",
      version: 1,
      bird: "ornithopter-1390",
      set: "draggy",
      wind: { speed: 2, from: 90, gusts: 0.3 },
      inset: true,
      show: { numbers: true, sticks: true },
      lessons: { launch: { tries: 3, passes: 1 } },
      profiles: {
        "Radio (Vendor: 0000 Product: 0000)": {
          name: "Radio",
          mixing: "radio",
          throttle: "stays",
          sticks: { throttle: { axis: 2, min: -1, mid: 0, max: 1, reverse: false, dead: 0, expo: 0, rate: 1 } },
          switches: { launch: { axis: 4, above: 0.5 } },
          calibrated: true,
        },
      },
    };
    const s = readSettings(JSON.parse(JSON.stringify(old)));
    expect(s.set).toBe("draggy");
    expect(s.wind).toEqual(old.wind);
    expect(s.profiles).toEqual(old.profiles);
    expect(s.lessons).toEqual(old.lessons);
    // the picture is bare now, whatever was on before
    expect(s).toMatchObject({ version: 2, inset: false, numbers: false, again: 3 });
  });
  it("refuse another file in plain words", () => {
    expect(() => readSettings({ format: "something" })).toThrow(/not a settings file/);
    expect(() => readSettings(null)).toThrow(/not a settings file/);
  });
});

describe("zoom", () => {
  const laptop = { dots: 2880, width: 0.31, distance: 0.6 };
  it("true size: the picture fills the angle that the screen fills", () => {
    expect(trueView(laptop)).toBeCloseTo((2 * Math.atan(0.155 / 0.6) * 180) / Math.PI, 5);
  });
  it("shows one minute of arc on two dots", () => {
    expect(eyeView({ dots: 1200, width: 10, distance: 0.6 })).toBeCloseTo(10, 1);
  });
  it("never shows things smaller than outdoors", () => {
    expect(eyeView(laptop)).toBeLessThanOrEqual(trueView(laptop));
  });
  it("widens when the bird is close and stops at the eye's limit when it is far", () => {
    const at = (d: number) => view("eye", laptop, 1.39, d);
    expect(at(5)).toBeGreaterThan(at(15));
    expect(at(100)).toBeCloseTo(at(200), 5);
  });
});
