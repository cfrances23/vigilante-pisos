import { ImapFlow } from "imapflow";
import type { RawEmail, State } from "../types.js";
import { parseRawEmail } from "./toText.js";

/** Remitentes de los que aceptamos correos. Lo demás se ignora. */
export const PORTAL_DOMAINS = ["idealista.com", "fotocasa.es", "habitaclia.com", "pisos.com"];

/** En la primera ejecución, cuántos días hacia atrás leer. */
const FIRST_RUN_DAYS = 14;

export function isFromPortal(from: string): boolean {
  const f = from.toLowerCase();
  return PORTAL_DOMAINS.some((d) => f.includes(`@${d}`) || f.includes(`.${d}`));
}

/**
 * Lee los correos nuevos de los portales en la bandeja de entrada de Gmail (IMAP).
 * Solo lee: no marca como leído, no borra, no mueve nada.
 */
export async function fetchNewEmails(
  state: State,
  auth: { user: string; pass: string },
): Promise<{ emails: RawEmail[]; state: State }> {
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth,
    logger: false,
  });
  await client.connect();
  const lock = await client.getMailboxLock("INBOX", { readOnly: true });
  try {
    const mailbox = client.mailbox;
    if (!mailbox) throw new Error("No se pudo abrir INBOX");
    const uidValidity = String(mailbox.uidValidity);
    // Si cambia uidValidity, los UID antiguos ya no valen: empezamos de nuevo por fecha.
    const fresh = state.uidValidity !== uidValidity || state.lastUid === 0;

    const query = fresh
      ? { since: new Date(Date.now() - FIRST_RUN_DAYS * 86_400_000) }
      : { uid: `${state.lastUid + 1}:*` };
    const found = await client.search(query, { uid: true });
    const uids = (found || []).filter((u) => fresh || u > state.lastUid).sort((a, b) => a - b);

    const emails: RawEmail[] = [];
    let lastUid = fresh ? 0 : state.lastUid;
    if (uids.length > 0) {
      for await (const msg of client.fetch(uids, { source: true, envelope: true }, { uid: true })) {
        lastUid = Math.max(lastUid, msg.uid);
        const from = msg.envelope?.from?.map((a) => a.address ?? "").join(", ") ?? "";
        if (!isFromPortal(from) || !msg.source) continue;
        emails.push(await parseRawEmail(msg.source, `uid-${msg.uid}`));
      }
    }
    return { emails, state: { uidValidity, lastUid } };
  } finally {
    lock.release();
    await client.logout();
  }
}
