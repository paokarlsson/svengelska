/**
 * En nyckel som kommer med länken: `…/svengelska/?key=sk-ant-…` eller
 * `…/svengelska/#key=sk-ant-…`.
 *
 * Till för att dela appen med någon utan att hen ska behöva skaffa en egen
 * nyckel. Det är en risk, och den är medveten: den som delar skickar en
 * kortlivad nyckel med egen utgiftsgräns. Det som går att göra för att minska
 * risken görs här:
 *
 * - **Nyckeln tas bort ur adressen innan appen startar.** Annars blir den
 *   kvar i adressfältet, i historiken, i ett bokmärke, i en skärmdump och i
 *   `Referer` till varje anrop sidan gör. Den läses i `main.ts`, före allt
 *   annat, och adressen skrivs om utan den.
 * - **`#key=` är att föredra framför `?key=`.** Det som står efter `#` skickas
 *   aldrig till servern, så nyckeln hamnar inte i GitHub Pages loggar. Båda
 *   fungerar, för den som delar skriver det som faller sig naturligt.
 * - **Nyckeln loggas aldrig**, bara att en kom med länken.
 *
 * Nyckeln sparas sedan som en inklistrad nyckel, och ersätter en som redan
 * låg där: den som öppnar en ny länk med en ny nyckel ska få den nya.
 */

/** Parametern nyckeln står i. */
export const KEY_PARAM = 'key';

/** Om nyckeln i det här besöket kom med länken. Sätts av `main.ts`. */
export const sharedKey = { arrived: false };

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

  const key = (fromHash ?? fromQuery)?.trim() || null;
  return { key, cleaned: url.toString() };
}
