import type { ExtractedListing } from "../ai/extract.js";
import { matchZone } from "../core/criteria.js";
import { identify, unwrapTrackingUrl } from "../core/ids.js";
import type { Criteria, RawEmail } from "../types.js";

/**
 * Extractor gratuito, sin IA: busca los enlaces a anuncios en el correo y lee
 * precio, m², habitaciones, etc. del texto que rodea cada enlace.
 */

const URL_RE = /https?:\/\/[^\s\]\)>"']+/g;
const LISTING_URL_RE = /idealista\.com\/(?:[a-z]{2}\/)?inmueble\/\d+|fotocasa\.es\/[^\s\]]*?\/\d{6,}\/d|habitaclia\.com\/[^\s\]?]*?-i\d{6,}|pisos\.com\/comprar\/[^\s\]?]*?-\d{6,}/i;
const MAX_BLOCK = 1500;

const FLAG_WORDS: [RegExp, string][] = [
  [/nuda propiedad/i, "Nuda propiedad"],
  [/okupad|ocupad[oa] ilegal|sin posesi[oó]n/i, "Okupado / sin posesión"],
  [/subasta/i, "Subasta"],
  [/cesi[oó]n de remate/i, "Cesión de remate"],
  [/alquiler con opci[oó]n a compra/i, "Alquiler con opción a compra"],
  [/solo inversores|s[oó]lo inversores|inversi[oó]n con inquilino|alquilad[oa] con inquilino/i, "Para inversores / con inquilino"],
  [/usufructo/i, "Usufructo"],
];

/** "325.000" | "325 000" | "325000" -> 325000 */
function toNumber(s: string): number {
  return Number(s.replace(/[.\s\u00a0]/g, "").replace(",", "."));
}

function findAll(re: RegExp, text: string): RegExpExecArray[] {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  return [...text.matchAll(g)];
}

export function parseBlock(block: string) {
  const text = block.replace(URL_RE, " ").replace(/\[\s*\]/g, " ");

  const prices = findAll(/(\d{1,3}(?:[.\s\u00a0]\d{3})+|\d{5,7})\s?(?:€|eur\b|euros)/i, text)
    .map((m) => toNumber(m[1]!))
    .filter((n) => n >= 20_000 && n <= 5_000_000);
  const isDrop = /baj(?:ado|ada|a de precio)|rebaj/i.test(text);
  let price = prices[0] ?? null;
  let previousPrice: number | null = null;
  if (prices.length >= 2 && (isDrop || /antes/i.test(text))) {
    price = Math.min(prices[0]!, prices[1]!);
    previousPrice = Math.max(prices[0]!, prices[1]!);
  }

  const m2 = text.match(/(\d{2,4})(?:[.,]\d+)?\s?m(?:²|2|\s?cuadrados)/i);
  const rooms = text.match(/(\d{1,2})\s?(?:hab\b|hab\.|habs?\.?\b|habitaci|dormitorio|dorm\.)/i);
  const baths = text.match(/(\d{1,2})\s?baños?/i);
  const floor = text.match(/\b(planta\s?\d{1,2}ª?|\d{1,2}ª\s?planta|bajo|entreplanta|[aá]tico)\b/i);

  const negLift = /sin ascensor/i.test(text);
  const negPool = /sin piscina/i.test(text);

  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 8 && !/^\d/.test(l) && !/€|m²|m2\b/i.test(l));

  return {
    title: (lines[0] ?? "Anuncio").slice(0, 140),
    price,
    previousPrice,
    m2: m2 ? Number(m2[1]) : null,
    rooms: rooms ? Number(rooms[1]) : null,
    baths: baths ? Number(baths[1]) : null,
    floor: floor ? floor[1]! : null,
    hasPool: negPool ? false : /piscina/i.test(text) ? true : null,
    hasLift: negLift ? false : /ascensor/i.test(text) ? true : null,
    hasParking: /garaje|parking|plaza de aparcamiento/i.test(text) ? true : null,
    newBuild: /obra nueva|promoci[oó]n|a estrenar/i.test(text) ? true : null,
    hasTerrace: /terraza/i.test(text),
    hasStorage: /trastero/i.test(text),
    flags: FLAG_WORDS.filter(([re]) => re.test(text)).map(([, label]) => label),
    isDrop,
    text,
  };
}

/** Nota de 0 a 10 calculada con reglas fijas a partir de tus criterios. */
export function ruleScore(
  p: ReturnType<typeof parseBlock>,
  zone: string | null,
  c: Criteria,
): { score: number; pros: string[]; cons: string[] } {
  const pros: string[] = [];
  const cons: string[] = [];
  let s = 5;

  if (zone) s += 1;
  else cons.push("Fuera de tus zonas");

  if (p.m2 != null) {
    if (p.m2 < c.metrosMinimos) { s -= 3; cons.push(`Solo ${p.m2} m²`); }
    else if (p.m2 >= c.metrosMinimos + 20) { s += 1; pros.push(`${p.m2} m²`); }
    else s += 0.5;
  }
  if (p.rooms != null) {
    if (p.rooms < c.habitacionesMinimas) { s -= 3; cons.push(`Solo ${p.rooms} habitación`); }
    else if (p.rooms >= c.habitacionesPreferidas) { s += 1.5; pros.push(`${p.rooms} habitaciones`); }
  }
  if (p.hasPool === true) { s += 1; pros.push("Piscina"); }
  if (p.hasPool === false && c.piscinaObligatoria) { s -= 3; cons.push("Sin piscina"); }
  if (p.hasParking) { s += 0.5; pros.push("Garaje"); }
  if (p.hasTerrace) { s += 0.5; pros.push("Terraza"); }
  if (p.hasStorage) s += 0.25;
  if (p.hasLift === false) { s -= 1; cons.push("Sin ascensor"); }
  if (p.floor && /^bajo$/i.test(p.floor)) { s -= 0.5; cons.push("Bajo"); }
  if (c.precioMaximo != null && p.price != null && p.price > c.precioMaximo) { s -= 3; cons.push("Por encima del presupuesto"); }
  if (p.isDrop && p.previousPrice && p.price) pros.unshift(`Ha bajado ${(p.previousPrice - p.price).toLocaleString("es-ES")} €`);
  if (p.flags.length) { s = Math.min(s, 1); cons.push(...p.flags); }

  return { score: Math.max(0, Math.min(10, Math.round(s))), pros: pros.slice(0, 3), cons: cons.slice(0, 3) };
}

export function extractByRules(email: RawEmail, c: Criteria): ExtractedListing[] {
  // Primera aparición de cada anuncio en el texto
  const firsts: { key: string; url: string; index: number }[] = [];
  const seen = new Set<string>();
  for (const m of email.text.matchAll(URL_RE)) {
    const url = unwrapTrackingUrl(m[0]);
    if (!LISTING_URL_RE.test(url)) continue;
    const id = identify(url, { portal: "otro", title: "", m2: null, rooms: null, zone: null });
    if (seen.has(id.key)) continue;
    seen.add(id.key);
    firsts.push({ key: id.key, url, index: m.index });
  }

  const subjectDrop = /baj|rebaj/i.test(email.subject);
  return firsts.map((f, i) => {
    // El bloque de un anuncio empieza en la línea de su primer enlace y acaba donde empieza el siguiente.
    const start = email.text.lastIndexOf("\n", f.index) + 1;
    const end = Math.min(firsts[i + 1]?.index ?? email.text.length, start + MAX_BLOCK);
    const p = parseBlock(email.text.slice(start, end));
    const zone = matchZone(c, p.text);
    const { score, pros, cons } = ruleScore(p, zone, c);
    const id = identify(f.url, { portal: "otro", title: p.title, m2: p.m2, rooms: p.rooms, zone });
    return {
      url: f.url,
      portal: id.portal,
      event: p.isDrop || subjectDrop ? "bajada" : "nuevo",
      title: p.title,
      zone,
      address: null,
      price: p.price,
      previousPrice: p.previousPrice,
      m2: p.m2,
      rooms: p.rooms,
      baths: p.baths,
      floor: p.floor,
      hasPool: p.hasPool,
      hasLift: p.hasLift,
      hasParking: p.hasParking,
      newBuild: p.newBuild,
      summary: null,
      score,
      pros,
      cons,
      flags: p.flags,
    } satisfies ExtractedListing;
  });
}
