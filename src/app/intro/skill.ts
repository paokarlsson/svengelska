/**
 * Nivån som den spåras: testet i startrundan, flyttat av varven sedan dess.
 *
 * **Nivån är ett spann**, «mellan 3 och 5», och inte ett steg. Testet är tio
 * kort; det räcker för att börja men inte för att veta, och ett spann säger
 * hur mycket appen vet. Varven smalnar av det: en lista mitt i spannet som går
 * lagom bra drar ihop det runt listans nivå, en för lätt lista lyfter golvet,
 * en för svår sänker taket. Provorden — ett ord strax under spannet och två
 * strax över i varje ny lista — vidgar det igen när det ligger fel.
 *
 * Det enda steg resten av appen ser är `skillOf()`: mitten av spannet.
 *
 * **Bara ord som aldrig setts räknas**, och bara första gången. Det är de enda
 * kort där «rätt i tempo» betyder *kunde redan*. Satt nästan alla låg listan
 * under nivån; satt nästan inga låg den över. En lista mitt emellan är en
 * lista som gör sitt jobb, och säger inget nytt.
 *
 * Nivån flyttas aldrig längre än listan bär. Den som klarar en lista skriven
 * för steg 1 har inte visat att hen kan steg 6, bara att hen kan steg 2 — och
 * den som kan steg 6 sedan förut står kvar där.
 *
 * Allt här är rent. Anteckningarna görs av `ProfileStore.noteRound()`.
 */
import { WordPair } from '../words/word-catalog';
import { warmupWords, wordsOnStep } from './placement';
import { Profile, RoundNote, TOP_LEVEL } from './profile';

/** Nya kort ett varv behöver för att säga något om nivån. Ett varv med tio nya ord har tjugo. */
export const MIN_ANSWERED = 8;

/**
 * Andel rätt i tempo på första varvet som betyder att listan var för lätt,
 * och den som betyder att den var för svår.
 *
 * Inte symmetriska, och det är med flit: ett sant/falskt-kort är ett myntkast,
 * så den som chansar på allt hamnar kring hälften. Under en fjärdedel betyder
 * att även gissningarna tröt — eller att hen ärligt sa vet ej.
 *
 * ANTAGANDE: satta på känsla.
 */
export const TOO_EASY = 0.85;
export const TOO_HARD = 0.25;

/** Spannet nivån ligger i, lägst och högst. */
export type Range = [number, number];

/**
 * Spannet nivån ligger i just nu, eller `null` om inget vet.
 *
 * Börjar i testets spann (eller i testets steg, för en profil från före
 * spannet, eller i första varvets nivå för den som hoppade över testet) och
 * flyttas av varje varv i tur och ordning.
 */
export function skillRange(profile: Profile): Range | null {
  const rounds = profile.rounds ?? [];
  const start = profile.range ?? (profile.level !== null ? [profile.level, profile.level] : null);
  const first = rounds.find(counts)?.aim ?? null;
  let range: Range | null = start !== null ? [start[0], start[1]] : first !== null ? [first, first] : null;
  if (range === null) {
    return null;
  }
  for (const round of rounds) {
    range = narrowed(range, round);
  }
  return range;
}

/** Nivån som listorna skrivs mot, 0–`TOP_LEVEL`, eller `null` om inget vet. Mitten av spannet. */
export function skillOf(profile: Profile): number | null {
  const range = skillRange(profile);
  return range === null ? null : Math.round((range[0] + range[1]) / 2);
}

/**
 * Spannet efter ett varv.
 *
 * Provorden först. Ett ord över spannet som satt direkt lyfter taket till
 * steget ovanför ordet; ett ord under som inte satt sänker golvet till ordets
 * steg. Ett ord över som inte satt, eller under som satt, är väntat och säger
 * inget. Ett enda ord flyttar bara ena kanten: det vidgar spannet, och det är
 * listorna som smalnar av det.
 *
 * Sedan listans nya ord, med samma trösklar som förut. För lätt: golvet går
 * till steget ovanför listan. För svårt: taket till steget under. Lagom: nivån
 * ligger nära listans, och spannet dras ihop till ett steg runt den — men bara
 * om listan låg i eller intill spannet. En lagom lista långt under säger att
 * även lätta ord tar tid, inte var nivån ligger.
 */
export function narrowed(range: Range, round: RoundNote): Range {
  let [low, high] = range;
  for (const probe of round.probes ?? []) {
    if (probe.hit && probe.step >= high) {
      high = Math.min(TOP_LEVEL, probe.step + 1);
    } else if (!probe.hit && probe.step < low) {
      low = Math.max(0, probe.step);
    }
  }
  if (counts(round)) {
    const rate = round.hits / round.answered;
    const aim = round.aim;
    if (rate >= TOO_EASY) {
      low = Math.min(TOP_LEVEL, Math.max(low, aim + 1));
      high = Math.max(high, low);
    } else if (rate <= TOO_HARD) {
      high = Math.max(0, Math.min(high, aim - 1));
      low = Math.min(low, high);
    } else if (aim >= low - 1 && aim <= high + 1) {
      low = Math.max(low, aim - 1);
      high = Math.min(high, aim + 1);
    }
  }
  return low <= high ? [low, high] : [high, low];
}

/** Nivån efter ett varv, för den som bara har ett steg. Se `narrowed()`. */
export function moved(skill: number, round: RoundNote): number {
  const [low, high] = narrowed([skill, skill], round);
  return Math.round((low + high) / 2);
}

function counts(round: RoundNote): boolean {
  return round.answered >= MIN_ANSWERED;
}

/**
 * Nivån som modellen får läsa den: med *orden* och inte med en siffra.
 *
 * «Nivå 3 av 9» betyder något bara för den som sett trappan; «klarar although
 * men inte reluctant» betyder samma sak för alla som kan engelska, och det är
 * en sådan läsare som ska välja nästa ord.
 */
export function describeSkill(profile: Profile): string | null {
  const skill = skillOf(profile);
  if (skill === null) {
    return null;
  }
  const lines = [levelText(skill)];
  const [low, high] = skillRange(profile) ?? [skill, skill];
  if (high - low >= 2) {
    const sure = low > 0 ? `eleven klarar säkert ord som ${quoted(wordsOnStep(low - 1))}` : 'eleven kan ha svårt även med de lättaste orden';
    const above = high < TOP_LEVEL ? `, men troligen inte ${quoted(wordsOnStep(high))}` : '';
    lines.push(`Nivån är osäker än: ${sure}${above}.`);
  }
  if (profile.level !== null && skill !== profile.level) {
    lines.push(
      skill > profile.level
        ? 'Det är högre än provet i början sa: eleven har klarat nya listor nästan felfritt på första försöket.'
        : 'Det är lägre än provet i början sa: nya listor har varit för svåra på första försöket.',
    );
  }
  return lines.join(' ');
}

function levelText(level: number): string {
  const passed = quoted(level > 0 ? wordsOnStep(level - 1) : []);
  const failed = quoted(wordsOnStep(level));
  if (level <= 0) {
    return `Nivå: klarar inte de lättaste orden (${failed}) än. Börja från början.`;
  }
  if (level >= TOP_LEVEL) {
    return `Nivå: klarar även ord som ${passed}. Välj ord som utmanar någon som läser engelska obehindrat — inga ord en gymnasieelev redan kan.`;
  }
  return `Nivå: klarar ord som ${passed}, men inte ${failed}.`;
}

function quoted(words: readonly string[]): string {
  return words.map((word) => `«${word}»`).join(' och ');
}

/**
 * Uppvärmningsorden för den här eleven, eller `null` för mätstickan i
 * `calibration.ts`.
 *
 * Bara nivå som är *prövad*: provets, eller den lägre nivå varven flyttat ner
 * den till. En nivå som varven flyttat upp har inga ord som eleven bevisligen
 * kan, bara ord hen klarade på första försöket i en lista.
 */
export function warmupFor(profile: Profile | null): WordPair[] | null {
  if (profile === null || profile.level === null) {
    return null;
  }
  return warmupWords(Math.min(profile.level, skillRange(profile)?.[0] ?? profile.level));
}

/**
 * Nivån som den sägs till den som övar.
 *
 * Sagd som var det är lagom att börja och inte som ett betyg: den som nyss
 * svept fel på `house` ska inte mötas av en nolla.
 */
export function sayLevel(level: number): string {
  if (level <= 0) {
    return 'Vi börjar från början, med de vanligaste orden.';
  }
  if (level <= 2) {
    return 'Du kan vardagsorden. Vi bygger vidare därifrån.';
  }
  if (level <= 4) {
    return 'Du kan mer än vardagsorden. Det blir ord med lite motstånd.';
  }
  if (level <= 6) {
    return 'Du har ett stort ordförråd. Det blir ord som inte står i läroboken.';
  }
  if (level < TOP_LEVEL) {
    return 'Du kan mycket redan. Det blir ord som får dig att tänka efter.';
  }
  return 'Du klarade allt jag hade. Nu får jag leta efter ord du inte kan.';
}

/**
 * Så många trappsteg under nivån en lista får ligga innan den är för lätt.
 *
 * Två, samma gräns som banken väljer efter: där är en lista två steg fel
 * sämre än en om fel ämne. Ett steg under är medvind; två är ord man redan
 * kan. ANTAGANDE: satt på känsla.
 */
export const TOO_FAR_BELOW = 2;

/**
 * Om en lista ligger så långt under nivån att det är värt att säga det.
 *
 * Utan nyckel är det vad en vuxen som klarade «although» i startrundan annars
 * möter: byggets lågstadielistor, och ingen förklaring till varför. `false`
 * när nivån eller listans nivå är okänd — då vet appen inte, och säger inget.
 */
export function tooEasy(profile: Profile | null, aim: number | null): boolean {
  if (profile === null || aim === null) {
    return false;
  }
  const skill = skillOf(profile);
  return skill !== null && skill - aim >= TOO_FAR_BELOW;
}

/**
 * Om en lista ligger på lagom nivå: varken `TOO_FAR_BELOW` steg under nivån
 * eller lika långt över. Okänd nivå, på listan eller eleven, räknas som lagom
 * — appen vet inte bättre, och då ska den inte låtsas det.
 */
export function lagom(profile: Profile | null, aim: number | null): boolean {
  const skill = profile === null ? null : skillOf(profile);
  return skill === null || aim === null || Math.abs(skill - aim) < TOO_FAR_BELOW;
}

/**
 * Om en inbyggd lista ska döljas: det finns en nyckel, så appen kan skriva
 * något bättre, och listan ligger `TOO_FAR_BELOW` steg eller mer under nivån.
 *
 * Bara byggets listor. En egen lista har någon bett om, och den står kvar.
 * Orden försvinner inte: ett ord som setts kommer tillbaka i repetitionen som
 * förut, oavsett vilken lista det kom ur.
 */
export function outgrown(profile: Profile | null, aim: number | null, builtIn: boolean, hasKey: boolean): boolean {
  return hasKey && builtIn && tooEasy(profile, aim);
}
