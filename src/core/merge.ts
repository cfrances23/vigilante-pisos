import type { ExtractedListing } from "../ai/extract.js";
import type { Criteria, Listing, Store } from "../types.js";
import { evaluate, matchZone } from "./criteria.js";
import { identify, normalize } from "./ids.js";

export interface MergeResult {
  added: string[];
  updated: string[];
  priceDrops: { key: string; from: number; to: number }[];
}

/** Rellena con el valor nuevo solo si trae dato; nunca borra lo que ya sabíamos. */
function pick<T>(next: T | null | undefined, prev: T | null): T | null {
  return next ?? prev;
}

/**
 * Integra en el almacén los pisos extraídos de un correo:
 * crea los nuevos, actualiza los existentes y apunta cada cambio de precio.
 */
export function mergeExtracted(
  store: Store,
  items: ExtractedListing[],
  criteria: Criteria,
  now: string,
): MergeResult {
  const result: MergeResult = { added: [], updated: [], priceDrops: [] };

  for (const it of items) {
    const id = identify(it.url, { portal: it.portal, title: it.title, m2: it.m2, rooms: it.rooms, zone: it.zone });
    const prev = store.listings[id.key];
    const zone = matchZone(criteria, it.zone, it.address, it.title) ?? prev?.zone ?? null;

    const base: Listing = prev ?? {
      key: id.key,
      portal: id.portal,
      portalId: id.portalId,
      url: id.url,
      title: it.title,
      zone: null,
      rawZone: null,
      address: null,
      price: null,
      m2: null,
      rooms: null,
      baths: null,
      floor: null,
      hasPool: null,
      hasLift: null,
      hasParking: null,
      newBuild: null,
      summary: null,
      score: null,
      pros: [],
      cons: [],
      flags: [],
      meetsCriteria: false,
      failed: [],
      missing: [],
      priceHistory: [],
      firstSeen: now,
      lastSeen: now,
      lastPriceDrop: null,
      duplicateOf: null,
    };

    const next: Listing = {
      ...base,
      title: it.title || base.title,
      zone,
      rawZone: pick(it.zone, base.rawZone),
      address: pick(it.address, base.address),
      price: pick(it.price, base.price),
      m2: pick(it.m2, base.m2),
      rooms: pick(it.rooms, base.rooms),
      baths: pick(it.baths, base.baths),
      floor: pick(it.floor, base.floor),
      hasPool: pick(it.hasPool, base.hasPool),
      hasLift: pick(it.hasLift, base.hasLift),
      hasParking: pick(it.hasParking, base.hasParking),
      newBuild: pick(it.newBuild, base.newBuild),
      summary: pick(it.summary, base.summary),
      score: Math.max(0, Math.min(10, Math.round(it.score))),
      pros: it.pros.slice(0, 3),
      cons: it.cons.slice(0, 3),
      flags: [...new Set([...base.flags, ...it.flags])],
      priceHistory: [...base.priceHistory],
      lastSeen: now,
    };

    // Historial de precios
    const lastKnown = next.priceHistory.at(-1)?.price ?? null;
    if (lastKnown == null && it.previousPrice != null && it.price != null && it.previousPrice !== it.price) {
      // Primera vez que lo vemos y ya viene como "ha bajado": guardamos ambos precios.
      next.priceHistory.push({ date: now, price: it.previousPrice });
    }
    const before = next.priceHistory.at(-1)?.price ?? null;
    if (it.price != null && it.price !== before) {
      next.priceHistory.push({ date: now, price: it.price });
      if (before != null && it.price < before) {
        next.lastPriceDrop = now;
        result.priceDrops.push({ key: id.key, from: before, to: it.price });
      }
    }

    Object.assign(next, evaluate(next, criteria));
    store.listings[id.key] = next;
    (prev ? result.updated : result.added).push(id.key);
  }

  markDuplicates(store);
  return result;
}

/** ¿Son el mismo piso anunciado en dos portales? */
export function looksSame(a: Listing, b: Listing): boolean {
  if (a.portal === b.portal) return false;
  if (a.m2 == null || b.m2 == null || a.rooms == null || b.rooms == null) return false;
  if (a.price == null || b.price == null) return false;
  const sameZone = (a.zone ?? normalize(a.rawZone ?? "")) === (b.zone ?? normalize(b.rawZone ?? ""));
  return (
    sameZone &&
    a.rooms === b.rooms &&
    Math.abs(a.m2 - b.m2) <= 2 &&
    Math.abs(a.price - b.price) / Math.max(a.price, b.price) <= 0.03
  );
}

/** Marca como duplicado el anuncio más reciente de cada pareja (el original es el primero visto). */
export function markDuplicates(store: Store): void {
  const all = Object.values(store.listings).sort((a, b) => a.firstSeen.localeCompare(b.firstSeen) || a.key.localeCompare(b.key));
  for (const l of all) l.duplicateOf = null;
  for (let i = 0; i < all.length; i++) {
    const a = all[i]!;
    if (a.duplicateOf) continue;
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j]!;
      if (!b.duplicateOf && looksSame(a, b)) b.duplicateOf = a.key;
    }
  }
}
