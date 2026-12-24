# Ornithopter Flight Simulator

Practise flying an RC ornithopter before you throw it. You stand on the field, the bird flies around you.

![The bird over the field, seen by the pilot](docs/picture.jpg)

**Provisional:** the bird's flight numbers are not final. It climbs and glides better than it should.

## Run

Node 22.18 or newer.

```
npm ci
npm run dev      # http://localhost:5173
npm run build    # dist/web, and dist/offline: one page that opens by double click
npm run check    # format, lint, types, tests
```

## Controls

|                         |                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------- |
| Radio with USB joystick | plug in, switch on, move a stick, press the radio sign, follow the sticks          |
| Game controller         | plug in, move a stick                                                              |
| Mouse, touch            | drag to steer; two sticks on a touch screen, modes 1 to 4                          |
| Keys                    | W S throttle, arrows turn and nose, Space throw, X motor, R again, Z zoom, P pause |
| Next flight             | by itself after 3 s, or throttle down and up                                       |

Every axis, switch and key can be set. A tail mixed in the radio is noticed and not mixed twice.

Left stick down is the slow beat: that is how it comes down. The motor switch is for the grass.

## Lessons

Launch, level flight, slow beat, landing, a first flight, turns, coming back, trimming, a dead motor, a whole flight, wind with gusts. `?` says what counts as a pass and, after a crash, what to do better.

## Add a bird or a field

Both are files, added in the menu: [bird format](docs/bird-format.md), [field format](docs/field-format.md). A field can be your own 360 degree photo.

## Another language

Copy `src/text/en.ts`, translate it, add it in `src/text/index.ts`.

## How true it is

The [flight model](docs/flight-model.md) is fitted to a slow solver, not to real flights. `npm run compare` lists both side by side.

## Licences

- Code, birds: GPL-3.0
- [three.js](https://threejs.org): MIT
- Photo of the field: [Autumn Park](https://polyhaven.com/a/autumn_park), Poly Haven, CC0
