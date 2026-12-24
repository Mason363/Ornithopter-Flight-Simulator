# Flight model

`src/model/flight.ts`. 500 steps a second, no clock and no random numbers inside: the same sticks give the same flight.

Eleven unknowns, solved together in every step: three ways to go, three to turn, the crank, the bending of both spars, the twist of both wings.

| Part                 | How                                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wings                | a still middle and six strips a side. Each strip feels its own wind three quarters back along its chord and the wash of all others (lifting line). The push follows a change with a delay (Wagner). Some pull stays at the front edge |
| Air carried along    | a mass that counts only square to each strip; it couples body, crank, spar and twist                                                                                                                                                  |
| Cloth                | bellies up under load, which adds push; the wing twists against a spring that stiffens                                                                                                                                                |
| Still wing           | stalls; the push levels off at `stall.cn`. A beating wing holds on longer                                                                                                                                                             |
| Flat through the air | a wing moved flat, as in the hand, meets the drag of a plate                                                                                                                                                                          |
| Tail                 | each half in the wash the wings shed a moment before, on their way to the tail                                                                                                                                                        |
| Body, fin            | drag, side push at several places, fin that gives way at speed                                                                                                                                                                        |
| Motor                | volts, copper, a loss that grows with speed, idle amps, gears that eat a share each way, pack that sags and empties                                                                                                                   |
| Ground               | springy, damped points at nose, belly, tail, fin and wing tips                                                                                                                                                                        |
| Radio                | 40 ms delay, servo speed and dead gap                                                                                                                                                                                                 |

## Fit

About thirty numbers per bird say how strips and cloth answer the air (`fit`). They come from flights of a slow solver that follows the cloth node by node:

```
npm run fit -- birds/NAME/bird.json RUNS_FOLDER
npm run compare -- birds/NAME/bird.json RUNS_FOLDER
```

1. Loads: the model is led along the recorded path and must give the same push, twist and wash.
2. Free: it is let go for .35 s, then 1.8 s, and must stay on the path.

`compare` flies the kept-back runs from start to end with the recorded sticks and lists both.

## Limits

- The solver itself has not been tested against this bird in the air. No part of the model has.
- Stall of the still wing, radio delay, ground and building faults are estimates, set to the hard side.
- One twist and one bend per wing: the cloth's flutter between the battens is not there.
