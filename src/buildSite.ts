import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { DATA_DIR, ROOT } from "./store.js";

/** Copia la web estática y los datos a _site/, que es lo que se publica en GitHub Pages. */
const out = path.join(ROOT, "_site");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(ROOT, "site"), out, { recursive: true });
await cp(path.join(DATA_DIR, "listings.json"), path.join(out, "listings.json")).catch(() => {
  console.warn("Aún no hay data/listings.json: ejecuta `npm run ingest` o `npm run demo`.");
});
await cp(path.join(ROOT, "config", "criterios.json"), path.join(out, "criterios.json"));
console.log(`Web generada en ${out}`);
