import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Criteria, State, Store } from "./types.js";

export const ROOT = process.cwd();
// `npm run demo` usa una carpeta aparte para no mezclar pisos inventados con los reales.
export const DATA_DIR = path.join(ROOT, process.env.DATA_DIR ?? "data");
const LISTINGS = path.join(DATA_DIR, "listings.json");
const STATE = path.join(DATA_DIR, "state.json");

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw e;
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

export const loadStore = () => readJson<Store>(LISTINGS, { updatedAt: null, listings: {} });
export const saveStore = (s: Store) => writeJson(LISTINGS, s);
export const loadState = () => readJson<State>(STATE, { uidValidity: null, lastUid: 0 });
export const saveState = (s: State) => writeJson(STATE, s);
export const loadCriteria = () => readJson<Criteria>(path.join(ROOT, "config", "criterios.json"), null as never);
