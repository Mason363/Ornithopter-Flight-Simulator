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

|                         |                                                                           |
| ----------------------- | ------------------------------------------------------------------------- |
| Radio with USB joystick | plug in, switch on, move a stick, then Menu > Controls > Calibrate        |
| Game controller         | the same                                                                  |
| Mouse, touch            | drag to steer; two sticks on a touch screen, modes 1 to 4                 |
| Keys                    | W S throttle, arrows turn and nose, Space throw, R again, Z zoom, P pause |

Every axis, switch and key can be set. A tail mixed in the radio is noticed and not mixed twice.

## Lessons

Launch, level flight, turns, coming back, motor off, landing, trimming, a whole first flight. Each says what counts as a pass and, after a crash, what went wrong.

## Add a bird or a field

Both are files, added in the menu: [bird format](docs/bird-format.md), [field format](docs/field-format.md). A field can be your own 360 degree photo.

## How true it is

The [flight model](docs/flight-model.md) is fitted to a slow solver, not to real flights. `npm run compare` lists both side by side.

## Licences

- Code, birds: GPL-3.0
- [three.js](https://threejs.org): MIT
- Photo of the field: [Autumn Park](https://polyhaven.com/a/autumn_park), Poly Haven, CC0
