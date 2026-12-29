import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { htmlToText } from "../src/email/toText.js";
import { extractByRules, parseBlock } from "../src/rules/extract.js";
import type { Criteria, RawEmail } from "../src/types.js";

const criteria = JSON.parse(readFileSync("config/criterios.json", "utf8")) as Criteria;

// Correo inventado con la estructura típica de una alerta (no es un correo real).
const html = `
<p>Hola, tenemos 2 pisos nuevos para tu búsqueda</p>
<table>
 <tr><td><a href="https://www.idealista.com/inmueble/11111111/?xtor=EREC"><img src="x.jpg"></a></td></tr>
 <tr><td><a href="https://www.idealista.com/inmueble/11111111/?xtor=EREC">Piso en calle Falsa, Ensanche de Vallecas, Madrid</a></td></tr>
 <tr><td>345.000 €</td></tr>
 <tr><td>95 m² · 3 hab. · 2 baños · Planta 4ª exterior con ascensor</td></tr>
 <tr><td>Urbanización con piscina, garaje y trastero incluidos.</td></tr>
 <tr><td><a href="https://www.idealista.com/inmueble/22222222/">Piso en Moratalaz, Madrid</a></td></tr>
 <tr><td>210.000 €</td></tr>
 <tr><td>70 m² · 2 hab. · 1 baño · Bajo sin ascensor. Venta en nuda propiedad.</td></tr>
</table>
<p><a href="https://www.idealista.com/usuario/alertas">Gestionar alertas</a></p>`;

const email: RawEmail = {
  id: "t1",
  from: "alertas@idealista.com",
  subject: "2 pisos nuevos",
  date: "2026-12-29T10:00:00Z",
  text: htmlToText(html),
};

describe("extractor por reglas", () => {
  const items = extractByRules(email, criteria);

  it("encuentra cada anuncio una sola vez e ignora otros enlaces", () => {
    expect(items.map((i) => i.url.match(/\d{8}/)?.[0])).toEqual(["11111111", "22222222"]);
  });

  it("lee los datos del primer piso", () => {
    const a = items[0]!;
    expect(a).toMatchObject({
      portal: "idealista",
      event: "nuevo",
      zone: "Ensanche de Vallecas",
      price: 345000,
      m2: 95,
      rooms: 3,
      baths: 2,
      hasPool: true,
      hasLift: true,
      hasParking: true,
      flags: [],
    });
    expect(a.title).toContain("Ensanche de Vallecas");
    expect(a.score).toBeGreaterThanOrEqual(8);
  });

  it("no mezcla datos entre anuncios y detecta alarmas", () => {
    const b = items[1]!;
    expect(b).toMatchObject({ zone: null, price: 210000, m2: 70, rooms: 2, hasLift: false, hasPool: null });
    expect(b.flags).toEqual(["Nuda propiedad"]);
    expect(b.score).toBeLessThanOrEqual(1);
  });

  it("entiende bajadas de precio", () => {
    const p = parseBlock("Piso en Valdecarros ha bajado de precio\n399.000 € 385.000 €\n100 m² 3 hab.");
    expect(p).toMatchObject({ isDrop: true, price: 385000, previousPrice: 399000 });
  });
});
