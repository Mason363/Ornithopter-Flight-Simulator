/** Falls of every kind end where the bird fell, the motor still on. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readBird } from "../src/model/bird.ts";
import { STEP } from "../src/model/flight.ts";
import { conditions } from "../src/sim/conditions.ts";
import { REST, Session } from "../src/sim/session.ts";

const bird = readBird(JSON.parse(readFileSync("birds/ornithopter-1390/bird.json", "utf8")));

for (const set of Object.keys(bird.sets))
  it(`a fall ends on the spot: ${set}`, () => {
    for (const from of [1, 2, 4])
      for (const [roll, pitch] of [
        [1, 0],
        [-1, 0],
        [1, 1],
        [0, -1],
      ]) {
        const s = new Session(bird, { conditions: conditions(bird, set, 1) });
        s.input({ command: { ...REST, throttle: 1 } });
        for (let t = 0; t < 1.2; t += STEP) s.step();
        s.launch();
        let at = 0;
        let most = 0;
        while (s.phase !== "down" && s.flight.t < 30) {
          if (s.flight.t > from) s.input({ command: { yaw: 0, throttle: 1, roll, pitch } });
          s.step();
          const speed = Math.hypot(...s.flight.v);
          if (s.touch) most = Math.max(most, speed);
          else at = speed;
        }
        if (s.touch) expect(s.ending).not.toBe("lost");
        // nothing on the ground makes it faster
        expect(most).toBeLessThan(at + 3);
      }
  });
