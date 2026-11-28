/**
 * Banken: det Claude skrivit tidigare, för den som inte har någon nyckel.
 *
 * Varje gång appen skriver något med Claude hamnar det i loggen och i
 * dataexporten — listor med felsvar, startrundans påståenden, avbrotten. Det
 * är text som redan är betald och redan prövad på en riktig elev, och det är
 * för bra för att bara ligga i en logg. `scripts/harvest-ai.mjs` plockar ut det
 * ur exporterade filer till `ai-bank.json`, som följer med bygget.
 *
 * Utan nyckel väljer appen sedan ur banken i stället för att fråga:
 *
 * - **En lista** på elevens nivå, helst om något hen tycker om, som hen inte
 *   redan har.
 * - **Startrundans påståenden** för åldern, i stället för de fasta.
 * - **Avbrott** utöver fröna i `breaks.ts`.
 *
 * Banken ersätter aldrig ett anrop som går att göra. Med en nyckel skriver
 * Claude, för det som skrivs för just den här eleven är bättre än det som
 * skrevs för någon annan.
 *
 * Allt här är rent. Banken läses och tolkas på samma sätt som allt annat från
 * en modell: det som inte känns igen faller bort.
 */
import { Break } from '../intro/breaks';
import { IntroBatch, WrittenStatement, WrittenTrait } from '../intro/intro-run';
import { STATEMENTS_PER_INTRO } from '../intro/intro-writing';
import { AgeBand, Profile, TRAIT_IDS, TraitId } from '../intro/profile';
import { skillOf } from '../intro/skill';
import { Random, shuffle } from '../words/shuffle';
import { WordPair, normalize, parseBlocks } from '../words/word-catalog';
import raw from './ai-bank.json';

/** En lista i banken: som Claude skrev den, och för vem. */
export interface BankList {
  name: string;
  /** Nivån den skrevs för, på trappans skala. `null` om den inte gick att se. */
  level: number | null;
  age: AgeBand | null;
  words: readonly WordPair[];
}

export interface Bank {
  lists: BankList[];
  statements: (WrittenStatement & { age: AgeBand | null })[];
  traits: (WrittenTrait & { age: AgeBand | null })[];
  breaks: (Break & { age: AgeBand | null })[];
}

/** Banken som den följer med bygget. */
export const BANK: Bank = readBank(raw);

/** Banken ur något som kanske är en bank. */
export function readBank(value: unknown): Bank {
  const bank: Bank = { lists: [], statements: [], traits: [], breaks: [] };
  const record = asRecord(value);
  if (record === null) {
    return bank;
  }
  for (const item of arrayOf(record['lists'])) {
    const list = asRecord(item);
    const name = text(list?.['name']);
    const [block] = parseBlocks([{ id: 'bank', name, words: list?.['words'] }]);
    if (name !== null && block !== undefined) {
      bank.lists.push({ name, level: levelOf(list?.['level']), age: ageOf(list?.['age']), words: block.words });
    }
  }
  for (const item of arrayOf(record['statements'])) {
    const statement = asRecord(item);
    const say = text(statement?.['text']);
    const opens = text(statement?.['opens']);
    if (say !== null && opens !== null) {
      bank.statements.push({ text: say, opens, age: ageOf(statement?.['age']) });
    }
  }
  for (const item of arrayOf(record['traits'])) {
    const trait = asRecord(item);
    const id = trait?.['trait'];
    const say = text(trait?.['text']);
    const keyed = trait?.['keyed'];
    if (typeof id === 'string' && (TRAIT_IDS as readonly string[]).includes(id) && say !== null && (keyed === 1 || keyed === -1)) {
      bank.traits.push({ trait: id as TraitId, text: say, keyed, age: ageOf(trait?.['age']) });
    }
  }
  for (const item of arrayOf(record['breaks'])) {
    const entry = asRecord(item);
    const say = text(entry?.['text']);
    const opens = text(entry?.['opens']);
    if (say !== null && opens !== null) {
      bank.breaks.push({ text: say, opens, age: ageOf(entry?.['age']) });
    }
  }
  return bank;
}

/** Om något i banken passar åldern. Det som skrevs utan känd ålder passar alla. */
function fits(age: AgeBand | null, wanted: AgeBand | null): boolean {
  return age === null || wanted === null || age === wanted;
}

/**
 * Listan som passar eleven bäst, eller `null` om ingen gör det.
 *
 * Nivån väger tyngst: en lista två steg fel är sämre än en om fel ämne. Sedan
 * intressena — det eleven sagt att hen tycker om, och områden hen svarat sant
 * på — mot listans namn. En lista eleven redan har, till namnet eller till
 * mer än hälften av orden, tas inte. Önskar eleven något tas bara listor vars
 * namn har något med önskemålet att göra.
 */
export function pickList(
  bank: Bank,
  profile: Profile | null,
  taken: { names: readonly string[]; words: readonly WordPair[] },
  wish = '',
  random: Random = Math.random,
): BankList | null {
  const names = new Set(taken.names.map((name) => normalize(name)));
  const known = new Set(taken.words.map((pair) => `${normalize(pair.en)}=${normalize(pair.sv)}`));
  const target = profile === null ? null : skillOf(profile);
  const likes = profile === null ? [] : wordsOf([...profile.interests, ...openedBy(profile)]);
  const wished = wordsOf([wish]);

  const scored = shuffle(bank.lists, random)
    .filter((list) => !names.has(normalize(list.name)))
    .filter((list) => {
      const overlap = list.words.filter((pair) => known.has(`${normalize(pair.en)}=${normalize(pair.sv)}`));
      return overlap.length * 2 <= list.words.length;
    })
    .filter((list) => fits(list.age, profile?.age ?? null))
    .filter((list) => wished.length === 0 || matches(list.name, wished) > 0)
    .map((list) => ({ list, score: levelScore(list.level, target) + matches(list.name, likes) }));

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.list ?? null;
}

function levelScore(level: number | null, target: number | null): number {
  if (target === null) {
    return 0;
  }
  return level === null ? -1.5 : -2 * Math.abs(level - target);
}

/** Områden eleven svarat sant på, i avbrott och startrundan. */
function openedBy(profile: Profile): string[] {
  return (profile.breaks ?? [])
    .filter((note) => note.answer === 'yes' && note.opens !== undefined)
    .map((note) => note.opens!);
}

/** Ord som säger något: tre bokstäver eller fler, så att «och» och «på» inte räknas. */
const STOP = new Set(['och', 'med', 'för', 'som', 'att', 'den', 'det', 'jag', 'har', 'till']);

function wordsOf(texts: readonly string[]): string[] {
  return texts
    .flatMap((item) => normalize(item).split(/[^a-zåäöé]+/))
    .filter((word) => word.length >= 3 && !STOP.has(word));
}

/**
 * Hur många av orden som träffar ett ord i namnet. Samma början räcker — fyra
 * bokstäver, eller hela det kortare ordet — så att «djuren» träffar «Djur på
 * bondgården» och «hemma» träffar «Hus och hem».
 */
function matches(name: string, words: readonly string[]): number {
  const own = wordsOf([name]);
  return words.filter((word) => own.some((other) => alike(word, other))).length;
}

function alike(a: string, b: string): boolean {
  const need = Math.min(4, a.length, b.length);
  return a.slice(0, need) === b.slice(0, need);
}

/**
 * Startrundans påståenden ur banken, för åldern: lika många som Claude hade
 * skrivit, och ett påstående per drag där banken har ett. `null` när banken
 * inte har något att ge.
 */
export function introFromBank(
  bank: Bank,
  age: AgeBand | null,
  shown: readonly string[],
  random: Random = Math.random,
): IntroBatch | null {
  const done = new Set(shown.map((item) => item.toLowerCase()));
  const statements = shuffle(
    bank.statements.filter((item) => fits(item.age, age) && !done.has(item.text.toLowerCase())),
    random,
  )
    .slice(0, STATEMENTS_PER_INTRO)
    .map(({ text: say, opens }) => ({ text: say, opens }));
  const traits: WrittenTrait[] = [];
  for (const id of TRAIT_IDS) {
    const [chosen] = shuffle(
      bank.traits.filter((item) => item.trait === id && fits(item.age, age)),
      random,
    );
    if (chosen !== undefined) {
      traits.push({ trait: chosen.trait, text: chosen.text, keyed: chosen.keyed });
    }
  }
  return statements.length === 0 && traits.length === 0 ? null : { statements, traits };
}

/** Avbrotten ur banken som passar åldern. */
export function breaksFromBank(bank: Bank, age: AgeBand | null): Break[] {
  return bank.breaks.filter((item) => fits(item.age, age)).map(({ text: say, opens }) => ({ text: say, opens }));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function levelOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

function ageOf(value: unknown): AgeBand | null {
  return value === 'child' || value === 'teen' || value === 'adult' ? value : null;
}
