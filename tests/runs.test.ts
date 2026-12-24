/** Flies flights of the slow solver again that the wing was never fitted to. The limits are what the fit reached. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readBird } from "../src/model/bird.ts";
import { flown, recorded } from "../tools/fit/compare.ts";
import { keptBack, readRuns } from "../tools/fit/runs.ts";

const bird = readBird(JSON.parse(readFileSync("birds/ornithopter-1390/bird.json", "utf8")));

describe("recorded flights", () => {
  for (const run of readRuns("tests/runs"))
    it(run.file.name, () => {
      expect(keptBack(run.file.name)).toBe(true);
      const slow = recorded(run);
      const here = flown(run, bird);
      const off = (k: keyof typeof slow) => Math.abs(here[k] - slow[k]);
      const glide = slow.watts < 5;
      expect(off("speed")).toBeLessThan(1);
      expect(off("climb")).toBeLessThan(glide ? 2 : 0.8);
      expect(off("pitch")).toBeLessThan(glide ? 12 : 8);
      expect(off("watts")).toBeLessThan(10);
      expect(off("height")).toBeLessThan(2.5);
    });
});
