/**
 * Makes a recorded flight small enough to keep with the tests: only the columns the model needs, every other row.
 *
 *   node tools/fit/slim.ts RUN.json OUT_FOLDER
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NEEDED, Run } from "./runs.ts";

const [file, folder] = process.argv.slice(2);
if (!file || !folder) {
  console.error("node tools/fit/slim.ts RUN.json OUT_FOLDER");
  process.exit(1);
}
const run = new Run(file);
const rows = Math.ceil(run.rows / 2);
const data = new Float32Array(rows * NEEDED.length);
for (let k = 0; k < rows; k++) NEEDED.forEach((c, i) => (data[k * NEEDED.length + i] = run.at(2 * k, c)));
mkdirSync(folder, { recursive: true });
const { name } = run.file;
const small = { ...run.file, columns: NEEDED, rows, data: `${name}.f32` };
writeFileSync(join(folder, `${name}.json`), JSON.stringify(small) + "\n");
writeFileSync(join(folder, `${name}.f32`), new Uint8Array(data.buffer));
