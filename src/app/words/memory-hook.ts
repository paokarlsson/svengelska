/**
 * Minnesknep: en kort, lite knasig mening till ett ord som inte vill fastna.
 *
 * När samma ord gått fel eller fått «vet ej» gång på gång hjälper det inte att
 * visa det en gång till. Då får det en krok i stället — en mening i elevens
 * egen värld, «The cow, although tired, kept walking» — som visas en gång,
 * direkt efter missen.
 *
 * Arbetsfördelningen är samma som i resten av appen:
 *
 * - **När** ett ord är envist avgör koden, ur samma mätningar som
 *   repetitionsplanen (`isStubborn()`). Ingen modell avgör vad som sitter.
 * - **Vad** kroken säger skriver Claude, med ordet, förväxlingen och
 *   personbilden ur avbrotten (`hookRequestText()`).
 * - **Om** svaret duger avgör koden igen: en krok som inte innehåller ordet
 *   den ska hjälpa med kastas (`hookFromReply()`).
 *
 * Kroken skrivs i bakgrunden när ordet blir envist och visas vid nästa miss,
 * så att ingen behöver vänta på den — se `services/hook-store.ts`.
 *
 * Bara meningen än så länge. En bild till meningen kan komma senare; meningen
 * är kroken, och den fungerar utan bild.
 *
 * Allt här är rent.
 */
import { Profile } from '../intro/profile';
import { Statement } from './distractors';
import { describeLearner } from './generated-list';
import { Outcome } from '../training/word-state';
import { WordPair, normalize } from './word-catalog';

/**
 * Så många fel eller «vet ej» bland de senaste svaren som gör ett ord envist.
 *
 * Kroken skrivs när ordet når gränsen och visas vid nästa miss — alltså i
 * regel den tredje. Två av de senaste fem är samma gräns som
 * `FALLBACK_MISSES`: där tar appen till stöd, och här till en krok.
 *
 * ANTAGANDE: satt på känsla.
 */
export const STUBBORN_AT = 2;

/** Om ett ord är envist: minst `STUBBORN_AT` fel eller «vet ej» bland de senaste svaren. */
export function isStubborn(recent: readonly Outcome[]): boolean {
  return recent.filter((outcome) => outcome === 'miss' || outcome === 'unsure').length >= STUBBORN_AT;
}

/** En krok: meningen på engelska och på svenska. */
export interface MemoryHook {
  en: string;
  sv: string;
}

/**
 * Vad som gick fel, som det ska stå för Claude.
 *
 * Bara ett felaktigt «sant» säger vad ordet förväxlats med: eleven godtog en
 * annan översättning. Ett felaktigt «falskt» säger att rätt översättning inte
 * kändes igen, och «vet ej» att ordet inte fanns alls.
 */
export function describeMistake(statement: Statement, outcome: Outcome): string {
  if (outcome === 'unsure') {
    return `Eleven svarade «vet ej» på «${statement.asked} = ${statement.shown}».`;
  }
  if (!statement.truthy) {
    return `Eleven trodde att «${statement.asked}» betyder «${statement.shown}». Det gör det inte.`;
  }
  return `Eleven kände inte igen att «${statement.asked}» betyder «${statement.shown}».`;
}

export const HOOK_SCHEMA = {
  type: 'object',
  properties: {
    en: { type: 'string', description: 'Meningen på engelska, med glosan i. Högst tolv ord.' },
    sv: { type: 'string', description: 'Samma mening på svenska, med glosans översättning i.' },
  },
  required: ['en', 'sv'],
  additionalProperties: false,
} as const;

export const HOOK_INSTRUCTIONS = `Du skriver minnesknep till en app där en svensk elev övar engelska glosor. Ett minnesknep är en enda kort mening som gör att ett ord fastnar — ett ord eleven svarat fel på flera gånger.

Du får glosan, vad som gick fel, och det appen vet om eleven. Skriv en mening på engelska där glosan används rätt och i sin vanliga betydelse, och samma mening på svenska. Högst tolv ord på engelska.

Meningen ska vara lite knasig och gå att se framför sig: en bild i huvudet minns man, en korrekt men grå exempelmening glömmer man. Ta världen ur det du vet om eleven — djur, sport, spel, hemmet, det hen svarat sant på — så att meningen känns som elevens egen. Åldern säger vilken sorts knasighet som passar: fniss för ett barn, torr humor för en vuxen.

Har eleven förväxlat glosan med ett annat ord ska meningen göra skillnaden tydlig — gärna så att det andra ordet inte skulle passa i den. Har eleven bara inte kunnat ordet räcker det att meningen gör det lätt att se framför sig.

Skriv glosan i den form den står, eller en vanlig böjning av den. Skriv inga förklaringar, bara meningen. Inget om hälsa, kropp, tro, politik, pengar eller hur familjen har det, och inga riktiga personer.`;

/** Frågan till Claude: glosan, vad som gick fel, och vem eleven är. */
export function hookRequestText(pair: WordPair, mistake: string, profile: Profile | null): string {
  const parts = [`Glosa: ${pair.en} = ${pair.sv}`, `Vad som gick fel:\n${mistake}`];
  const learner = profile === null ? null : describeLearner(profile);
  parts.push(learner === null ? 'Appen vet ingenting om eleven.' : `Om eleven:\n${learner}`);
  return parts.join('\n\n');
}

/** Så många ord en mening får ha innan den är något annat än en krok. */
const MAX_WORDS = 20;

/**
 * Kroken ur ett svar, eller `null` om den inte duger.
 *
 * Den engelska meningen måste innehålla glosan — en krok som handlar om något
 * annat är ingen krok. Böjningar godtas: varje ord i glosan ska börja något ord
 * i meningen, räknat på de första fyra bokstäverna och utan stumt e. «walk»
 * hittas i «walked» och «give» i «giving»; «go» hittas inte i «went», och den
 * kroken kastas hellre än visas.
 */
export function hookFromReply(reply: unknown, pair: WordPair): MemoryHook | null {
  if (typeof reply !== 'object' || reply === null || Array.isArray(reply)) {
    return null;
  }
  const raw = reply as Record<string, unknown>;
  const en = typeof raw['en'] === 'string' ? raw['en'].trim() : '';
  const sv = typeof raw['sv'] === 'string' ? raw['sv'].trim() : '';
  if (en.length === 0 || sv.length === 0 || words(en).length > MAX_WORDS || words(sv).length > MAX_WORDS) {
    return null;
  }
  return mentions(en, pair.en) ? { en, sv } : null;
}

/** Om `sentence` innehåller `word`, i någon vanlig böjning. */
export function mentions(sentence: string, word: string): boolean {
  const said = words(sentence);
  const wanted = words(word).filter((part) => part.length >= 2);
  return (
    wanted.length > 0 &&
    wanted.every((part) => {
      // Ett stumt e faller bort i böjningen: «give» blir «giving».
      const stem = (part.length > 3 ? part.replace(/e$/, '') : part).slice(0, 4);
      return said.some((token) => token.startsWith(stem));
    })
  );
}

function words(text: string): string[] {
  return normalize(text)
    .split(/[^\p{L}\p{N}']+/u)
    .filter((part) => part.length > 0);
}
