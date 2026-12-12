/**
 * Varvsdirigenten: det som gör en hög kort till ett varv.
 *
 * Den håller varvets ordning, lämnar ifrån sig en *uppgift* — inte en vy — och
 * tar emot vad som hände. Vad det betyder avgör motorn; vilka ord varvet består
 * av avgör `round.ts`; vad ett svar gör med planen avgör `word-state.ts`. Det
 * dirigenten äger är varvets eget minne: vad som står kvar, vad som missades
 * och ska tillbaka, och när det är slut.
 *
 * Skillnaden mot passet som fanns före grenen är att varvet är *bestämt i
 * förväg*. Ett pass drog nästa ord ur en viktad fördelning tills tjugo svar var
 * givna; ett varv är tio ord åt båda hållen, och de tjugo korten är kända innan
 * det första visas. Det är vad som gör «tio ord åt båda hållen» till ett löfte
 * i stället för en förhoppning, och det är också vad som låter en
 * repetitionsplan ta över urvalet: en plan som drar ett ord i taget är ingen
 * plan.
 */
import type { ProbeNote } from '../intro/profile';
import { Channel } from '../services/progress-store';
import { Statement, statementFor, statementWith } from '../words/distractors';
import { Random, pick } from '../words/shuffle';
import { DirectedWord, WordPair, pairKey, wordKey } from '../words/word-catalog';
import { CALIBRATION_CARDS, CalibrationCard, EASY_WORDS, calibrationCards } from './calibration';
import { ROUND_WORDS, pickRoundWords, roundCards } from './round';
import { TrainingEngine } from './training-engine';
import { Outcome, Response, isCorrect } from './word-state';

/**
 * En uppgift på skärmen.
 *
 * `calibration` är kanalen provet mäter, och `null` för ett kort som räknas.
 * Att de två går genom samma fält och inte genom två sorters uppgift är
 * medvetet: för den som övar är de samma kort med samma gest, och skulle de bli
 * två typer i koden blir de förr eller senare två kort på skärmen.
 */
export interface Task {
  statement: Statement;
  calibration: Channel | null;
}

/** Vad ett varv slutade med. */
export interface RoundSummary {
  /** Kort som räknades. Kalibreringen ingår inte. */
  answered: number;
  hits: number;
  slow: number;
  misses: number;
  unsure: number;
  /** Ord varvet innehöll. Färre än tio betyder att det inte fanns fler. */
  words: number;
  /** Håll som flyttade upp en låda i planen. */
  advanced: readonly DirectedWord[];
  /** Ord som sitter åt båda hållen. */
  mastered: number;
  /** Varvets längsta svit av svar i tempo. Se `streak`. */
  longest: number;
  /**
   * Håll som aldrig setts förut: hur många som besvarades, och hur många av dem
   * som var rätt i tempo på första försöket. Det enda i varvet som säger vad
   * någon kunde *innan* övningen — se `intro/skill.ts`.
   */
  fresh: { answered: number; hits: number };
  /**
   * Varvets kort på första försöket: hur många som besvarades, och hur många
   * av dem som var rätt. Omförsöken räknas inte, så att «rätt av» står mot
   * varvets längd och inte mot en siffra som växer med felen.
   */
  firstTry: { answered: number; hits: number };
  /**
   * Provorden: steget de kom från och om första försöket från engelska satt i
   * tempo. Räknas inte in i `fresh`, eftersom de inte ligger på listans nivå.
   * Se `probeWords()` i `intro/placement.ts`.
   */
  probes: ProbeNote[];
}

/** Ett provord till varvet, och steget i nivåtestets bank det kom från. */
export interface RoundProbe {
  pair: WordPair;
  step: number;
}

/**
 * Så många gånger ett kastat kalibreringsprov får ersättas.
 *
 * Ett tak, eftersom den som svepar «vet ej» på allt annars aldrig kommer förbi
 * kalibreringen. Går provet inte att mäta lämnas kanalen omätt och golvet blir
 * grundvärdet — det är ett sämre golv, men ett varv som aldrig börjar är sämre
 * än så.
 */
const MAX_REPLACEMENTS = 4;

export class TrainingSession {
  private readonly calibration: CalibrationCard[];
  private readonly cards: DirectedWord[];
  private readonly retry: DirectedWord[] = [];
  /**
   * Kort som redan fått sin andra chans.
   *
   * Utan taket tar varvet aldrig slut för den som svarar «vet ej» på allt: kön
   * lägger tillbaka kortet, det besvaras likadant, och det läggs tillbaka igen.
   * En andra chans är en andra chans — en tredje är en loop.
   */
  private readonly retried = new Set<string>();
  private readonly easy: readonly WordPair[];
  /** Lådan varje håll stod i när varvet började, för att kunna se rörelsen. */
  private readonly before = new Map<string, number>();
  /** Varvets kort uppslagna på nyckel. Köerna töms; den här gör det inte. */
  private readonly lookup = new Map<string, DirectedWord>();
  /** Håll som aldrig setts förut och ännu inte besvarats i varvet. */
  private readonly unseen = new Set<string>();
  private readonly freshTally = { answered: 0, hits: 0 };
  private readonly firstTally = { answered: 0, hits: 0 };
  /** Kort som besvarats minst en gång i varvet. */
  private readonly tried = new Set<string>();
  /** Provordens steg, efter ordets nyckel. */
  private readonly probeSteps = new Map<string, number>();
  private readonly probeNotes: ProbeNote[] = [];

  /**
   * Kort varvet lovade. Ett fält och ingen längd: köerna töms medan de spelas.
   * Krymper bara när ett kort kastas — se `discard()`.
   */
  private size: number;

  private answers = 0;
  private run = 0;
  private longestRun = 0;
  private replacements = 0;
  /** Nyckeln på kortet som just besvarades, för spärren mot upprepning. */
  private last: string | null = null;
  private readonly tally: Record<Outcome, number> = { hit: 0, slow: 0, miss: 0, unsure: 0 };

  constructor(
    private readonly engine: TrainingEngine,
    /** Hela katalogen. Repetitionen tar allt som setts, oavsett lista. */
    private readonly catalog: readonly WordPair[],
    /** Listan nya ord hämtas ur. */
    fresh: readonly WordPair[],
    private readonly random: Random = Math.random,
    now: number = Date.now(),
    /**
     * Uppvärmningsord på elevens nivå, om de är kända. Se `warmupWords()`.
     *
     * `null` stänger av uppvärmningen: varvet visar då bara sina egna kort, och
     * golvet mäts i stället på de ord i varvet som redan satt när det började.
     */
    private readonly warmup: readonly WordPair[] | null = EASY_WORDS,
    /**
     * Provord att blanda in bland de nya orden. Läggs först bland dem, så att
     * de kommer med om det finns plats för nya ord alls.
     */
    probes: readonly RoundProbe[] = [],
  ) {
    for (const probe of probes) {
      this.probeSteps.set(pairKey(probe.pair), probe.step);
    }
    const words = pickRoundWords(
      catalog,
      [...probes.map((probe) => probe.pair), ...fresh],
      (word) => engine.statFor(word),
      now,
      engine.newBudget(catalog, now),
    );
    this.cards = roundCards(words, random);
    this.size = this.cards.length;
    this.easy = engine.masteredWords(catalog);
    // Ett tomt varv kalibreras inte. Golvet är ett instrument för att mäta
    // korten som kommer, och kommer inga kort finns ingenting att mäta.
    this.calibration =
      this.size === 0 || warmup === null ? [] : calibrationCards(this.easy, random, warmup);

    for (const card of this.cards) {
      const key = keyOf(card);
      const stat = engine.statFor(card);
      this.before.set(key, stat.box);
      this.lookup.set(key, card);
      if (stat.firstSeen === null) {
        this.unseen.add(key);
      }
    }
  }

  get answered(): number {
    return this.answers;
  }

  /** Provorden som fick plats i varvet, på engelska. */
  get probesInRound(): string[] {
    const shown = new Set([...this.lookup.values()].map((word) => pairKey(word.pair)));
    return [...this.probeSteps.keys()]
      .filter((key) => shown.has(key))
      .map((key) => [...this.lookup.values()].find((word) => pairKey(word.pair) === key)!.pair.en);
  }

  /**
   * Sviten: rätta svar i tempo sedan det senaste felet.
   *
   * Tre regler, och de är samma räkning som gav kortet sitt tredje svar:
   *
   * - Ett rätt i tempo lägger till ett.
   * - Ett **fel** nollar sviten.
   * - Ett **«vet ej»** rör den inte. Inte heller ett rätt som var segt.
   *
   * Det mellersta och det sista är hela poängen. Priset på en gissning låg
   * förut i repetitionsplanen, som ingen ser; här ligger det på skärmen. Den
   * som inte vet behåller sin svit genom att säga det och riskerar den genom
   * att chansa — och det är första gången ärlighet är det som *syns* löna sig.
   *
   * Kalibreringen räknas inte. Den är ett instrument och ingen övning.
   */
  get streak(): number {
    return this.run;
  }

  /** Så många kort varvet lovar. Missar som kommer tillbaka ingår inte. */
  get target(): number {
    return this.size;
  }

  /** Ord i varvet. Noll betyder att ingenting var moget och inget nytt fanns. */
  get words(): number {
    // Uppåt: ett ord vars ena håll kastats efter att det andra besvarats var
    // ändå med i varvet.
    return Math.ceil(this.size / 2);
  }

  /** Om varvet blev kortare än det ska vara — då finns inte mer att öva nu. */
  get short(): boolean {
    return this.words < ROUND_WORDS;
  }

  get done(): boolean {
    return (
      this.calibration.length === 0 && this.cards.length === 0 && this.retry.length === 0
    );
  }

  /** Nästa uppgift, eller `null` när varvet är slut. */
  nextTask(): Task | null {
    const probe = this.calibration[0];
    if (probe !== undefined) {
      return {
        statement: statementWith(
          probe.word.pair,
          probe.word.direction,
          this.pool(probe.word.pair),
          probe.truthy,
          this.random,
        ),
        calibration: probe.channel,
      };
    }

    const next = this.cards[0] ?? this.pickRetry();
    if (next === undefined) {
      return null;
    }
    return {
      statement: statementFor(next.pair, next.direction, this.catalog, this.random),
      calibration: null,
    };
  }

  /**
   * Ett besvarat kort.
   *
   * Kalibreringen och varvet skiljs åt här och ingen annanstans: ett prov går
   * till kanalens golv och lämnar varken dom eller låda efter sig, medan ett
   * kort som räknas går hela vägen genom motorn.
   *
   * Returnerar vad svaret blev, eller `null` för ett prov — som inte blir
   * något.
   */
  record(task: Task, response: Response, seconds: number | null): Outcome | null {
    if (task.calibration !== null) {
      this.recordProbe(task.calibration, response, seconds);
      return null;
    }

    // Utan uppvärmning mäts golvet på varvets egna kort: ett ord som satt redan
    // när varvet började och nu besvaras rätt är just «ett ord man kan».
    if (this.warmup === null && response !== 'unsure' && this.isEasy(task.statement.pair)) {
      const truthy = task.statement.truthy;
      if ((response === 'affirm') === truthy) {
        this.engine.calibrate(`${task.statement.direction}:${truthy}` as Channel, seconds);
      }
    }
    const outcome = this.engine.record(task.statement, response, seconds);
    this.tally[outcome]++;
    this.answers++;
    if (outcome === 'hit') {
      this.run++;
      this.longestRun = Math.max(this.longestRun, this.run);
    } else if (outcome === 'miss') {
      this.run = 0;
    }

    const word: DirectedWord = {
      pair: task.statement.pair,
      direction: task.statement.direction,
    };
    if (!this.tried.has(keyOf(word))) {
      this.tried.add(keyOf(word));
      this.firstTally.answered++;
      if (isCorrect(outcome)) {
        this.firstTally.hits++;
      }
    }
    // Bara första försöket. Andra chansen kommer efter att facit visats.
    if (this.unseen.delete(keyOf(word))) {
      const step = this.probeSteps.get(pairKey(word.pair));
      if (step === undefined) {
        this.freshTally.answered++;
        if (outcome === 'hit') {
          this.freshTally.hits++;
        }
      } else if (word.direction === 'en') {
        // Bara från engelska, som i testet: det är det hållet stegen mättes åt.
        this.probeNotes.push({ step, hit: outcome === 'hit' });
      }
    }
    this.take(word);
    this.last = pairKey(word.pair);
    if (!isCorrect(outcome)) {
      this.queueRetry(word);
    }
    return outcome;
  }

  /**
   * Kastar en glosa ur varvet, åt båda hållen: kort som inte visats än, och kort
   * som väntar på sin andra chans. Varvet lovar då så många färre kort — ett
   * kastat kort är inget kort som återstår.
   *
   * Svaren som redan getts står kvar. De var svar, och mätningen av dem ändras
   * inte av att ordet visade sig vara omöjligt.
   */
  discard(pair: WordPair): void {
    const gone = pairKey(pair);
    const before = this.cards.length;
    for (let i = this.cards.length - 1; i >= 0; i--) {
      if (pairKey(this.cards[i].pair) === gone) {
        this.cards.splice(i, 1);
      }
    }
    this.size -= before - this.cards.length;
    for (let i = this.retry.length - 1; i >= 0; i--) {
      if (pairKey(this.retry[i].pair) === gone) {
        this.retry.splice(i, 1);
      }
    }
  }

  summary(): RoundSummary {
    const advanced = [...this.before.entries()]
      .filter(([key, box]) => this.boxNow(key) > box)
      .map(([key]) => this.wordFor(key))
      .filter((word): word is DirectedWord => word !== null);

    return {
      answered: this.answers,
      hits: this.tally.hit,
      slow: this.tally.slow,
      misses: this.tally.miss,
      unsure: this.tally.unsure,
      words: this.words,
      advanced,
      mastered: this.engine.masteredCount(this.catalog),
      longest: this.longestRun,
      fresh: { ...this.freshTally },
      firstTry: { ...this.firstTally },
      probes: [...this.probeNotes],
    };
  }

  /**
   * Ett kalibreringsprov.
   *
   * Ett «vet ej» betyder att det lätta ordet inte var lätt, och då är mätningen
   * värdelös: golvet ska vara tiden för ett ord man kan, och det här var inte
   * ett. Provet kastas och ett nytt kort dras — utan den regeln kan ett enda
   * glömt ord sänka golvet för hela varvet, och då bedöms varje efterföljande
   * ord orättvist som snabbt.
   */
  private recordProbe(channel: Channel, response: Response, seconds: number | null): void {
    const probe = this.calibration.shift();
    if (probe === undefined) {
      return;
    }
    if (response !== 'unsure') {
      this.engine.calibrate(channel, seconds);
      return;
    }
    if (this.replacements >= MAX_REPLACEMENTS) {
      return;
    }
    this.replacements++;
    const replacement = this.freshProbe(probe);
    if (replacement !== null) {
      this.calibration.unshift(replacement);
    }
  }

  /**
   * Ett nytt prov i samma kanal, på ett annat ord än det som kastades.
   *
   * Kanalen står fast och bara ordet byts: det är kanalen som ska mätas, och
   * ett prov som bytte kanal vore ett prov som mätte fel golv.
   */
  private freshProbe(discarded: CalibrationCard): CalibrationCard | null {
    const pool =
      this.easy.length >= CALIBRATION_CARDS
        ? this.easy
        : this.warmup !== null && this.warmup.length >= CALIBRATION_CARDS
          ? this.warmup
          : EASY_WORDS;
    const candidates = pool.filter(
      (pair) => pairKey(pair) !== pairKey(discarded.word.pair),
    );
    const pair = pick(candidates, this.random);
    return pair === null ? null : { ...discarded, word: { ...discarded.word, pair } };
  }

  /** Om ordet satt redan när varvet började. */
  private isEasy(pair: WordPair): boolean {
    const key = pairKey(pair);
    return this.easy.some((known) => pairKey(known) === key);
  }

  /** Tar kortet ur den kö det stod i. */
  private take(word: DirectedWord): void {
    const key = keyOf(word);
    const index = this.cards.findIndex((card) => keyOf(card) === key);
    if (index >= 0) {
      this.cards.splice(index, 1);
      return;
    }
    const waiting = this.retry.findIndex((card) => keyOf(card) === key);
    if (waiting >= 0) {
      this.retry.splice(waiting, 1);
    }
  }

  /**
   * Ett kort som gick fel — eller fick «vet ej» — kommer tillbaka *efter* de
   * tjugo, inte i stället för ett av dem.
   *
   * Varvet ska täcka varje ord åt båda hållen minst en gång, och ett varv som
   * kortas av sina egna misstag täcker minst där det behövs mest. Att ordet
   * ändå kommer igen inom varvet är hela skälet till att kön finns.
   */
  private queueRetry(word: DirectedWord): void {
    const key = keyOf(word);
    if (this.retried.has(key) || this.retry.some((card) => keyOf(card) === key)) {
      return;
    }
    this.retried.add(key);
    this.retry.push(word);
  }

  /**
   * Nästa kort ur återkomstkön, med samma spärr som varvet självt har.
   *
   * Ligger `dog = hund` direkt efter `hund = dog` mäts korttidsminnet och inte
   * glosan, och det gäller lika mycket för ett kort som kommer tillbaka som för
   * ett som kommer första gången. Finns inget annat att ta får ordet komma
   * ändå: ett varv som vägrar avsluta är sämre än ett upprepat kort.
   */
  private pickRetry(): DirectedWord | undefined {
    const fresh = this.retry.find((card) => pairKey(card.pair) !== this.last);
    return fresh ?? this.retry[0];
  }

  /** Blocket ett kalibreringsord hämtar sina felsvar ur. */
  private pool(pair: WordPair): readonly WordPair[] {
    return this.catalog.some((other) => pairKey(other) === pairKey(pair))
      ? this.catalog
      : [pair, ...this.catalog];
  }

  private boxNow(key: string): number {
    const word = this.wordFor(key);
    return word === null ? 0 : this.engine.statFor(word).box;
  }

  private wordFor(key: string): DirectedWord | null {
    return this.lookup.get(key) ?? null;
  }
}

function keyOf(word: DirectedWord): string {
  return wordKey(word.pair, word.direction);
}
