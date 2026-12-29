import { convert } from "html-to-text";
import { simpleParser } from "mailparser";
import type { RawEmail } from "../types.js";

/** HTML de un correo -> texto plano, conservando los enlaces entre corchetes. */
export function htmlToText(html: string): string {
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: "img", format: "skip" },
      { selector: "a", options: { linkBrackets: ["[", "]"], hideLinkHrefIfSameAsText: true } },
    ],
  })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Convierte un correo en bruto (RFC 822 / .eml) a RawEmail. */
export async function parseRawEmail(source: Buffer | string, fallbackId: string): Promise<RawEmail> {
  const mail = await simpleParser(source);
  const text = mail.html ? htmlToText(mail.html) : (mail.text ?? "");
  return {
    id: mail.messageId ?? fallbackId,
    from: mail.from?.text ?? "",
    subject: mail.subject ?? "",
    date: (mail.date ?? new Date()).toISOString(),
    text,
  };
}
