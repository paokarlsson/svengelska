/**
 * Startrundan: vad du vill öva på, och var orden ska ligga.
 *
 * Två delar, och inga frågor om vem man är:
 *
 * 1. **Kategorierna.** Tolv teman att trycka i (`CATEGORIES`). Det är vad listorna
 *    skrivs om, och det enda appen frågar. Resten lär den sig av vilka listor
 *    som väljs och vilka ord som sitter.
 * 2. **Nivåtestet.** Åtta svep, bara riktiga ord, i ett rutnät
 *    där grenarna växer ihop. Se `placement.ts`.
 *
 * Här fanns förut påståenden om intressen, ålder och skäl, avbrott och
 * följdfrågor som Claude skrev. De gav mest brus, och var femton kort innan
 * det första ordet. Ålder behövs inte längre heller: testet börjar mitt på
 * skalan och hittar rätt på några hopp.
 *
 * Filen håller sitt eget tillstånd men når varken lagret eller en vy, av samma
 * skäl som `TrainingSession`: reglerna ska gå att pröva utan en skärm.
 */
import { Response } from '../training/word-state';
import { Statement } from '../words/distractors';
import { Random } from '../words/shuffle';
import { Placement, PlacementResult } from './placement';
import { Profile } from './profile';

/** Vilken del av rundan ett kort hör till. Vyn sätter rubrik efter det. */
export type IntroPhase = 'pick' | 'words';

/** Ett tema att välja. `interest` står i frågan när en lista skrivs. */
export interface Category {
  id: string;
  label: string;
  interest: string;
}

/**
 * Temana. Tolv, breda nog att passa en tioåring, en fyrtioåring och en
 * pensionär lika bra: varje tema ska ha något för alla tre. «Spel» är både
 * tv-spel, brädspel och korsord; «Hem och trädgård» och «Familj och vänner»
 * fanns inte förut, och «Jobb och vardag» var inget för den som går i skolan
 * eller har gått i pension.
 *
 * `interest` är vad Claude får läsa, och därför skrivet brett med exempel.
 *
 * ANTAGANDE: urvalet är satt på känsla.
 */
export const CATEGORIES: readonly Category[] = [
  { id: 'animals', label: 'Djur och natur', interest: 'djur, natur och friluftsliv' },
  { id: 'food', label: 'Mat och dryck', interest: 'mat, matlagning, bakning och att äta ute' },
  { id: 'travel', label: 'Resor', interest: 'resor och semester' },
  { id: 'sport', label: 'Sport och motion', interest: 'sport, motion och att röra på sig' },
  { id: 'music', label: 'Musik', interest: 'musik och sång' },
  { id: 'film', label: 'Film, tv och böcker', interest: 'film, tv-serier och böcker' },
  { id: 'games', label: 'Spel', interest: 'spel av alla slag: tv-spel, brädspel, kortspel och korsord' },
  { id: 'home', label: 'Hem och trädgård', interest: 'hemmet, trädgården och att laga och bygga saker' },
  { id: 'people', label: 'Familj och vänner', interest: 'familj, vänner och att umgås' },
  { id: 'tech', label: 'Teknik och vetenskap', interest: 'teknik, mobiler, datorer och vetenskap' },
  { id: 'body', label: 'Hälsa och kropp', interest: 'hälsa, kroppen och att må bra' },
  { id: 'everyday', label: 'Skola och jobb', interest: 'skola, jobb och vardag' },
];

/**
 * Ett kort i startrundan.
 *
 * `pick` är kategorierna, och besvaras med `choose()`. `probe` är ett riktigt
 * sant/falskt-kort; `level` är steget det frågar på, `null` för ett påhittat ord.
 */
export type IntroCard =
  | { kind: 'pick'; phase: 'pick'; options: readonly Category[] }
  | { kind: 'probe'; phase: 'words'; level: number | null; statement: Statement };

/** Ett påstående Claude skrivit, och ordområdet «sant» öppnar. Används av banken. */
export interface WrittenStatement {
  text: string;
  opens: string;
}

/** Det Claude skrev åt den gamla startrundan. Finns kvar för bankens skull. */
export interface IntroBatch {
  statements: WrittenStatement[];
}

const PICK: IntroCard = { kind: 'pick', phase: 'pick', options: CATEGORIES };

export class IntroRun {
  private readonly placement: Placement;
  /** `null` tills kategorierna valts. Ett tomt val är också ett val. */
  private chosen: string[] | null = null;
  private current: IntroCard | null = PICK;

  constructor(random: Random = Math.random) {
    this.placement = new Placement(random);
  }

  /** Svar hittills, kategorierna inräknade. */
  get answered(): number {
    return (this.chosen === null ? 0 : 1) + this.placement.answered;
  }

  get done(): boolean {
    return this.current === null;
  }

  /** Andelen av rundan som är avklarad, 0–1. Rundan är alltid lika lång. */
  get progress(): number {
    return this.answered / (1 + this.placement.total);
  }

  /** Positionerna testet stått på, för loggen. */
  get path(): readonly number[] {
    return this.placement.path;
  }

  /** Nästa kort, eller `null` när rundan är slut. */
  next(): IntroCard | null {
    return this.current;
  }

  /** Kategorierna som valts. Okända id:n släpps. */
  choose(ids: readonly string[]): void {
    if (this.chosen !== null) {
      return;
    }
    this.chosen = CATEGORIES.filter((category) => ids.includes(category.id)).map((category) => category.id);
    this.current = this.probeCard();
  }

  /** Svaret på ordkortet som ligger framme. */
  answer(response: Response): void {
    if (this.current?.kind !== 'probe') {
      return;
    }
    this.placement.answer(response);
    this.current = this.probeCard();
  }

  /** Vad rundan kom fram till. Går att läsa när som helst; det osvarade är tomt. */
  profile(): Profile {
    const interests = CATEGORIES.filter((category) => this.chosen?.includes(category.id)).map(
      (category) => category.interest,
    );
    const result: PlacementResult | null = this.placement.result();
    const profile: Profile = { interests, age: null, voluntary: null, level: result?.level ?? null };
    if (result !== null) {
      profile.range = result.range;
      profile.probed = result.asked;
    }
    return profile;
  }

  private probeCard(): IntroCard | null {
    const card = this.placement.next();
    return card === null ? null : { kind: 'probe', phase: 'words', level: card.step, statement: card.statement };
  }
}

/** Kategorierna som valts, ur en profil. För vyn som visar dem. */
export function labelsOf(interests: readonly string[]): string[] {
  return interests.map((interest) => CATEGORIES.find((category) => category.interest === interest)?.label ?? interest);
}
