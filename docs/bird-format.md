# Bird file

`birds/NAME/bird.json`. Bird, + opens one without rebuilding. SI units, angles in degrees unless noted. Axes: x to the rear, y to the bird's right, z up; places are measured from the spar (x) and the crank axles (z).

Needed:

| Key                       |                                                                                                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`, `version`       | `"ornithopter-bird"`, `1`                                                                                                                                                           |
| `id`, `name`              |                                                                                                                                                                                     |
| `mass`, `cg`              | whole bird; balance point [x, z]                                                                                                                                                    |
| `wing_mass`, `wing_cg`    | the wings' moving parts                                                                                                                                                             |
| `inertia`                 | [Ix, Iy, Iz, Ixz] of the body without the wings, about its own middle                                                                                                               |
| `CdA`                     | drag area of body and rigging                                                                                                                                                       |
| `wing.hinge`, `.n0`, `.R` | hinge [y, z]; spar above it; spar length                                                                                                                                            |
| `wing.strips`             | six per wing: `r` out from the hinge, `dr` width, `c` chord, `m` mass, `mx` `mr` its place                                                                                          |
| `wing.mid`                | the still middle, one side: `y` `dr` `x` `c` `z` `m`                                                                                                                                |
| `wing.flap`               | wing angle over one turn of the crank, rad: sum of a cos(k t) - b sin(k t) for [[a, b], ...], 0 with the wings lowest                                                               |
| `tail`                    | one half: `S` area, `x` `y` `z` its middle, `vee` angle, `a` lift slope, `cn` most push, `soft` speed at which it gives way                                                         |
| `fin`                     | `S` `x` `z` `a` `soft`                                                                                                                                                              |
| `side`                    | what the wind pushes on from the side: [x, z, area times factor]                                                                                                                    |
| `motor`                   | `kv` rpm/V, `ohm`, `x` ohm per rpm, `share` of that loss that comes back as torque, `i0` + `i1` per volt idle amps, `jm` rotor inertia, `ratio` to the crank, `cells`, `mah`, `esc` |
| `cell`                    | `soc`, `volt`: resting volts of one cell                                                                                                                                            |
| `sets`                    | what nobody knows yet, one entry per case: `load` factor on the air's push, `mass`, `CdA`, `gears`, `ohm`, `x`, `rint`, `stiff`, `end`                                              |

Optional: `span`, `about`, `servo` (`speed` deg/s, `gap` deg), `throws` (deg of each tail half: `middle` with the sticks let go, `up` and `down` the ends, `nose` and `roll` what a full stick adds), `launch` (`speed` `pitch` `throttle` `tail`), `radio` (`throttle`: motor 0 to 1 over the left stick, evenly spaced; `lift`: deg both tail halves rise at its bottom, less up to its middle; `switch`: only a switch stops the motor; `lost`: without a signal the motor stops `after` s and the tail goes to `tail`), `hull` (first to touch the ground), `breaks` (m/s, for whatever part comes down faster), `stall`, `wing.spar` (stiffness), `motor.end` (throttle end point), `fit` (see [flight-model.md](flight-model.md)), `shape` (file with its looks).

A smaller or larger bird with the same habits:

```
node tools/bird/scale.ts birds/ornithopter-1390/bird.json 0.7 --cells 2 --id mine > birds/mine/bird.json
```

## Shape file

Optional. Without it a plain bird is drawn from the numbers.

| Key                 |                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `format`, `version` | `"ornithopter-shape"`, `1`                                                                                              |
| `pose`              | how it was drawn: `crank` rad from the wings' lowest point, `flap` rad, `tail` deg                                      |
| `pal`               | colours                                                                                                                 |
| `groups`            | parts that move together: `v` Int16 corners in 1/20 mm, `f` Uint16 triangles, `c` Uint8 colour per triangle, all base64 |
| `joints`            | per group: `turns` `crank`, `flap`, `rod` or `tail`, and where, mm                                                      |
| `plates`            | flat cloth: `group`, `points` mm                                                                                        |
| `battens`           | rods in the sail: [out, back] to [out, back], mm                                                                        |
| `skin`              | colour of the cloth                                                                                                     |
