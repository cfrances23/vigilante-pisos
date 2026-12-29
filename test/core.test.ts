import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ExtractedListing } from "../src/ai/extract.js";
import { evaluate, matchZone } from "../src/core/criteria.js";
import { identify, unwrapTrackingUrl } from "../src/core/ids.js";
import { mergeExtracted } from "../src/core/merge.js";
import { isFromPortal } from "../src/email/gmail.js";
import type { Criteria, Store } from "../src/types.js";

const criteria = JSON.parse(readFileSync("config/criterios.json", "utf8")) as Criteria;
const fb = { portal: "otro" as const, title: "x", m2: null, rooms: null, zone: null };

function item(over: Partial<ExtractedListing>): ExtractedListing {
  return {
    url: "https://www.idealista.com/inmueble/123456/",
    portal: "idealista",
    event: "nuevo",
    title: "Piso",
    zone: "Ensanche de Vallecas",
    address: null,
    price: 300000,
    previousPrice: null,
    m2: 90,
    rooms: 3,
    baths: 2,
    floor: null,
    hasPool: true,
    hasLift: true,
    hasParking: null,
    newBuild: null,
    summary: null,
    score: 8,
    pros: [],
    cons: [],
    flags: [],
    ...over,
  };
}

describe("identify", () => {
  it("reconoce cada portal", () => {
    expect(identify("https://www.idealista.com/inmueble/987654/?xts=1", fb).key).toBe("idealista:987654");
    expect(identify("https://www.fotocasa.es/es/comprar/vivienda/madrid-capital/piscina/1876543/d?from=mail", fb).key).toBe("fotocasa:1876543");
    expect(identify("https://www.habitaclia.com/comprar-piso-madrid-i12345678.htm", fb).key).toBe("habitaclia:12345678");
  });

  it("desenvuelve enlaces de seguimiento", () => {
    const wrapped = "https://click.mail.example.com/t?u=1&url=" + encodeURIComponent("https://www.idealista.com/inmueble/555555/");
    expect(unwrapTrackingUrl(wrapped)).toBe("https://www.idealista.com/inmueble/555555/");
    expect(identify(wrapped, fb).key).toBe("idealista:555555");
  });

  it("usa un id estable si la URL es opaca", () => {
    const f = { portal: "fotocasa" as const, title: "Piso bonito", m2: 90, rooms: 3, zone: "Valdecarros" };
    const a = identify("https://track.x/abc", f);
    const b = identify("https://track.x/otra", f);
    expect(a.key).toBe(b.key);
    expect(a.key.startsWith("fotocasa:h")).toBe(true);
  });
});

describe("criterios", () => {
  it("reconoce zonas sin importar tildes ni mayúsculas", () => {
    expect(matchZone(criteria, "EL CANAVERAL")).toBe("El Cañaveral");
    expect(matchZone(criteria, null, "Calle X, Ensanche de Vallecas, Madrid")).toBe("Ensanche de Vallecas");
    expect(matchZone(criteria, "Moratalaz")).toBeNull();
  });

  it("separa lo que incumple de lo que falta por saber", () => {
    const r = evaluate({ zone: "Valdecarros", m2: 75, rooms: 3, hasPool: null, price: 1 }, criteria);
    expect(r.meetsCriteria).toBe(false);
    expect(r.failed).toEqual(["Menos de 80 m²"]);
    expect(r.missing).toEqual(["piscina"]);

    const ok = evaluate({ zone: "Valdecarros", m2: 80, rooms: 2, hasPool: true, price: 1 }, criteria);
    expect(ok).toEqual({ meetsCriteria: true, failed: [], missing: [] });
  });
});

describe("mergeExtracted", () => {
  it("guarda historial de precios y detecta bajadas", () => {
    const store: Store = { updatedAt: null, listings: {} };
    const r1 = mergeExtracted(store, [item({ price: 300000 })], criteria, "2026-01-01T00:00:00Z");
    expect(r1.added).toEqual(["idealista:123456"]);

    const r2 = mergeExtracted(store, [item({ price: 290000, hasPool: null })], criteria, "2026-01-05T00:00:00Z");
    expect(r2.priceDrops).toEqual([{ key: "idealista:123456", from: 300000, to: 290000 }]);

    const l = store.listings["idealista:123456"]!;
    expect(l.priceHistory.map((p) => p.price)).toEqual([300000, 290000]);
    expect(l.hasPool).toBe(true); // un dato ausente no borra lo que ya sabíamos
    expect(l.firstSeen).toBe("2026-01-01T00:00:00Z");
    expect(l.lastPriceDrop).toBe("2026-01-05T00:00:00Z");
  });

  it("no duplica el historial si el precio no cambia", () => {
    const store: Store = { updatedAt: null, listings: {} };
    mergeExtracted(store, [item({})], criteria, "2026-01-01T00:00:00Z");
    mergeExtracted(store, [item({})], criteria, "2026-01-02T00:00:00Z");
    expect(store.listings["idealista:123456"]!.priceHistory).toHaveLength(1);
  });

  it("si un piso llega ya como bajada, guarda el precio anterior", () => {
    const store: Store = { updatedAt: null, listings: {} };
    const r = mergeExtracted(store, [item({ event: "bajada", price: 280000, previousPrice: 295000 })], criteria, "2026-01-01T00:00:00Z");
    expect(store.listings["idealista:123456"]!.priceHistory.map((p) => p.price)).toEqual([295000, 280000]);
    expect(r.priceDrops).toHaveLength(1);
  });

  it("marca como duplicado el mismo piso en otro portal", () => {
    const store: Store = { updatedAt: null, listings: {} };
    mergeExtracted(store, [item({})], criteria, "2026-01-01T00:00:00Z");
    mergeExtracted(
      store,
      [item({ portal: "fotocasa", url: "https://www.fotocasa.es/es/comprar/vivienda/madrid/x/7654321/d", price: 305000, m2: 91 })],
      criteria,
      "2026-01-02T00:00:00Z",
    );
    expect(store.listings["fotocasa:7654321"]!.duplicateOf).toBe("idealista:123456");
    expect(store.listings["idealista:123456"]!.duplicateOf).toBeNull();
  });
});

describe("remitentes", () => {
  it("acepta solo portales", () => {
    expect(isFromPortal("alertas@idealista.com")).toBe(true);
    expect(isFromPortal("noreply@mail.fotocasa.es")).toBe(true);
    expect(isFromPortal("idealista.com@phishing.ru")).toBe(false);
  });
});
