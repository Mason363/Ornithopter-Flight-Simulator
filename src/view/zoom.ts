/** How far to zoom in, worked out from the screen and the eye instead of guessed. Angles in degrees. */
import { clamp } from "../model/math.ts";
import type { Zoom } from "../settings/settings.ts";

/** Smallest detail a good eye tells apart: one minute of arc (20/20 on an eye chart). */
export const EYE = 1 / 60;
/** Two dots of the screen are needed to show one detail. */
const DOTS = 2;
const DEG = 180 / Math.PI;

export interface Screen {
  /** the picture, in dots and in metres on the screen */
  dots: number;
  width: number;
  /** eyes to screen, m */
  distance: number;
}

/** Angle the picture fills in front of the pilot's eyes: at this field of view things have their true size. */
export const trueView = (s: Screen): number => 2 * DEG * Math.atan(s.width / 2 / s.distance);

/**
 * Field of view that shows as much as the eye sees outdoors. Two limits: a detail of one minute of arc must cover
 * two dots, and it must be at least as large on the screen as it is outdoors.
 */
export function eyeView(s: Screen): number {
  const dots = 2 * DEG * Math.atan((s.dots / DOTS / 2) * (EYE / DEG));
  return Math.min(dots, trueView(s));
}

/** Widest view that still looks natural. */
export const WIDE = 75;
/** The bird fills at most this share of the picture, so that it can be followed. */
const SHARE = 0.28;

/** Horizontal field of view for a bird of `span` metres at `distance` metres. */
export function view(zoom: Zoom, s: Screen, span: number, distance: number): number {
  const bird = 2 * DEG * Math.atan(span / 2 / Math.max(distance, 0.5));
  const room = bird / SHARE;
  switch (zoom) {
    case "wide":
      return WIDE;
    case "true":
      return clamp(trueView(s), 5, 110);
    case "close":
      return clamp(room, 4, WIDE);
    case "eye":
      return clamp(Math.max(room, eyeView(s)), 4, WIDE);
  }
}

/** Metres on the screen for one CSS pixel when nobody measured it: 1/96 inch on paper, less on laptops and phones. */
export function guessWidth(cssPixels: number, screenPixels: number, touch: boolean): number {
  // a phone is about 7 cm wide, a tablet 20, a laptop 30, a desk screen 55
  const whole = touch ? (screenPixels < 600 ? 0.07 : 0.2) : screenPixels < 1800 ? 0.31 : 0.55;
  return (whole * cssPixels) / Math.max(screenPixels, 1);
}
