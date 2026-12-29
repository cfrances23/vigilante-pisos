import { createHash } from "node:crypto";
import type { Portal } from "../types.js";

const PATTERNS: [Exclude<Portal, "otro">, RegExp, (id: string) => string][] = [
  ["idealista", /idealista\.com\/(?:[a-z]{2}\/)?inmueble\/(\d+)/i, (id) => `https://www.idealista.com/inmueble/${id}/`],
  ["fotocasa", /fotocasa\.es\/[^\s\]]*?\/(\d{6,})\/d/i, (id) => `https://www.fotocasa.es/es/comprar/vivienda/madrid-capital/${id}/d`],
  ["habitaclia", /habitaclia\.com\/[^\s\]?]*?-i(\d{6,})/i, (id) => `https://www.habitaclia.com/i${id}`],
  ["pisoscom", /pisos\.com\/comprar\/[^\s\]?]*?-(\d{6,}[_\d]*)\/?/i, (id) => `https://www.pisos.com/comprar/piso-${id}/`],
];

/** Desenvuelve enlaces de seguimiento del tipo https://click.x.com/?url=https%3A%2F%2F... */
export function unwrapTrackingUrl(url: string): string {
  let current = url;
  for (let i = 0; i < 3; i++) {
    let next: string | null = null;
    try {
      const u = new URL(current);
      for (const v of u.searchParams.values()) {
        if (/^https?:\/\//i.test(v)) {
          next = v;
          break;
        }
      }
    } catch {
      return current;
    }
    if (!next) return current;
    current = next;
  }
  return current;
}

export interface Identity {
  key: string;
  portal: Portal;
  portalId: string;
  url: string;
}

/**
 * Identifica un anuncio por su URL. Si la URL es opaca (enlace de seguimiento que
 * no podemos abrir), genera un id estable a partir de los datos del piso.
 */
export function identify(
  rawUrl: string,
  fallback: { portal: Portal; title: string; m2: number | null; rooms: number | null; zone: string | null },
): Identity {
  const url = unwrapTrackingUrl(rawUrl.trim());
  for (const [portal, re, canonical] of PATTERNS) {
    const m = url.match(re) ?? rawUrl.match(re);
    if (m?.[1]) return { key: `${portal}:${m[1]}`, portal, portalId: m[1], url: canonical(m[1]) };
  }
  const basis = [fallback.portal, normalize(fallback.title), fallback.m2, fallback.rooms, normalize(fallback.zone ?? "")].join("|");
  const hash = createHash("sha1").update(basis).digest("hex").slice(0, 12);
  return { key: `${fallback.portal}:h${hash}`, portal: fallback.portal, portalId: `h${hash}`, url };
}

/** minúsculas, sin tildes ni signos, espacios colapsados. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
