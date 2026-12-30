// Protezione comune degli endpoint AI. Il trattino basso nel nome evita che Vercel la pubblichi come funzione.
// Nessuna chiave privata qui: il token dell'utente viene verificato con le chiavi pubbliche di Google
// e il contatore giornaliero è scritto su Firestore con i permessi dell'utente stesso (vedi firestore.rules).
import { createPublicKey, verify } from 'node:crypto';

export class ErroreAI extends Error {
  constructor(public stato: number, messaggio: string) {
    super(messaggio);
  }
}

export interface Progetto {
  projectId: string;
  databaseId: string;
}

const URL_CHIAVI = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let chiavi: { scadenza: number; perId: Map<string, any> } | null = null;

async function chiavePubblica(kid: string) {
  if (!chiavi || chiavi.scadenza < Date.now() || !chiavi.perId.has(kid)) {
    const risposta = await fetch(URL_CHIAVI);
    if (!risposta.ok) throw new ErroreAI(503, 'Verifica accesso non disponibile, riprova.');
    const { keys } = (await risposta.json()) as { keys: any[] };
    chiavi = { scadenza: Date.now() + 60 * 60 * 1000, perId: new Map(keys.map((k) => [k.kid, k])) };
  }
  return chiavi.perId.get(kid);
}

const leggiParte = (parte: string) => JSON.parse(Buffer.from(parte, 'base64url').toString('utf8'));

/** Restituisce l'uid solo se il token è un accesso Firebase valido per questo progetto. */
export async function verificaToken(token: string, projectId: string): Promise<string> {
  const rifiuta = () => new ErroreAI(401, "Accedi con il tuo account per usare l'AI.");
  const parti = token.split('.');
  if (parti.length !== 3) throw rifiuta();
  let testa: any;
  let dati: any;
  try {
    testa = leggiParte(parti[0]);
    dati = leggiParte(parti[1]);
  } catch {
    throw rifiuta();
  }
  if (testa.alg !== 'RS256' || typeof testa.kid !== 'string') throw rifiuta();
  const jwk = await chiavePubblica(testa.kid);
  if (!jwk) throw rifiuta();
  const firmaValida = verify(
    'RSA-SHA256',
    Buffer.from(`${parti[0]}.${parti[1]}`),
    createPublicKey({ key: jwk, format: 'jwk' }),
    Buffer.from(parti[2], 'base64url'),
  );
  const ora = Date.now() / 1000;
  if (
    !firmaValida ||
    dati.aud !== projectId ||
    dati.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof dati.sub !== 'string' ||
    !dati.sub ||
    !(dati.exp > ora) ||
    !(dati.iat <= ora + 60)
  ) {
    throw rifiuta();
  }
  return dati.sub;
}

export const urlDocumento = (p: Progetto, percorso: string) =>
  `https://firestore.googleapis.com/v1/projects/${p.projectId}/databases/${p.databaseId}/documents/${percorso
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;

/**
 * Aggiunge 1 al contatore di oggi. Le regole Firestore permettono solo +1 e solo fino al limite,
 * quindi l'utente non può azzerarlo. Se il contatore non si può scrivere, l'AI non parte.
 */
export async function contaUso(p: Progetto, base: string, limite: number, token?: string): Promise<void> {
  const giorno = new Date().toISOString().slice(0, 10);
  const url = urlDocumento(p, `${base}/${giorno}`);
  const intestazioni: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) intestazioni.Authorization = `Bearer ${token}`;

  for (let tentativo = 0; tentativo < 4; tentativo++) {
    const lettura = await fetch(url, { headers: intestazioni });
    if (lettura.status === 403) throw new ErroreAI(403, "Questo account non è abilitato all'AI.");
    if (!lettura.ok && lettura.status !== 404) break;
    const attuale: any = lettura.ok ? await lettura.json() : null;
    const usati = Number(attuale?.fields?.count?.integerValue ?? 0);
    if (usati >= limite) throw new ErroreAI(429, "Hai raggiunto il limite di oggi per l'AI. Riprova domani.");

    const condizione = `currentDocument.exists=${attuale ? 'true' : 'false'}`;
    const scrittura = await fetch(`${url}?${condizione}`, {
      method: 'PATCH',
      headers: intestazioni,
      body: JSON.stringify({ fields: { count: { integerValue: String(usati + 1) } } }),
    });
    if (scrittura.ok) return;
    // Se un'altra richiesta ha aggiornato il contatore nello stesso momento, le regole rifiutano il +1: si rilegge.
    if (![400, 403, 404, 409].includes(scrittura.status)) break;
  }
  throw new ErroreAI(503, 'AI non disponibile: limite di utilizzo non configurato.');
}

export function testo(valore: unknown, massimo: number, nome = 'testo'): string {
  if (typeof valore !== 'string' || !valore.trim()) throw new ErroreAI(400, `Campo mancante: ${nome}.`);
  if (valore.length > massimo) throw new ErroreAI(413, `Campo troppo lungo: ${nome}.`);
  return valore;
}

/** Esegue la richiesta e trasforma gli errori in risposte senza dettagli interni. */
export async function rispondi(req: any, res: any, esegui: (corpo: any, token: string) => Promise<unknown>) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ errore: 'Metodo non consentito.' });
  try {
    if (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY) {
      throw new ErroreAI(503, 'AI non configurata.');
    }
    const token = /^Bearer (.+)$/.exec(String(req.headers.authorization || ''))?.[1] || '';
    const corpo = req.body && typeof req.body === 'object' ? req.body : {};
    return res.status(200).json({ risultato: await esegui(corpo, token) });
  } catch (errore) {
    if (errore instanceof ErroreAI) return res.status(errore.stato).json({ errore: errore.message });
    console.error('Errore AI:', errore instanceof Error ? errore.message : errore);
    return res.status(502).json({ errore: "L'AI non ha risposto. Riprova." });
  }
}
