/**
 * Ljudlistorna: ord som håller på att sätta sig, upplästa på engelska.
 *
 * En ljudlista är ingen lista någon skrivit. Den sätts ihop av orden som
 * redan setts men ännu inte sitter, och den finns för repetitionens skull —
 * att höra `although` och sedan se `fast` är ett tredje sätt att möta ordet,
 * mellan två varv.
 *
 * Inget här mäts. Att lyssna rör inte lådan, fönstret eller farten: kortet
 * har inget svar, och ett «visste du?» utan tidtagning vore just den sortens
 * brus grenen finns för att hålla borta. Se `docs/nerskalad.md`.
 *
 * Allt i filen är rena funktioner, så att urvalet går att pröva utan röst.
 */
import { Random, shuffle } from './shuffle';
import { DirectedWord, WordBlock, WordPair, pairKey } from './word-catalog';
import { Mastery } from '../training/word-state';

/** Så många ord en ljudlista har. */
export const LISTEN_WORDS = 8;

/** Färre ord än så blir ingen ljudlista. */
export const LISTEN_MIN = 4;

/** En ljudlista efter så här många vanliga — en av fem kort i bunten. */
export const LISTEN_EVERY = 4;

/** Vad urvalet behöver veta om ett håll av ett ord. */
export interface Seen {
  attempts: number;
  mastery: Mastery;
  lastSeen: number | null;
}

export type SeenOf = (word: DirectedWord) => Seen;

/**
 * Hur väl ett ord håller på att sätta sig. `null` för ett ord som inte hör
 * hemma i en ljudlista: aldrig sett, eller redan på plats åt båda hållen.
 *
 * Högst ligger orden som är på väg — `learning` åt något håll — eftersom det
 * är där en repetition gör mest. Sedan de svaga som ändå setts. Inom samma
 * sort vinner det som setts senast: det är det som är färskt nog att bygga på.
 */
export function settlingScore(pair: WordPair, seenOf: SeenOf): number | null {
  const both = (['en', 'sv'] as const).map((direction) => seenOf({ pair, direction }));
  if (both.every((seen) => seen.attempts === 0)) {
    return null;
  }
  if (both.every((seen) => seen.mastery === 'mastered')) {
    return null;
  }
  const learning = both.some((seen) => seen.mastery === 'learning') ? 1 : 0;
  const last = Math.max(...both.map((seen) => seen.lastSeen ?? 0));
  // Sorten först, tiden sedan: tidpunkten är i ms och ryms under 1e13.
  return learning * 1e13 + last;
}

/** Orden som håller på att sätta sig, bäst först. */
export function settlingWords(words: readonly WordPair[], seenOf: SeenOf): WordPair[] {
  const seen = new Set<string>();
  const scored: { pair: WordPair; score: number }[] = [];
  for (const pair of words) {
    const key = pairKey(pair);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const score = settlingScore(pair, seenOf);
    if (score !== null) {
      scored.push({ pair, score });
    }
  }
  return scored.sort((a, b) => b.score - a.score).map((item) => item.pair);
}

/** Ett kort i startsidans bunt: en vanlig lista, eller en ljudlista. */
export type DeckEntry =
  | { kind: 'list'; id: string; block: WordBlock }
  | { kind: 'listen'; id: string; words: WordPair[] };

/**
 * Bunten med ljudlistor instuckna: en efter var fjärde lista, och en sist om
 * de sista inte fyllde en grupp.
 *
 * Varje ljudlista hämtar först ur listorna den står efter — det man nyss
 * bläddrat förbi — och fyller på ur allt annat som håller på att sätta sig.
 * Två ljudlistor delar inte ord så länge det finns nog att välja på. Blir en
 * för kort hoppas den över; den som inte övat än får alltså inga.
 */
export function withListening(
  blocks: readonly WordBlock[],
  playable: (block: WordBlock) => readonly WordPair[],
  all: readonly WordPair[],
  seenOf: SeenOf,
): DeckEntry[] {
  const pool = settlingWords(all, seenOf);
  const used = new Set<string>();
  const out: DeckEntry[] = [];
  let group: WordBlock[] = [];
  let made = 0;

  const flush = () => {
    const near = settlingWords(group.flatMap(playable), seenOf);
    const picked: WordPair[] = [];
    const take = (from: readonly WordPair[], skipUsed: boolean) => {
      for (const pair of from) {
        if (picked.length >= LISTEN_WORDS) {
          return;
        }
        const key = pairKey(pair);
        if ((skipUsed && used.has(key)) || picked.some((other) => pairKey(other) === key)) {
          continue;
        }
        picked.push(pair);
      }
    };
    take(near, true);
    take(pool, true);
    // Slut på oanvända: hellre ett ord en gång till än ingen ljudlista.
    take(near, false);
    take(pool, false);
    group = [];
    if (picked.length < LISTEN_MIN) {
      return;
    }
    picked.forEach((pair) => used.add(pairKey(pair)));
    out.push({ kind: 'listen', id: `listen-${made++}`, words: picked });
  };

  for (const block of blocks) {
    out.push({ kind: 'list', id: block.id, block });
    group.push(block);
    if (group.length === LISTEN_EVERY) {
      flush();
    }
  }
  if (group.length > 0) {
    flush();
  }
  return out;
}

/**
 * Ordningen orden spelas i: alla en gång, och sedan alla en gång till i en
 * annan ordning. Den andra rundan är repetitionen — och den kommer efter de
 * andra orden, så att det är minnet som svarar och inte ekot.
 *
 * Två varv efter varandra börjar aldrig med samma ord som det förra slutade på.
 */
export function listenOrder(words: readonly WordPair[], random: Random = Math.random): WordPair[] {
  const first = shuffle(words, random);
  let second = shuffle(words, random);
  if (second.length > 1 && pairKey(second[0]) === pairKey(first[first.length - 1])) {
    second = [...second.slice(1), second[0]];
  }
  return [...first, ...second];
}
