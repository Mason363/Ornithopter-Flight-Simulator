/** Scripted pilots fly the lessons through the same code as people do. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readBird } from "../src/model/bird.ts";
import { STEP } from "../src/model/flight.ts";
import { conditions } from "../src/sim/conditions.ts";
import { LESSONS, type Lesson, type Progress } from "../src/sim/lessons.ts";
import { BEGINNER, Pilot, STEADY, type Skill } from "../src/sim/pilots.ts";
import { REST, Session, type SessionSetup } from "../src/sim/session.ts";
import { explain } from "../src/sim/words.ts";

const bird = readBird(JSON.parse(readFileSync("birds/ornithopter-1390/bird.json", "utf8")));
const setup = (set: string, more: Partial<SessionSetup> = {}): SessionSetup => ({
  conditions: conditions(bird, set, 1),
  ...more,
});
const FULL = { ...REST, throttle: 1 };

function thrown(s: Session, wait = 1.2): Session {
  s.input({ command: FULL });
  for (let t = 0; t < wait; t += STEP) s.step();
  s.launch();
  while (s.phase === "hand") s.step();
  return s;
}

function fly(lesson: Lesson, skill: Skill, set = "middle", seed = 1): { result: Progress; session: Session } {
  const s = new Session(bird, {
    conditions: conditions(bird, set, 1, lesson.faults),
    start: lesson.start,
    wind: lesson.wind && { ...lesson.wind, seed },
  });
  if (!lesson.start) thrown(s);
  const judge = lesson.judge();
  const pilot = new Pilot(skill);
  let result: Progress = { done: null, say: "" };
  let seen = 0;
  while (!result.done && s.phase !== "down" && s.flight.t < 150) {
    s.input({ command: pilot.fly(s, judge.show(s)) });
    s.step();
    if (s.trail.length > seen) result = judge.look(s, s.trail[(seen = s.trail.length) - 1]);
  }
  return { result, session: s };
}

describe("throw", () => {
  it("does not depend on the moment within the beat", () => {
    for (const wait of [1.2, 1.24, 1.28, 1.32, 1.36, 1.4]) {
      const s = thrown(new Session(bird, setup("middle")), wait);
      for (let i = 0; i < 3 / STEP; i++) s.step();
      expect(s.phase).toBe("air");
      expect(s.flight.p[2]).toBeGreaterThan(5);
    }
  });
  it("climbs out hands off in every set, then slides into a turn", () => {
    for (const set of Object.keys(bird.sets)) {
      const s = thrown(new Session(bird, setup(set)));
      for (let i = 0; i < 4 / STEP; i++) s.step();
      expect(s.flight.p[2]).toBeGreaterThan(4);
      expect(Math.abs(s.flight.angles()[1])).toBeLessThan(45);
    }
  });
  it("dives with the tail too flat", () => {
    const s = new Session(bird, setup("middle"));
    s.trim.pitch = 8 - bird.throws.middle;
    thrown(s);
    for (let i = 0; i < 3 / STEP; i++) s.step();
    expect(s.touch).not.toBeNull();
  });
});

describe("lessons", () => {
  for (const lesson of LESSONS)
    it(`${lesson.title}: can be passed`, () => {
      expect(fly(lesson, STEADY).result).toMatchObject({ done: "pass" });
    });
  it("are not passed by pushing the sticks from side to side", () => {
    const failed = LESSONS.filter((l) => fly(l, BEGINNER).result.done !== "pass");
    expect(failed.length).toBeGreaterThan(LESSONS.length / 2);
  });
});

describe("wind", () => {
  /** how many of ten winds a good pilot holds level in */
  const held = (speed: number, gusts: number) => {
    const level = LESSONS.find((l) => l.id === "level")!;
    let n = 0;
    for (let seed = 1; seed <= 10; seed++)
      if (fly({ ...level, wind: { speed, from: 0, gusts } }, STEADY, "middle", seed).result.done === "pass") n++;
    return n;
  };
  it("does no harm while it is steady; gusts do", () => {
    expect(held(4, 0)).toBe(10);
    expect(held(4, 0.3)).toBeLessThan(6);
  });
  it("comes last in the lessons, the others are calm", () => {
    expect(LESSONS.filter((l) => l.wind)).toEqual([LESSONS[LESSONS.length - 1]]);
  });
});

describe("words after a crash", () => {
  const crash = (command: typeof FULL) => {
    const s = new Session(bird, setup("middle", { start: { ahead: 40, right: 0, height: 25, heading: 90 } }));
    s.input({ command });
    for (let i = 0; i < 20 / STEP && s.phase !== "down"; i++) s.step();
    return explain(s);
  };
  it("name the dive, the bank and the missing throttle", () => {
    expect(crash({ ...REST, pitch: -1 }).what).toMatch(/dived/);
    expect(crash({ ...FULL, roll: 1 }).what).toMatch(/bank/);
    const weak = new Session(bird, setup("middle"));
    weak.input({ command: { ...REST, throttle: 0.3 } });
    weak.launch();
    for (let i = 0; i < 20 / STEP && weak.phase !== "down"; i++) weak.step();
    expect(explain(weak).what).toMatch(/without full throttle/);
  });
  it("name the trees", () => {
    const s = thrown(new Session(bird, setup("middle", { trees: (x) => x < -12 })));
    for (let i = 0; i < 10 / STEP && s.phase !== "down"; i++) s.step();
    expect(explain(s).title).toBe("In the trees");
  });
});
