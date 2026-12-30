import { auth } from '../firebase';

/**
 * Chiama l'AI tramite il server: la chiave non arriva mai nel browser.
 * L'agenzia usa il proprio login, il cliente l'accesso del suo noleggio attivo.
 */
async function chiediAI(azione: 'traduci' | 'lingua', dati: Record<string, string>, accesso?: string): Promise<string> {
  const token = accesso ? null : await auth.currentUser?.getIdToken();
  const risposta = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ azione, accesso, ...dati })
  });
  const corpo = await risposta.json().catch(() => ({}));
  if (!risposta.ok) throw new Error(corpo.errore || "L'AI non ha risposto.");
  return corpo.risultato;
}

export const translateText = async (text: string, targetLang: string, accesso?: string): Promise<string> => {
  try {
    return (await chiediAI('traduci', { testo: text, lingua: targetLang }, accesso)) || text;
  } catch (error) {
    console.error("Translation error:", error);
    return text; // Fallback to original text
  }
};

export const detectLanguage = async (text: string, accesso?: string): Promise<string> => {
  try {
    return (await chiediAI('lingua', { testo: text }, accesso)) || 'en';
  } catch (error) {
    console.error("Language detection error:", error);
    return "en";
  }
};
