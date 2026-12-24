# Field file

`fields/NAME/field.json`, with its photo next to it. Menu, Field, Add photo does all of this in the app; Set up, Save as file gives the numbers.

| Key                   |                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------- |
| `format`, `version`   | `"ornithopter-field"`, `1`                                                                  |
| `id`, `name`, `about` |                                                                                             |
| `photo`               | equirectangular picture, 360 x 180 degrees, twice as wide as high; none: the field is drawn |
| `horizon`             | height of the true horizon in it, 0 top to 1 bottom                                         |
| `ahead`               | where ahead lies, 0 left edge to 1 right edge                                               |
| `eyes`                | height of the camera above the ground, m                                                    |
| `sun`                 | [degrees right of ahead, degrees up]                                                        |
| `clear`               | share of the light that comes straight from the sun                                         |
| `trees`               | what stands around: [degrees right of ahead, metres away, degrees high], ...                |
| `source`, `licence`   | of the photo                                                                                |

Flat ground is assumed. The scale comes from `eyes`: far ground that lies one degree under the horizon is 57 times that height away.
