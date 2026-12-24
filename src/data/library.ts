/** Birds and fields: those that come with the simulator, and those the pilot adds, which stay in this browser. */
import { readBird, type Bird } from "../model/bird.ts";
import { readField, type Field } from "../view/field.ts";
import { readShape, type Shape } from "../view/shape.ts";

const birdFiles = import.meta.glob<Bird>("/birds/*/bird.json", { eager: true, import: "default" });
const shapeFiles = import.meta.glob<string>("/birds/*/shape.json", { eager: true, import: "default", query: "?raw" });
const fieldFiles = import.meta.glob<Field>("/fields/*/field.json", { eager: true, import: "default" });
const photoFiles = import.meta.glob<string>("/fields/*/*.{jpg,jpeg,png,webp}", {
  eager: true,
  import: "default",
  query: "?url",
});

export interface BirdEntry {
  bird: Bird;
  shape: Shape | null;
  own: boolean;
}
export interface FieldEntry {
  field: Field;
  /** address of the photo, or the photo itself */
  photo: string | Blob | null;
  own: boolean;
}

export const birds = new Map<string, BirdEntry>();
export const fields = new Map<string, FieldEntry>();

for (const [path, data] of Object.entries(birdFiles)) {
  const bird = readBird(data);
  const shape = bird.shape ? shapeFiles[path.replace("bird.json", bird.shape)] : undefined;
  birds.set(bird.id, { bird, shape: shape ? readShape(JSON.parse(shape)) : null, own: false });
}
for (const [path, data] of Object.entries(fieldFiles)) {
  const field = readField(data);
  const photo = field.photo ? photoFiles[path.replace("field.json", field.photo)] : null;
  fields.set(field.id, { field, photo: photo ?? null, own: false });
}

// what the pilot added: one small database, kept by the browser
const NAME = "ornithopter-flight-simulator";
type Kind = "birds" | "fields";
type Stored = { id: string; bird: Bird; shape: Shape | null } | { id: string; field: Field; photo: Blob | null };

function open(): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("birds", { keyPath: "id" });
      r.result.createObjectStore("fields", { keyPath: "id" });
    };
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error ?? new Error("The browser keeps no files here."));
  });
}
async function work<T>(kind: Kind, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((done, fail) => {
      const r = f(db.transaction(kind, mode).objectStore(kind));
      r.onsuccess = () => done(r.result);
      r.onerror = () => fail(r.error ?? new Error("The browser could not keep this file."));
    });
  } finally {
    db.close();
  }
}

/** Brings back what was added before. Private windows keep nothing: then there is just less to choose. */
export async function loadOwn(): Promise<void> {
  try {
    for (const b of (await work("birds", "readonly", (s) => s.getAll())) as Stored[])
      if ("bird" in b) birds.set(b.id, { bird: readBird(b.bird), shape: b.shape, own: true });
    for (const f of (await work("fields", "readonly", (s) => s.getAll())) as Stored[])
      if ("field" in f) fields.set(f.id, { field: readField(f.field), photo: f.photo, own: true });
  } catch (e) {
    console.info("Own birds and fields are not kept in this browser.", e);
  }
}

export async function addBird(data: unknown, shape: Shape | null = null): Promise<Bird> {
  const bird = readBird(data);
  if (birds.get(bird.id)?.own === false)
    throw new Error(`A bird with the id "${bird.id}" comes with the simulator. Change "id".`);
  shape ??= birds.get(bird.id)?.shape ?? null;
  birds.set(bird.id, { bird, shape, own: true });
  await work("birds", "readwrite", (s) => s.put({ id: bird.id, bird, shape })).catch(() => undefined);
  return bird;
}
export async function addField(field: Field, photo: Blob | null): Promise<void> {
  fields.set(field.id, { field, photo, own: true });
  await work("fields", "readwrite", (s) => s.put({ id: field.id, field, photo })).catch(() => undefined);
}
export async function drop(kind: Kind, id: string): Promise<void> {
  const list = kind === "birds" ? birds : fields;
  if (!list.get(id)?.own) return;
  list.delete(id);
  await work(kind, "readwrite", (s) => s.delete(id)).catch(() => undefined);
}

export async function picture(photo: string | Blob): Promise<HTMLImageElement> {
  const url = typeof photo === "string" ? photo : URL.createObjectURL(photo);
  try {
    const i = new Image();
    i.src = url;
    await i.decode();
    return i;
  } catch {
    throw new Error("The field's photo could not be opened. Use a jpg or png that shows all 360 x 180 degrees.");
  } finally {
    if (typeof photo !== "string") setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
