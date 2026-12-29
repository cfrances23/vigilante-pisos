import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { extractListings, type ExtractedListing } from "./ai/extract.js";
import { mergeExtracted, type MergeResult } from "./core/merge.js";
import { fetchNewEmails } from "./email/gmail.js";
import { htmlToText, parseRawEmail } from "./email/toText.js";
import { extractByRules } from "./rules/extract.js";
import { loadCriteria, loadState, loadStore, saveState, saveStore } from "./store.js";
import type { RawEmail, State } from "./types.js";

/**
 * Uso:
 *   npm run ingest                      -> lee Gmail (necesita GMAIL_USER y GMAIL_APP_PASSWORD)
 *   npm run ingest:file -- correo.eml   -> procesa correos guardados (.eml, .html o .txt)
 * Sin ANTHROPIC_API_KEY extrae con reglas (gratis); con ella, usa Claude.
 *   npm run demo                        -> carga pisos de ejemplo sin Gmail ni Claude
 */
async function main() {
  const args = process.argv.slice(2);
  const criteria = await loadCriteria();
  const store = await loadStore();
  const now = new Date().toISOString();
  const total: MergeResult = { added: [], updated: [], priceDrops: [] };
  let newState: State | null = null;
  const add = (r: MergeResult) => {
    total.added.push(...r.added);
    total.updated.push(...r.updated);
    total.priceDrops.push(...r.priceDrops);
  };

  if (args[0] === "--demo") {
    const rounds = JSON.parse(await readFile(path.join("fixtures", "demo.json"), "utf8")) as {
      date: string;
      listings: ExtractedListing[];
    }[];
    for (const round of rounds) add(mergeExtracted(store, round.listings, criteria, round.date));
  } else {
    let emails: RawEmail[];
    if (args[0] === "--file") {
      emails = await Promise.all(args.slice(1).map(loadEmailFile));
    } else {
      const user = requireEnv("GMAIL_USER");
      const pass = requireEnv("GMAIL_APP_PASSWORD").replace(/\s+/g, "");
      const fetched = await fetchNewEmails(await loadState(), { user, pass });
      emails = fetched.emails;
      // El estado se guarda al final, solo si todo ha ido bien, para no perder correos.
      newState = fetched.state;
    }
    // Gratis por defecto (reglas). Con ANTHROPIC_API_KEY, usa Claude.
    const useAI = Boolean(process.env.ANTHROPIC_API_KEY);
    console.log(`${emails.length} correo(s) de portales por procesar · modo: ${useAI ? "IA (Claude)" : "reglas (gratis)"}`);
    for (const email of emails) {
      const items = useAI ? await extractListings(email, criteria) : extractByRules(email, criteria);
      // Sin asunto ni remitente: los registros de un repo público los puede ver cualquiera.
      console.log(`- correo: ${items.length} piso(s)`);
      add(mergeExtracted(store, items, criteria, now));
    }
  }

  store.updatedAt = now;
  await saveStore(store);
  if (newState) await saveState(newState);

  const added = new Set(total.added);
  console.log(
    `\nNuevos: ${added.size} · Actualizados: ${new Set(total.updated).size} · Bajadas: ${total.priceDrops.length}`,
  );
  for (const d of total.priceDrops) console.log(`  ↓ ${d.key}: ${d.from} € -> ${d.to} €`);
}

async function loadEmailFile(file: string): Promise<RawEmail> {
  const content = await readFile(file);
  if (file.endsWith(".eml")) return parseRawEmail(content, path.basename(file));
  const raw = content.toString("utf8");
  return {
    id: path.basename(file),
    from: "",
    subject: path.basename(file),
    date: new Date().toISOString(),
    text: file.endsWith(".html") ? htmlToText(raw) : raw,
  };
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Falta la variable de entorno ${name} (ver .env.example)`);
    process.exit(1);
  }
  return v;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
