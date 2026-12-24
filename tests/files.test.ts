import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { birdProblems, readBird } from "../src/model/bird.ts";
import { Flight } from "../src/model/flight.ts";
import { fieldProblems, inTrees, readField, skyline, treesAt, type Field } from "../src/view/field.ts";
import { drawField } from "../src/view/drawnfield.ts";
import { readShape } from "../src/view/shape.ts";

const json = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const birds = readdirSync("birds");
const fields = readdirSync("fields");

describe("birds that come along", () => {
  it.each(birds)("%s is complete", (b) => {
    expect(birdProblems(json(`birds/${b}/bird.json`))).toEqual([]);
    const bird = readBird(json(`birds/${b}/bird.json`));
    if (bird.shape) expect(() => readShape(json(`birds/${b}/${bird.shape}`))).not.toThrow();
  });
  it("may leave out what a solver does not know", () => {
    const whole = readBird(json("birds/ornithopter-1390/bird.json"));
    const left = ["span", "servo", "throws", "stall", "hull", "launch", "breaks", "about", "shape"];
    const bird = readBird(Object.fromEntries(Object.entries(whole).filter(([k]) => !left.includes(k))));
    expect(bird.span).toBeCloseTo(whole.span, 1);
    expect(bird.launch.speed).toBeCloseTo(whole.launch.speed, 0);
    expect(bird.breaks).toBeCloseTo(whole.breaks, 0);
    expect(new Flight(bird).start({}).mass).toBeCloseTo(bird.mass);
  });
  it("problems are named", () => {
    const b = json(`birds/${birds[0]}/bird.json`) as Record<string, unknown>;
    expect(birdProblems({ ...b, mass: -1 }).join()).toMatch(/"mass" must be a number above 0/);
    expect(birdProblems({ ...b, version: 99 }).join()).toMatch(/newer than this simulator/);
    expect(birdProblems({ hello: 1 }).join()).toMatch(/not a bird file/);
    expect(() => readBird(null)).toThrow(/not a bird file/);
  });
});

describe("fields that come along", () => {
  it.each(fields)("%s is complete and says whose photo it is", (f) => {
    const data = json(`fields/${f}/field.json`) as Field;
    expect(fieldProblems(data)).toEqual([]);
    if (data.photo) {
      expect(readFileSync(`fields/${f}/${data.photo}`).length).toBeGreaterThan(1000);
      expect(data.source).toBeTruthy();
      expect(data.licence).toBeTruthy();
    }
  });
  it("problems are named", () => {
    const f = json(`fields/${fields[0]}/field.json`) as Record<string, unknown>;
    expect(fieldProblems({ ...f, horizon: 7 }).join()).toMatch(/"horizon" must be between/);
  });
});

describe("trees", () => {
  const f = { ...(json(`fields/${fields[0]}/field.json`) as Field), eyes: 1.7 };
  const ring: Field = readField({
    ...f,
    trees: [
      [90, 40, 10],
      [-90, 80, 20],
    ],
  });
  it("lie between their neighbours, all the way round", () => {
    expect(treesAt(ring, 90)).toEqual([40, 10]);
    expect(treesAt(ring, 0)[0]).toBeCloseTo(60);
    expect(treesAt(ring, 180)[0]).toBeCloseTo(60);
    expect(treesAt(ring, -180)[0]).toBeCloseTo(60);
  });
  it("catch what flies into them, not over them", () => {
    // 41 m to the right
    expect(inTrees(ring, 0, 41, 5)).toBe(true);
    expect(inTrees(ring, 0, 39, 5)).toBe(false);
    expect(inTrees(ring, 0, 41, 12)).toBe(false);
  });
  it("are found again in a drawn field", () => {
    const width = 512;
    const even: Field = { ...f, trees: [-120, 0, 120].map((b) => [b, 80, 15]) };
    const top = skyline(drawField(even, width), width, width / 2, even.horizon, even.ahead, 24);
    const mean = top.reduce((a, b) => a + b, 0) / top.length;
    expect(mean).toBeGreaterThan(9);
    expect(mean).toBeLessThan(20);
  });
});
