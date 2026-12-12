/**
 * Nivåtestet: åtta svep som hittar var orden ska ligga.
 *
 * Förut var det en trappa med två ord per steg, där båda måste vara rätt. Den
 * hade tre fel. Nivån hängde på just de två orden. Ett slarvfel sänkte ett
 * helt steg. Och den som chansade klarade ett steg var fjärde gång av ren tur.
 *
 * Nu är det ett **rutnät där grenarna växer ihop**. Testet står på en
 * position mellan 0 och `TOP_LEVEL` och frågar ett ord från steget där. Rätt
 * flyttar positionen upp, fel eller vet ej flyttar den ner — med stora hopp
 * först och små sist (`MOVES`). Eftersom två svar med samma hopp tar ut
 * varandra hamnar «rätt, fel» och «fel, rätt» på samma ställe, och vägarna
 * möts. Ett träd med åtta frågor och två utfall vore 511 noder och 256 slut;
 * rutnätet har 81 noder och 16 slutpositioner (`latticeNodes()`), och varje
 * nod går att läsa och pröva.
 *
 * Orden väljs ur `BANK`: tio per steg i stället för två. Vilket ord som visas
 * på ett steg slumpas, så att nivån inte hänger på ett enda ord, men vägen
 * genom rutnätet beror bara på svaren.
 *
 * Här fanns förut två **påhittade ord** (`PSEUDO`) som skulle avslöja
 * chansning. De är avstängda (`PSEUDO_AFTER` är tomt): appen visar bara
 * riktiga ord.
 *
 * Filen håller sitt eget tillstånd men når varken lagret eller en vy.
 */
import { Response } from '../training/word-state';
import { Statement } from '../words/distractors';
import { Random, shuffle } from '../words/shuffle';
import { WordPair } from '../words/word-catalog';
import { TOP_LEVEL } from './profile';

/** Ett prov: ordet, vad som visas, och vad som är rätt. */
export interface Probe {
  en: string;
  shown: string;
  truth: string;
  /**
   * Felsvar åt båda hållen, för när ordet används i varven — som uppvärmning
   * eller som provord. Det falska `shown` står bland dem, eftersom det är
   * fällan ordet valdes för.
   */
  others: { en: readonly string[]; sv: readonly string[] };
}

function t(en: string, sv: string, others: [string, string], othersSv: [string, string]): Probe {
  return { en, shown: sv, truth: sv, others: { en: others, sv: othersSv } };
}

function f(en: string, shown: string, truth: string, others: [string, string], othersSv: [string, string]): Probe {
  return { en, shown, truth, others: { en: others, sv: othersSv } };
}

/**
 * Orden, tio per steg: fem sanna och fem falska påståenden.
 *
 * De två första på varje steg är den gamla trappans, och det är dem
 * `wordsOnStep()` visar när nivån ska beskrivas med exempel. Varje steg ska
 * vara tydligt svårare än det förra, och ett falskt kort ska vara en fälla
 * värd namnet — `actually = aktuellt` och `chef = chef` går den i som tror
 * sig kunna ordet.
 *
 * Stegen motsvarar ungefär: 0–1 lågstadiet, 2–3 högstadiet, 4–5 gymnasiet,
 * 6–8 en van läsare av engelsk skönlitteratur.
 *
 * ANTAGANDE: orden och stegen är satta på känsla. Loggen (`intro.end`) visar
 * vilka ord som faktiskt delar folk, och de som inte gör det kan bytas.
 */
export const BANK: readonly (readonly Probe[])[] = [
  [
    t('cat', 'katt', ['dog', 'bird'], ['hund', 'fågel']),
    f('house', 'bil', 'hus', ['car', 'tree'], ['bil', 'träd']),
    t('apple', 'äpple', ['pear', 'banana'], ['päron', 'banan']),
    t('water', 'vatten', ['milk', 'juice'], ['mjölk', 'saft']),
    t('book', 'bok', ['pen', 'paper'], ['penna', 'papper']),
    t('sun', 'sol', ['moon', 'star'], ['måne', 'stjärna']),
    f('chair', 'bord', 'stol', ['table', 'bed'], ['bord', 'säng']),
    f('boy', 'flicka', 'pojke', ['girl', 'man'], ['flicka', 'man']),
    f('green', 'blå', 'grön', ['blue', 'yellow'], ['blå', 'gul']),
    f('to run', 'att simma', 'att springa', ['to swim', 'to walk'], ['att simma', 'att gå']),
  ],
  [
    t('kitchen', 'kök', ['bedroom', 'bathroom'], ['sovrum', 'badrum']),
    f('breakfast', 'middag', 'frukost', ['dinner', 'lunch'], ['middag', 'lunch']),
    t('weather', 'väder', ['season', 'wind'], ['årstid', 'vind']),
    t('to borrow', 'att låna', ['to buy', 'to sell'], ['att köpa', 'att sälja']),
    t('angry', 'arg', ['happy', 'tired'], ['glad', 'trött']),
    t('neighbour', 'granne', ['friend', 'cousin'], ['vän', 'kusin']),
    f('library', 'bokhandel', 'bibliotek', ['bookshop', 'school'], ['bokhandel', 'skola']),
    f('to remember', 'att glömma', 'att komma ihåg', ['to forget', 'to remind'], ['att glömma', 'att påminna']),
    f('thirsty', 'hungrig', 'törstig', ['hungry', 'tired'], ['hungrig', 'trött']),
    f('often', 'ibland', 'ofta', ['sometimes', 'never'], ['ibland', 'aldrig']),
  ],
  [
    t('although', 'fastän', ['because', 'therefore'], ['eftersom', 'därför']),
    f('nephew', 'farbror', 'brorson', ['uncle', 'cousin'], ['farbror', 'kusin']),
    t('to improve', 'att förbättra', ['to prove', 'to remove'], ['att bevisa', 'att ta bort']),
    t('enough', 'tillräckligt', ['almost', 'quite'], ['nästan', 'ganska']),
    t('surprised', 'förvånad', ['scared', 'bored'], ['rädd', 'uttråkad']),
    t('to explain', 'att förklara', ['to complain', 'to explore'], ['att klaga', 'att utforska']),
    f('actually', 'aktuellt', 'faktiskt', ['currently', 'really'], ['aktuellt', 'verkligen']),
    f('to pretend', 'att påstå', 'att låtsas', ['to claim', 'to intend'], ['att påstå', 'att avse']),
    f('cheap', 'dyr', 'billig', ['expensive', 'free'], ['dyr', 'gratis']),
    f('brave', 'snäll', 'modig', ['kind', 'proud'], ['snäll', 'stolt']),
  ],
  [
    t('reluctant', 'motvillig', ['eager', 'careless'], ['ivrig', 'slarvig']),
    f('eventually', 'eventuellt', 'till slut', ['possibly', 'immediately'], ['eventuellt', 'genast']),
    t('to achieve', 'att uppnå', ['to receive', 'to avoid'], ['att ta emot', 'att undvika']),
    t('reliable', 'pålitlig', ['available', 'flexible'], ['tillgänglig', 'flexibel']),
    t('to suggest', 'att föreslå', ['to suspect', 'to require'], ['att misstänka', 'att kräva']),
    t('ashamed', 'skamsen', ['afraid', 'annoyed'], ['rädd', 'irriterad']),
    f('novel', 'novell', 'roman', ['short story', 'poem'], ['novell', 'dikt']),
    f('to attend', 'att vänta', 'att närvara', ['to wait', 'to assist'], ['att vänta', 'att hjälpa']),
    f('sympathetic', 'sympatisk', 'medkännande', ['likeable', 'polite'], ['sympatisk', 'artig']),
    f('chef', 'chef', 'kock', ['boss', 'waiter'], ['chef', 'servitör']),
  ],
  [
    t('to sue', 'att stämma', ['to sweat', 'to bribe'], ['att svettas', 'att muta']),
    f('sensible', 'sensibel', 'förnuftig', ['sensitive', 'stubborn'], ['sensibel', 'envis']),
    t('to deny', 'att förneka', ['to defy', 'to delay'], ['att trotsa', 'att försena']),
    t('tedious', 'långtråkig', ['tidy', 'tender'], ['prydlig', 'öm']),
    t('to cope', 'att klara av', ['to copy', 'to hope'], ['att kopiera', 'att hoppas']),
    t('thorough', 'grundlig', ['through', 'rough'], ['genom', 'grov']),
    f('to blame', 'att berömma', 'att skylla på', ['to praise', 'to shame'], ['att berömma', 'att skämmas']),
    f('consequently', 'konsekvent', 'följaktligen', ['consistently', 'frequently'], ['konsekvent', 'ofta']),
    f('fabric', 'fabrik', 'tyg', ['factory', 'leather'], ['fabrik', 'läder']),
    f('embarrassed', 'irriterad', 'generad', ['annoyed', 'ashamed'], ['irriterad', 'skamsen']),
  ],
  [
    t('meticulous', 'noggrann', ['careless', 'generous'], ['slarvig', 'generös']),
    f('to procrastinate', 'att förutsäga', 'att skjuta upp', ['to predict', 'to hurry'], ['att förutsäga', 'att skynda']),
    t('to deteriorate', 'att försämras', ['to determine', 'to decorate'], ['att avgöra', 'att dekorera']),
    t('inevitable', 'oundviklig', ['invisible', 'inexcusable'], ['osynlig', 'oförlåtlig']),
    t('to exaggerate', 'att överdriva', ['to examine', 'to excavate'], ['att undersöka', 'att gräva ut']),
    t('ambiguous', 'tvetydig', ['ambitious', 'obvious'], ['ambitiös', 'uppenbar']),
    f('to persuade', 'att förfölja', 'att övertala', ['to pursue', 'to persist'], ['att förfölja', 'att envisas']),
    f('deliberately', 'oavsiktligt', 'avsiktligt', ['accidentally', 'carefully'], ['oavsiktligt', 'försiktigt']),
    f('to resign', 'att resignera', 'att avgå', ['to retire', 'to resist'], ['att resignera', 'att gå i pension']),
    f('gullible', 'skyldig', 'godtrogen', ['guilty', 'grumpy'], ['skyldig', 'sur']),
  ],
  [
    t('to scrutinize', 'att granska', ['to ignore', 'to praise'], ['att ignorera', 'att berömma']),
    f('conspicuous', 'misstänksam', 'iögonfallande', ['suspicious', 'invisible'], ['misstänksam', 'osynlig']),
    t('to alleviate', 'att lindra', ['to elevate', 'to aggravate'], ['att höja', 'att förvärra']),
    t('frugal', 'sparsam', ['fragile', 'fruitful'], ['ömtålig', 'givande']),
    t('candid', 'uppriktig', ['cautious', 'cunning'], ['försiktig', 'listig']),
    t('tenacious', 'ihärdig', ['tender', 'timid'], ['öm', 'blyg']),
    f('to condone', 'att kondolera', 'att ursäkta', ['to condemn', 'to console'], ['att kondolera', 'att trösta']),
    f('complacent', 'medgörlig', 'självbelåten', ['compliant', 'complaining'], ['medgörlig', 'klagande']),
    f('eloquent', 'elegant', 'vältalig', ['elegant', 'eligible'], ['elegant', 'behörig']),
    f('to undermine', 'att understryka', 'att undergräva', ['to underline', 'to undertake'], ['att understryka', 'att åta sig']),
  ],
  [
    t('ubiquitous', 'allestädes närvarande', ['rare', 'unique'], ['sällsynt', 'unik']),
    f('sanguine', 'blodtörstig', 'hoppfull', ['bloodthirsty', 'gloomy'], ['blodtörstig', 'dyster']),
    t('ephemeral', 'kortlivad', ['eternal', 'ethereal'], ['evig', 'eterisk']),
    t('to exacerbate', 'att förvärra', ['to exonerate', 'to exasperate'], ['att frikänna', 'att reta upp']),
    t('laconic', 'fåordig', ['lethargic', 'lavish'], ['slö', 'slösaktig']),
    t('pernicious', 'skadlig', ['precious', 'persistent'], ['dyrbar', 'envis']),
    f('to obfuscate', 'att förtydliga', 'att fördunkla', ['to clarify', 'to obligate'], ['att förtydliga', 'att förplikta']),
    f('fastidious', 'snabb', 'kräsen', ['fast', 'tedious'], ['snabb', 'långtråkig']),
    f('to vindicate', 'att hämnas', 'att rentvå', ['to avenge', 'to vandalize'], ['att hämnas', 'att vandalisera']),
    f('insidious', 'invändig', 'lömsk', ['inside', 'insipid'], ['invändig', 'smaklös']),
  ],
  [
    t('obsequious', 'inställsam', ['arrogant', 'obvious'], ['högfärdig', 'uppenbar']),
    f('to abscond', 'att avstå', 'att rymma', ['to abstain', 'to apologize'], ['att avstå', 'att be om ursäkt']),
    t('perfunctory', 'slentrianmässig', ['perfect', 'peremptory'], ['perfekt', 'myndig']),
    t('recalcitrant', 'motsträvig', ['reliable', 'recurrent'], ['pålitlig', 'återkommande']),
    t('to obviate', 'att undanröja', ['to obey', 'to deviate'], ['att lyda', 'att avvika']),
    t('pusillanimous', 'feg', ['generous', 'pompous'], ['generös', 'pompös']),
    f('to equivocate', 'att jämställa', 'att slingra sig', ['to equate', 'to evaluate'], ['att jämställa', 'att värdera']),
    f('mendacious', 'fattig', 'lögnaktig', ['needy', 'honest'], ['fattig', 'ärlig']),
    f('lugubrious', 'smord', 'dyster', ['lubricated', 'ludicrous'], ['smord', 'löjlig']),
    f('to inveigle', 'att undersöka', 'att locka', ['to investigate', 'to inveigh'], ['att undersöka', 'att fördöma']),
  ],
];

/**
 * Påhittade ord, och en svensk betydelse som låter rimlig.
 *
 * Inga av dem finns. Det är samma knep som ja/nej-proven (LexTALE och Mearas
 * test) använder: andelen «sant» på ord som inte finns mäter chansningen.
 */
export const PSEUDO: readonly { en: string; shown: string }[] = [
  { en: 'to flurge', shown: 'att fnissa' },
  { en: 'brastle', shown: 'skramla' },
  { en: 'cranterous', shown: 'grälsjuk' },
  { en: 'to vorn', shown: 'att varna' },
  { en: 'glendid', shown: 'strålande' },
  { en: 'mallowful', shown: 'mjuk' },
];

/**
 * Hoppen, ett per riktigt ord. Stora först, små sist.
 *
 * Halvsteg som minsta enhet, så att positionerna ligger på ett rutnät och
 * grenarna verkligen möts. Summan av de fyra sista avgör hur fint testet
 * kan skilja: två steg åt vardera hållet.
 *
 * ANTAGANDE: satta på känsla. Med starten mitt på skalan når de båda ändarna.
 */
export const MOVES: readonly number[] = [2, 1.5, 1, 1, 0.5, 0.5, 0.5, 0.5];

/**
 * Var testet börjar: på steg 1, vardagsorden. Förut började det mitt på
 * skalan, och första kortet kunde bli «to sue» eller «thorough» — gymnasieord
 * för en tioåring, eller för en pensionär som inte läst engelska på femtio år.
 * Ett första kort man klarar lär ut hur korten fungerar. Hoppen är stora i
 * början, så den som kan mycket når toppen ändå: rätt på allt ger 1,5 + 7,5.
 */
export const START = 1.5;

/**
 * Efter så många riktiga ord kommer ett påhittat. Tomt: testet visar bara
 * riktiga ord. De påhittade orden förvirrade mer än de mätte — facit efter
 * svaret visade dem som om de fanns — och appen ska bara visa ord.
 */
export const PSEUDO_AFTER: readonly number[] = [];

/** Ett kort i testet. `step` är `null` för ett påhittat ord. */
export interface PlacementCard {
  step: number | null;
  statement: Statement;
}

/** Vad testet kom fram till. */
export interface PlacementResult {
  /** Bästa gissningen, 0–`TOP_LEVEL`. */
  level: number;
  /** Spannet nivån troligen ligger i. Se `skillRange()` i `skill.ts`. */
  range: [number, number];
  /** Orden som frågades, så att varven inte frågar dem som provord igen. */
  asked: string[];
  /** Påhittade ord som besvarades sant. */
  guesses: number;
}

/** Steget en position frågar på. */
export function stepAt(position: number): number {
  return clamp(Math.floor(position), 0, BANK.length - 1);
}

/** Nästa position efter ett svar på kort nummer `index` (0-baserat). */
export function moveFrom(position: number, index: number, right: boolean): number {
  const size = MOVES[Math.min(index, MOVES.length - 1)];
  return clamp(position + (right ? size : -size), 0, TOP_LEVEL);
}

/**
 * Hur många noder rutnätet har, räknat rad för rad. Svaret på «hur stort
 * blir trädet?» — och ett test på att grenarna faktiskt möts.
 */
export function latticeNodes(): number {
  let row = new Set<number>([START]);
  let total = 1;
  for (let index = 0; index < MOVES.length; index++) {
    const next = new Set<number>();
    for (const position of row) {
      next.add(moveFrom(position, index, true));
      next.add(moveFrom(position, index, false));
    }
    total += next.size;
    row = next;
  }
  return total;
}

/** Nivån en slutposition betyder, och spannet runt den. */
export function resultAt(position: number, guesses: number): Pick<PlacementResult, 'level' | 'range'> {
  const level = clamp(Math.floor(position), 0, TOP_LEVEL);
  return {
    level,
    range: [clamp(level - 1 - guesses, 0, TOP_LEVEL), clamp(level + 1, 0, TOP_LEVEL)],
  };
}

export class Placement {
  private position = START;
  /** Riktiga ord som besvarats. Avgör hoppets storlek. */
  private real = 0;
  private guesses = 0;
  private readonly asked: string[] = [];
  private readonly used = new Set<string>();
  private readonly pseudo: { en: string; shown: string }[];
  private card: PlacementCard | null = null;
  /** Positionerna testet stått på, för loggen. */
  readonly path: number[] = [START];

  constructor(private readonly random: Random = Math.random) {
    this.pseudo = shuffle(PSEUDO, random);
    this.card = this.draw();
  }

  /** Så många kort testet har. Alltid lika många. */
  get total(): number {
    return MOVES.length + PSEUDO_AFTER.length;
  }

  get answered(): number {
    return this.asked.length;
  }

  get done(): boolean {
    return this.card === null;
  }

  next(): PlacementCard | null {
    return this.card;
  }

  answer(response: Response): void {
    const card = this.card;
    if (card === null) {
      return;
    }
    this.asked.push(card.statement.asked);
    if (card.step === null) {
      if (response === 'affirm') {
        this.guesses++;
      }
    } else {
      const right = response !== 'unsure' && (response === 'affirm') === card.statement.truthy;
      this.position = moveFrom(this.position, this.real, right);
      this.real++;
      this.path.push(this.position);
    }
    this.card = this.draw();
  }

  /** Vad testet kom fram till, eller `null` innan det är klart. */
  result(): PlacementResult | null {
    if (!this.done) {
      return null;
    }
    return { ...resultAt(this.position, this.guesses), asked: [...this.asked], guesses: this.guesses };
  }

  private draw(): PlacementCard | null {
    const pseudoShown = this.asked.length - this.real;
    const pseudoDue = PSEUDO_AFTER.filter((after) => after <= this.real).length;
    if (pseudoShown < pseudoDue && this.pseudo.length > 0) {
      const item = this.pseudo.shift()!;
      return {
        step: null,
        statement: {
          pair: { en: item.en, sv: item.shown },
          direction: 'en',
          asked: item.en,
          shown: item.shown,
          truthy: false,
        },
      };
    }
    if (this.real >= MOVES.length) {
      return null;
    }
    const step = stepAt(this.position);
    // Det allra första ordkortet är sant. Loggen visade en vuxen gå rakt in i
    // fällan `eventually = eventuellt` som första ordkort, tveka i tjugo
    // sekunder och svepa fel: det första kortet ska lära ut vad ett ordkort
    // är, inte vara testets svåraste.
    const open = BANK[step].filter((probe) => !this.used.has(probe.en));
    const pool = this.real === 0 ? open.filter((probe) => probe.shown === probe.truth) : open;
    const probe = pool[Math.floor(this.random() * pool.length)] ?? BANK[step][0];
    this.used.add(probe.en);
    return { step, statement: statementOf(probe) };
  }
}

/** Provet som det påstående kortet ritar och dömer. */
export function statementOf(probe: Probe): Statement {
  return {
    pair: { en: probe.en, sv: probe.truth },
    direction: 'en',
    asked: probe.en,
    shown: probe.shown,
    truthy: probe.shown === probe.truth,
  };
}

/** Ett prov som glosa, med felsvar åt båda hållen. */
export function pairOf(probe: Probe): WordPair {
  return {
    en: probe.en,
    sv: probe.truth,
    distractorsEn: [...probe.others.en],
    distractorsSv: [...probe.others.sv],
  };
}

/** Orden på ett steg som beskriver nivån: den gamla trappans två. */
export function wordsOnStep(level: number): string[] {
  return (BANK[level] ?? []).slice(0, 2).map((probe) => probe.en);
}

/**
 * Ord den som står på `level` bör kunna: de två stegen närmast under. `null`
 * under steg 2, där de lättaste orden redan är bankens.
 *
 * Det är uppvärmningen i varven. Där stod förut alltid `red = röd` och
 * `dog = hund`, och loggen visade dem inleda varv för en vuxen som klarade
 * `although`. Bara de två första orden på varje steg, som förut: fler gör
 * inte golvet bättre.
 */
export function warmupWords(level: number | null): WordPair[] | null {
  if (level === null || level < 2) {
    return null;
  }
  const top = Math.min(level, BANK.length);
  return [...BANK[top - 2].slice(0, 2), ...BANK[top - 1].slice(0, 2)].map(pairOf);
}

/**
 * Provord till ett varv: ett ord strax under spannet och två strax över.
 *
 * De blandas in bland listans nya ord, och hur de går på första försöket
 * flyttar spannet tyst — se `skillRange()`. Ett ord under som sitter säger
 * inget nytt, men ett som inte sitter säger att golvet ligger för högt. Ett
 * ord över som sitter säger att taket ligger för lågt.
 *
 * `seen` är orden som redan frågats, i testet eller i ett varv. Ett ord frågas
 * bara en gång: andra gången mäter det minnet av förra gången.
 */
export function probeWords(
  range: readonly [number, number],
  seen: (en: string) => boolean,
  random: Random = Math.random,
): { pair: WordPair; step: number }[] {
  const [low, high] = range;
  const steps = [low - 1, high, high + 1].filter((step) => step >= 0 && step < BANK.length);
  const picked: { pair: WordPair; step: number }[] = [];
  for (const step of steps) {
    const open = BANK[step].filter((probe) => !seen(probe.en));
    if (open.length > 0) {
      picked.push({ pair: pairOf(open[Math.floor(random() * open.length)]), step });
    }
  }
  return picked;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}
