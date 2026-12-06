/**
 * En nyckel i länken: `…/svengelska/?key=sk-ant-…` eller `…/svengelska/#key=…`.
 *
 * Förr gick det att dela appen med en egen Anthropic-nyckel i länken. Nu
 * håller appens server nyckeln, och en nyckel i länken används inte. Den tas
 * ändå bort ur adressen innan appen startar, så att en gammal delad länk inte
 * lämnar nyckeln kvar i adressfältet, historiken eller ett bokmärke. Se
 * `main.ts`.
 */

/** Parametern nyckeln står i. */
export const KEY_PARAM = 'key';

/**
 * Nyckeln ur adressen, och adressen utan den. Andra parametrar lämnas orörda.
 *
 * Står nyckeln både före och efter `#` vinner den efter: det är den som inte
 * gått via servern.
 */
export function takeSharedKey(href: string): { key: string | null; cleaned: string } {
  const url = new URL(href);
  const fromQuery = url.searchParams.get(KEY_PARAM);
  url.searchParams.delete(KEY_PARAM);

  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const fromHash = hash.get(KEY_PARAM);
  hash.delete(KEY_PARAM);
  const rest = hash.toString();
  url.hash = rest.length > 0 ? `#${rest}` : '';

  const raw = (fromHash ?? fromQuery)?.trim() || null;
  return { key: raw === null ? null : decodeKey(raw), cleaned: url.toString() };
}

/**
 * En nyckel i klartext lämnas som den är; annars prövas den som base64. Blir
 * avkodningen inte en nyckel lämnas värdet orört, så att `cleanKey` får säga
 * nej till det som det skulle gjort ändå.
 */
export function decodeKey(value: string): string {
  if (value.startsWith('sk-')) return value;
  // `+` i en adress läses som mellanslag; base64url använder `-` och `_`.
  const b64 = value.replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]+$/.test(b64)) return value;
  try {
    const decoded = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')).trim();
    return decoded.startsWith('sk-') ? decoded : value;
  } catch {
    return value;
  }
}

/** Nyckeln kodad för en länk: base64url utan `=`, så att inget behöver escapas. */
export function encodeKey(key: string): string {
  return btoa(key.trim()).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
