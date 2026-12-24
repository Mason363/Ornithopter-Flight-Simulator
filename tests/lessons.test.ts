/** Scripted pilots fly the lessons through the same code as people do. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readBird } from "../src/model/bird.ts";
import { STEP } from "../src/model/flight.ts";
import { conditions } from "../src/sim/conditions.ts";
import { LESSONS, type Lesson, type Progress } from "../src/sim/lessons.ts";
import { BEGINNER, Pilot, STEADY, type Skill } from "../src/sim/pilots.ts";
import { REST, Session, type SessionSetup } from "../src/sim/session.ts";
import { report } from "../src/sim/report.ts";
import { en } from "../src/text/en.ts";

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
    dies: lesson.dies?.[0],
  });
  if (!lesson.start) thrown(s);
  const judge = lesson.judge();
  const pilot = new Pilot(skill);
  let result: Progress = { done: null };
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
    it(`${lesson.id}: can be passed`, () => {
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

describe("coming down", () => {
  /** From 25 m, wings held level, the left stick at the bottom after a second. */
  const down = (set: string, change: (s: Session) => void = () => undefined, pitch = 0) => {
    const s = new Session(bird, setup(set, { start: { ahead: 0, right: 0, height: 25, heading: 0 } }));
    while (!s.touch && s.flight.t < 40) {
      const late = s.flight.t > 1;
      if (late) change(s);
      const roll = Math.max(-1, Math.min(1, -s.flight.angles()[1] / 50));
      s.input({ command: { ...REST, roll, pitch: late ? pitch : 0, throttle: late ? 0 : 0.66 } });
      s.step();
    }
    return s;
  };
  it("on the slow beat is soft in every set", () => {
    for (const set of Object.keys(bird.sets)) {
      const s = down(set);
      expect(s.touch!.hit).toBeLessThan(bird.breaks);
      expect(s.touch!.sink).toBeLessThan(4.5);
    }
  });
  it("without the motor is faster", () => {
    const cut = down("middle", (s) => (s.run = false));
    expect(cut.touch!.sink).toBeGreaterThan(1.5 * down("middle").touch!.sink);
  });
  it("a lost signal stops the motor after its time and raises the tail", () => {
    const s = down("middle", (s) => (s.lost = true));
    expect(s.servos.throttle).toBe(0);
    expect(s.servos.angle[0]).toBeCloseTo(bird.radio.lost.tail, 0);
  });
  it("on the grass counts only with the motor off", () => {
    const land = LESSONS.find((l) => l.id === "land")!;
    const show = land.judge().show;
    const careless: Lesson = { ...land, judge: () => ({ ...land.judge(), show: (s) => ({ ...show(s), off: false }) }) };
    expect(fly(careless, STEADY).result).toEqual({ done: "fail", miss: "on" });
  });
});

describe("after a flight", () => {
  const crash = (command: typeof FULL, trim = 0) => {
    const s = new Session(bird, setup("middle", { start: { ahead: 40, right: 0, height: 25, heading: 90 } }));
    s.trim.pitch = trim;
    s.input({ command });
    for (let i = 0; i < 20 / STEP && s.phase !== "down"; i++) s.step();
    return s;
  };
  it("says what to do better: the dive, the bank, the missing throttle", () => {
    expect(report(crash({ ...FULL, pitch: -1 }, -10))?.tip).toBe("push");
    expect(report(crash({ ...FULL, roll: 1 }))?.tip).toBe("bank");
    const weak = new Session(bird, setup("middle"));
    weak.input({ command: { ...REST, throttle: 0.3 } });
    weak.launch();
    for (let i = 0; i < 20 / STEP && weak.phase !== "down"; i++) weak.step();
    expect(report(weak)?.tip).toBe("throttleFirst");
    const cut = new Session(bird, setup("middle", { start: { ahead: 40, right: 0, height: 25, heading: 90 } }));
    cut.run = false;
    while (cut.phase !== "down") cut.step();
    expect(report(cut)?.tip).toBe("cut");
  });
  it("names the part that hit first and only what hit too fast", () => {
    const s = crash({ ...FULL, pitch: -1 }, -10);
    const r = report(s)!;
    expect(r.ending).toBe("broken");
    expect(r.broken[0]).toBe(s.touch!.part);
    for (const p of r.broken) expect(s.flight.hits.get(p)).toBeGreaterThan(bird.breaks);
    expect(new Set(r.broken).size).toBe(r.broken.length);
  });
  it("breaks the spar on the side it rolled to", () => {
    expect(report(crash({ ...FULL, roll: 1 }))?.broken).toContain("right wing");
    expect(report(crash({ ...FULL, roll: -1 }))?.broken).toContain("left wing");
  });
  it("breaks nothing in a landing", () => {
    const { session } = fly(
      LESSONS.find((l) => l.id === "land")!,
      STEADY,
    );
    expect(report(session)).toMatchObject({ ending: "landed", broken: [] });
  });
  it("ends in the trees", () => {
    const s = thrown(new Session(bird, setup("middle", { trees: (x) => x < -12 })));
    expect(report(s)).toBeNull();
    for (let i = 0; i < 10 / STEP && s.phase !== "down"; i++) s.step();
    expect(report(s)).toMatchObject({ ending: "trees", broken: [], tip: "near" });
  });
});

describe("words", () => {
  const words = (s: string) => s.split(/\s+/).length;
  it("are three at most in names, parts and reasons", () => {
    const short = [en.misses, en.parts, en.endings, en.signs].flatMap((o) => Object.values(o));
    short.push(...Object.values(en.course).map((c) => c.title));
    expect(short.filter((s) => words(s) > 3)).toEqual([]);
  });
  it("are four at most in the calibration", () => {
    expect(Object.values(en.moves).filter((s) => words(s) > 4)).toEqual([]);
  });
});
