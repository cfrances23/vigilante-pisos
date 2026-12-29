import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { Criteria, RawEmail } from "../types.js";

export const ExtractedListingSchema = z.object({
  url: z.string().describe("URL del anuncio tal como aparece en el correo"),
  portal: z.enum(["idealista", "fotocasa", "habitaclia", "pisoscom", "otro"]),
  event: z
    .enum(["nuevo", "bajada", "otro"])
    .describe("'bajada' si el correo avisa de que el precio ha bajado; 'nuevo' si es un anuncio nuevo"),
  title: z.string(),
  zone: z.string().nullable().describe("Barrio o zona tal como lo dice el anuncio"),
  address: z.string().nullable(),
  price: z.number().nullable().describe("Precio actual en euros"),
  previousPrice: z.number().nullable().describe("Precio anterior en euros, solo si el correo lo indica"),
  m2: z.number().nullable(),
  rooms: z.number().nullable(),
  baths: z.number().nullable(),
  floor: z.string().nullable(),
  hasPool: z.boolean().nullable().describe("null si el correo no lo dice"),
  hasLift: z.boolean().nullable(),
  hasParking: z.boolean().nullable(),
  newBuild: z.boolean().nullable(),
  summary: z.string().nullable().describe("Resumen en una frase, en español"),
  score: z.number().describe("Nota de 0 a 10 de lo bien que encaja con lo que busca el comprador"),
  pros: z.array(z.string()).describe("Hasta 3 puntos a favor, muy breves"),
  cons: z.array(z.string()).describe("Hasta 3 puntos en contra, muy breves"),
  flags: z
    .array(z.string())
    .describe("Avisos graves: nuda propiedad, okupado, subasta, cesión de remate, alquiler con opción a compra, solo inversores..."),
});

const ExtractionSchema = z.object({ listings: z.array(ExtractedListingSchema) });

export type ExtractedListing = z.infer<typeof ExtractedListingSchema>;

const MODEL = process.env.CLAUDE_MODEL ?? "claude-opus-5-5";

function buildSystemPrompt(c: Criteria): string {
  return `Lees correos de alertas de portales inmobiliarios españoles (Idealista, Fotocasa, Habitaclia, pisos.com) y extraes los pisos que aparecen en ellos.

Para cada piso del correo devuelve sus datos y una valoración para este comprador:
- Zonas que le interesan: ${c.zonas.map((z) => z.nombre).join(", ")} (Madrid).
- Mínimo ${c.metrosMinimos} m² y ${c.habitacionesMinimas} habitaciones (prefiere ${c.habitacionesPreferidas}).
- ${c.piscinaObligatoria ? "La piscina (de la urbanización o propia) es imprescindible." : "La piscina es un plus."}
- ${c.precioMaximo ? `Presupuesto máximo: ${c.precioMaximo} €.` : "No ha fijado presupuesto máximo; valora la relación precio/m² frente a la zona."}
- ${c.notasParaLaIA}

Reglas:
- Usa solo datos que estén en el correo. Si un dato no aparece, devuelve null; no lo deduzcas.
- Los precios y metros son números sin puntos ni símbolos (325.000 € -> 325000).
- Copia la URL del anuncio exactamente como aparece entre corchetes. Si hay varias para el mismo piso, elige la que lleva al anuncio.
- Ignora publicidad, hipotecas, artículos y pisos de alquiler.
- Si el correo no contiene ningún piso, devuelve una lista vacía.
- La nota refleja el encaje con lo que busca: un piso que incumple un mínimo no pasa de 4; uno al que le falta un dato clave (p. ej. no se sabe si tiene piscina) no pasa de 7.`;
}

let client: Anthropic | null = null;

/** Pide a Claude que extraiga y puntúe los pisos de un correo. */
export async function extractListings(email: RawEmail, criteria: Criteria): Promise<ExtractedListing[]> {
  client ??= new Anthropic();
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(ExtractionSchema) },
    system: [{ type: "text", text: buildSystemPrompt(criteria), cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: `De: ${email.from}\nAsunto: ${email.subject}\nFecha: ${email.date}\n\n${email.text}`,
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    console.warn(`  ! Claude rechazó el correo "${email.subject}"`);
    return [];
  }
  if (response.stop_reason === "max_tokens" || !response.parsed_output) {
    console.warn(`  ! Respuesta incompleta para "${email.subject}" (${response.stop_reason})`);
    return [];
  }
  return response.parsed_output.listings;
}
