# Run file

A recorded flight, from a slow solver or a real bird. The wing is fitted to runs and tested on runs.

`NAME.json`

| Key                       |                                                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `format`, `version`       | `"ornithopter-run"`, `1`                                                                                                     |
| `name`, `bird`            | names that start with `T_` are never fitted                                                                                  |
| `columns`, `rows`, `data` | names in order, number of rows, `"NAME.f32"`                                                                                 |
| `setup`                   | numbers as flown: `load`, `mass` kg, `CdA`, `cg` [x, z], `gears`, `ohm`, `x`, `rint`, `stiff`, `duty_scale`, `soc`, `uneven` |
| `start`                   | `speed`, `pitch`, `bank`, `climb`, `height`, `rate` (crank turns a second), `tail` [right, left]                             |
| `gust`                    | `null` or `{"speed": [x, y, z], "from": s, "length": s}`, speed x (1 - cos) / 2                                              |
| `controls`, `end`         | for people                                                                                                                   |

`NAME.f32`: little-endian float32, row by row, 200 to 400 rows a second.

| Columns                              |                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `t`                                  | s                                                                                                        |
| `x y z`, `vx vy vz`                  | m, m/s: middle of the body without the wings; x to the rear, y right, z up                               |
| `pitch bank head`                    | nose up, right wing down, to the right, deg                                                              |
| `wx wy wz`                           | rolling right, nose up, yawing right, deg/s                                                              |
| `ps om Q`                            | crank rad (0: wings lowest), rad/s, Nm taken by both wings                                               |
| `I Vb soc W`                         | motor A, battery V, charge 0 to 1, battery W                                                             |
| `dR dL`                              | tail halves, rear edge up, deg                                                                           |
| `duty`                               | throttle 0 to 1, end point worked in                                                                     |
| `FRx FRy FRz MRx MRy MRz FLx .. MLz` | optional: what each wing does to the body, N, Nm                                                         |
| `DRx DRy DRz DLx DLy DLz`            | optional: the wings' wash at each tail half, m/s                                                         |
| `P0 .. P6`, `T1 .. T6`               | optional: push per metre on the still middle and the six strips of the right wing, N/m; their twist, deg |
