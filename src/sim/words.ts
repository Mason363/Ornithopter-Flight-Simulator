/** What happened, in plain words: one line on what, one on what to do next time. */
import type { Bird } from "../model/bird.ts";
import type { Sample, Session } from "./session.ts";

export interface Words {
  title: string;
  what: string;
  next: string;
}

const last = (trail: Sample[], seconds: number) => {
  const end = trail[trail.length - 1].t;
  return trail.filter((s) => s.t >= end - seconds);
};

/** How often the turn stick went from clearly one side to clearly the other. */
export function swings(trail: Sample[]): number {
  let n = 0;
  let side = 0;
  for (const s of trail) {
    const r = s.command.roll + s.command.yaw;
    const now = r > 0.35 ? 1 : r < -0.35 ? -1 : 0;
    if (now && now !== side) {
      if (side) n++;
      side = now;
    }
  }
  return n;
}

function why(session: Session): [string, string] {
  // the moments before it touched, not the slide after
  const t = session.touch?.t ?? Infinity;
  const trail = session.trail.filter((s) => s.t <= t);
  if (trail.length < 4)
    return ["It hit the ground straight from the hand.", "Full throttle first, then throw it level."];
  const end = last(trail, 2.5);
  const now = trail[trail.length - 1];
  const full = Math.max(...trail.slice(0, 20).map((s) => s.command.throttle));
  if (now.t < 3 && !session.setup.start && full < 0.8)
    return ["It was thrown without full throttle.", "Throttle all the way up, then throw."];
  const steep = Math.max(...end.map((s) => Math.abs(s.bank)));
  const fighting = swings(last(trail, 6)) >= 4;
  const toward = end.filter((s) => {
    // flying to the pilot, and the stick pushed the bank further
    const [x, y] = s.p;
    const h = (s.heading * Math.PI) / 180;
    const home = (x * -Math.cos(h) + y * Math.sin(h)) / Math.max(Math.hypot(x, y), 1);
    return home < -0.6 && s.bank * s.command.roll > 5;
  }).length;
  if (toward > end.length * 0.35)
    return [
      "It came toward you and the stick went the wrong way.",
      "Coming toward you, push the stick to the side of the low wing.",
    ];
  if (fighting)
    return [
      "The sticks went from side to side and made it swing more.",
      "Small movements. Let go, wait a second, then look.",
    ];
  if (steep > 60)
    return [
      `The bank grew to ${Math.round(Math.min(steep, 180))} degrees and it fell out of the turn.`,
      "Stay below 40 degrees. Take the bank out early, then pull a little.",
    ];
  const low = Math.min(...end.map((s) => s.pitch));
  const high = Math.max(...last(trail, 5).map((s) => s.pitch));
  if (high > 45 && low < 10)
    return [
      "The nose went too high, it lost its speed and dropped.",
      "Let the stick go when the nose rises past 30 degrees.",
    ];
  const pushed = end.reduce((s, q) => s + q.command.pitch, 0) / end.length;
  if (low < -25)
    return pushed < -0.2
      ? ["The stick was pushed forward and it dived.", "Pull gently as soon as the nose drops."]
      : ["It dived and was not pulled out in time.", "Level the wings first, then pull gently. More height helps."];
  if (now.command.throttle < 0.35)
    return [
      "It sank with the motor low.",
      "Without power it comes down fast. Add throttle, or pull a little just before the grass.",
    ];
  if (now.soc < 0.08) return ["The pack was empty.", "Land after the time in the bird's data, not when it gets weak."];
  if (now.command.throttle < 0.8)
    return ["There was not enough throttle to stay up.", "More throttle when it sinks, less when it climbs."];
  return [
    "It sank into the ground with the motor running.",
    "Pull a little and keep the wings level; turns cost height.",
  ];
}

export function explain(session: Session): Words {
  const s = session;
  const hit = s.touch ? `${s.touch.hit.toFixed(1)} m/s` : "";
  switch (s.ending) {
    case "landed":
      if (!s.setup.start && s.touch && s.touch.t < 4) {
        const [what, next] = why(s);
        return { title: "Down at once", what: `${what} Nothing broken.`, next };
      }
      return {
        title: "Landed",
        what: `Touched down at ${hit}, nothing broken.`,
        next: s.touch && s.touch.hit > s.bird.breaks / 2 ? "Softer: pull a little just before the grass." : "",
      };
    case "trees":
      return {
        title: "In the trees",
        what: "It flew into the trees.",
        next: "Turn back sooner. Keep it in front of you, within 60 m.",
      };
    case "lost":
      return { title: "Too far away", what: "Nobody can see its bank from there.", next: "Turn back at 60 m." };
    case "hard":
    case "broken": {
      const [what, next] = why(s);
      const how =
        s.ending === "broken" ? `Hit at ${hit}; it breaks above ${broken(s.bird)}.` : `Hit at ${hit}, it holds that.`;
      return { title: s.ending === "broken" ? "Broken" : "Hard landing", what: `${what} ${how}`, next };
    }
    default:
      return { title: "", what: "", next: "" };
  }
}
const broken = (b: Bird) => `${b.breaks.toFixed(1)} m/s`;
