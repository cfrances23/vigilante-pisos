import type { Criteria, Listing } from "../types.js";
import { normalize } from "./ids.js";

/** Devuelve la zona de criterios.json que encaja con el texto del anuncio, o null. */
export function matchZone(c: Criteria, ...texts: (string | null | undefined)[]): string | null {
  const haystack = normalize(texts.filter(Boolean).join(" "));
  if (!haystack) return null;
  for (const zona of c.zonas) {
    if (zona.alias.some((a) => haystack.includes(normalize(a)))) return zona.nombre;
  }
  return null;
}

/** Comprueba los mínimos. Lo que no se sabe va a `missing`, no cuenta como incumplido. */
export function evaluate(
  l: Pick<Listing, "zone" | "m2" | "rooms" | "hasPool" | "price">,
  c: Criteria,
): { meetsCriteria: boolean; failed: string[]; missing: string[] } {
  const failed: string[] = [];
  const missing: string[] = [];

  if (!l.zone) failed.push("Fuera de tus zonas");

  if (l.m2 == null) missing.push("m²");
  else if (l.m2 < c.metrosMinimos) failed.push(`Menos de ${c.metrosMinimos} m²`);

  if (l.rooms == null) missing.push("habitaciones");
  else if (l.rooms < c.habitacionesMinimas) failed.push(`Menos de ${c.habitacionesMinimas} habitaciones`);

  if (c.piscinaObligatoria) {
    if (l.hasPool == null) missing.push("piscina");
    else if (!l.hasPool) failed.push("Sin piscina");
  }

  if (c.precioMaximo != null) {
    if (l.price == null) missing.push("precio");
    else if (l.price > c.precioMaximo) failed.push("Por encima del presupuesto");
  }

  return { meetsCriteria: failed.length === 0, failed, missing };
}
