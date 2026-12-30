import { GoogleGenAI } from '@google/genai';
import { ErroreAI, contaUso, rispondi, testo, urlDocumento, verificaToken } from './_protezione.js';

export const config = { maxDuration: 60 };

const PROGETTO = {
  projectId: 'gen-lang-client-0816638472',
  databaseId: 'ai-studio-59e55c97-10ef-4502-b2ee-a4b1498f677d',
};
// Devono coincidere con i limiti in firestore.rules (aiUsage e accessiCliente).
const LIMITE_AGENZIA = 200;
const LIMITE_CLIENTE = 100;

const LINGUE: Record<string, string> = {
  it: 'Italian',
  en: 'English',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  ja: 'Japanese',
  zh: 'Chinese',
  ru: 'Russian',
};

function prepara(corpo: any) {
  // Stesso limite dei messaggi in firestore.rules
  const text = testo(corpo.testo, 5000);
  if (corpo.azione === 'lingua') {
    return `Detect the language of the following text. Return ONLY the two-letter ISO 639-1 language code (e.g., 'it', 'en', 'fr', 'es'). If unsure, return 'en': "${text}"`;
  }
  if (corpo.azione === 'traduci') {
    const codice = String(corpo.lingua || '').toLowerCase();
    if (!/^[a-z]{2}$/.test(codice)) throw new ErroreAI(400, 'Lingua non valida.');
    return `Translate the following text into ${LINGUE[codice] || codice}.
IMPORTANT: Return ONLY the translated text. Do not include any introductory phrases, quotes, or explanations.
Text to translate: "${text}"`;
  }
  throw new ErroreAI(400, 'Azione non valida.');
}

/** Il cliente non ha un account: vale il suo noleggio, solo finché è attivo. */
async function verificaCliente(accesso: unknown): Promise<string> {
  if (typeof accesso !== 'string' || !/^[A-Z0-9]{2,20}_[0-9]{8,20}$/.test(accesso)) {
    throw new ErroreAI(401, 'Accesso non valido.');
  }
  const risposta = await fetch(urlDocumento(PROGETTO, `accessiCliente/${accesso}`));
  const noleggio: any = risposta.ok ? await risposta.json() : null;
  if (noleggio?.fields?.status?.stringValue !== 'active') throw new ErroreAI(401, 'Noleggio non attivo.');
  return accesso;
}

export default function handler(req: any, res: any) {
  return rispondi(req, res, async (corpo, token) => {
    if (token) {
      const uid = await verificaToken(token, PROGETTO.projectId);
      prepara(corpo);
      await contaUso(PROGETTO, `aiUsage/${uid}/days`, LIMITE_AGENZIA, token);
    } else {
      const accesso = await verificaCliente(corpo.accesso);
      prepara(corpo);
      await contaUso(PROGETTO, `accessiCliente/${accesso}/uso`, LIMITE_CLIENTE);
    }
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const risposta = await ai.models.generateContent({ model: 'gemini-3-flash-preview', contents: prepara(corpo) });
    const uscita = risposta.text?.trim() || '';
    return corpo.azione === 'lingua' ? uscita.toLowerCase().slice(0, 2) : uscita;
  });
}
