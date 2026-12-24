/** Which bird is flown today: one of its sets, or a random one with small building faults. */
import type { Bird, Case } from "../model/bird.ts";
import { random } from "../model/math.ts";
import type { Setup } from "../model/flight.ts";

export interface Faults {
  /** balance point behind (+) or in front (-) of where it should be, mm */
  balance: number;
  /** right wing pushes more by this share, the left less */
  uneven: number;
  /** tail halves off, degrees: right, left */
  trim: [number, number];
}
export const NO_FAULTS: Faults = { balance: 0, uneven: 0, trim: [0, 0] };

export interface Conditions {
  case: Case;
  faults: Faults;
}

/** How far a careful builder may be off. Estimates: nobody has measured these. */
const MOST = { balance: 6, uneven: 0.05, trim: 3 };

export function conditions(bird: Bird, set: string, seed: number, faults: Faults = NO_FAULTS): Conditions {
  if (set !== "random") return { case: bird.sets[set] ?? Object.values(bird.sets)[0], faults };
  const next = random(seed);
  const sets = Object.values(bird.sets);
  const a = sets[Math.floor(next() * sets.length)];
  const b = sets[Math.floor(next() * sets.length)];
  const f = next();
  const mix = (k: keyof Case, plain = 1) => {
    const [x, y] = [a[k], b[k]].map((v) => (typeof v === "number" ? v : plain));
    return x + (y - x) * f;
  };
  const off = () => 2 * next() - 1;
  return {
    case: {
      label: "Random",
      load: mix("load"),
      mass: mix("mass"),
      CdA: mix("CdA", bird.CdA),
      gears: mix("gears"),
      ohm: mix("ohm"),
      rint: mix("rint", 0.03),
      x: mix("x", bird.motor.x),
      stiff: mix("stiff"),
      end: mix("end", bird.motor.end),
      usable: mix("usable"),
    },
    faults: {
      balance: MOST.balance * off(),
      uneven: MOST.uneven * off(),
      trim: [MOST.trim * off(), MOST.trim * off()],
    },
  };
}

export function flightSetup(bird: Bird, c: Conditions, soc: number): Setup {
  return {
    case: c.case,
    soc,
    cg: [bird.cg[0] + c.faults.balance / 1000, bird.cg[1]],
    uneven: c.faults.uneven,
    trimError: c.faults.trim,
  };
}
