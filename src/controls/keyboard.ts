/** Keys as sticks: a short press is a small movement, a long one a full stick. */
import { clamp } from "../model/math.ts";
import type { Command } from "../model/radio.ts";

export type KeyStick = "rollRight" | "rollLeft" | "noseUp" | "noseDown" | "yawRight" | "yawLeft" | "more" | "less";
export const KEY_STICKS: [KeyStick, string][] = [
  ["more", "Throttle up"],
  ["less", "Throttle down"],
  ["rollLeft", "Turn left"],
  ["rollRight", "Turn right"],
  ["noseUp", "Nose up (pull)"],
  ["noseDown", "Nose down (push)"],
  ["yawLeft", "Rudder left"],
  ["yawRight", "Rudder right"],
];

/** Stick travel a second while a key is down, and on the way back. */
const OUT = 3.5;
const BACK = 7;
const THROTTLE = 0.8;

export class KeySticks {
  readonly command: Command = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  most = 0.7;
  step(dt: number, down: (k: KeyStick) => boolean): void {
    const c = this.command;
    const move = (x: number, plus: KeyStick, minus: KeyStick) => {
      const goal = ((down(plus) ? 1 : 0) - (down(minus) ? 1 : 0)) * this.most;
      const speed = (goal && Math.sign(goal) === Math.sign(x || goal) ? OUT * this.most : BACK * this.most) * dt;
      return x + clamp(goal - x, -speed, speed);
    };
    c.roll = move(c.roll, "rollRight", "rollLeft");
    c.pitch = move(c.pitch, "noseUp", "noseDown");
    c.yaw = move(c.yaw, "yawRight", "yawLeft");
    c.throttle = clamp(c.throttle + ((down("more") ? 1 : 0) - (down("less") ? 1 : 0)) * THROTTLE * dt, 0, 1);
  }
}
