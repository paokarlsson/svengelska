/**
 * Alla listor appen har: de som kom med bygget och de som kommit till här.
 *
 * `word-catalog.ts` vet vad en glosa är och läser listorna ur bygget. Det här
 * är lagret ovanpå, och det finns för att katalogen inte längre är en konstant:
 * en lista som appen skrivit själv ska gå att öva på i samma stund den finns,
 * utan en terminal och utan en driftsättning.
 *
 * Vyerna frågar biblioteket och aldrig `WORD_BLOCKS` direkt. Den som gör det
 * ser bara bygget, och då är en egen lista osynlig på just det stället.
 */
import { Injectable } from '@angular/core';
import { loadLists, saveLists } from '../services/list-store';
import { WORD_BLOCKS, WordBlock, WordPair, pairKey, uniqueWords } from './word-catalog';

/**
 * Var de kastade korten ligger. En egen nyckel, som listorna: att ett kort
 * kastats är ett val om innehållet, inte en mätning av vad någon kan.
 */
export const DISCARDED_KEY = 'svengelska-discarded';

/** Trappsteget byggets listor räknas som. Se `aimOf()`. */
export const BUILT_IN_AIM = 1;

@Injectable({ providedIn: 'root' })
export class WordLibrary {
  private own: WordBlock[] = loadLists().filter((block) => !isBuiltIn(block.id));
  /**
   * Glosor som kastats som omöjliga, med det de hette när de kastades.
   *
   * Ett kort kan vara omöjligt av skäl som inte är elevens: en översättning
   * som är fel, ett felsvar som också är rätt, ett ord som inte går att veta
   * utan sammanhang. Den som övar får då kasta det, och det kommer inte
   * tillbaka — varken som nytt ord eller i repetitionen.
   */
  private discardedPairs: WordPair[] = readDiscarded();

  /**
   * Räknade en gång per ändring och inte per fråga: mallarna läser dem vid
   * varje ändringsdetektering, och en ny array varje gång vore en ny lista
   * varje gång för allt som jämför på identitet.
   */
  private allBlocks: readonly WordBlock[] = [];
  private allWords: readonly WordPair[] = [];

  constructor() {
    this.rebuild();
  }

  /** Byggets listor först, egna sist — den nyaste listan är den sista. */
  get blocks(): readonly WordBlock[] {
    return this.allBlocks;
  }

  /**
   * Alla glosor, en gång var, utom de kastade.
   *
   * Det repetitionsplanen behöver: ett ord som fastnat i en lista ska kunna
   * komma tillbaka samma dag som en annan är ny.
   */
  get words(): readonly WordPair[] {
    return this.allWords;
  }

  /** En listas glosor utom de kastade. Det ett varv hämtar nya ord ur. */
  playable(block: WordBlock): WordPair[] {
    const gone = new Set(this.discardedPairs.map(pairKey));
    return block.words.filter((pair) => !gone.has(pairKey(pair)));
  }

  /** De kastade glosorna, så att den som skriver en ny lista kan undvika dem. */
  get discarded(): readonly WordPair[] {
    return this.discardedPairs;
  }

  /** Kastar en glosa åt båda hållen. Framstegen ligger kvar, men ordet kommer inte tillbaka. */
  discard(pair: WordPair): void {
    if (this.discardedPairs.some((other) => pairKey(other) === pairKey(pair))) {
      return;
    }
    this.discardedPairs = [...this.discardedPairs, { en: pair.en, sv: pair.sv }];
    try {
      localStorage.setItem(DISCARDED_KEY, JSON.stringify(this.discardedPairs));
    } catch {
      // Går det inte att spara är kortet kastat tills sidan laddas om.
    }
    this.rebuild();
  }

  /** Glömmer de kastade korten. För den som börjar om. */
  clearDiscarded(): void {
    this.discardedPairs = [];
    try {
      localStorage.removeItem(DISCARDED_KEY);
    } catch {
      // Inget att ta bort där inget gick att spara.
    }
    this.rebuild();
  }

  byId(id: string | null): WordBlock | null {
    return this.allBlocks.find((block) => block.id === id) ?? null;
  }

  /** Om listan kommit till här. Bara sådana går att ta bort. */
  isOwn(id: string): boolean {
    return this.own.some((block) => block.id === id);
  }

  /** Namnen på de egna listorna, så att ett tema inte skrivs en gång till. */
  get ownNames(): string[] {
    return this.own.map((block) => block.name);
  }

  /**
   * Nivån en lista är skriven för, eller `null` om den är okänd.
   *
   * Listorna som följer med bygget är breda vardagsord för nybörjare i alla åldrar — `key`,
   * `ticket`, `rain` — och räknas som trappans steg 1. En egen lista skriven
   * innan appen började anteckna nivån har ingen.
   */
  aimOf(block: WordBlock): number | null {
    return block.level ?? (isBuiltIn(block.id) ? BUILT_IN_AIM : null);
  }

  /** Id:n som redan är tagna, för den som ska namnge en ny lista. */
  get takenIds(): ReadonlySet<string> {
    return new Set(this.allBlocks.map((block) => block.id));
  }

  /** Lägger till en lista. En lista med samma id ersätts. */
  add(block: WordBlock): void {
    if (isBuiltIn(block.id)) {
      return;
    }
    this.own = [...this.own.filter((other) => other.id !== block.id), block];
    this.commit();
  }

  /**
   * Tar bort en egen lista.
   *
   * Framstegen rörs inte. De följer ordet och inte listan det stod i, så den
   * som lägger tillbaka samma glosor fortsätter där hen var.
   */
  remove(id: string): void {
    this.own = this.own.filter((block) => block.id !== id);
    this.commit();
  }

  /** Tar bort alla egna listor. Byggets listor finns kvar; de går inte att ta bort. */
  clearOwn(): void {
    this.own = [];
    this.commit();
  }

  private commit(): void {
    saveLists(this.own);
    this.rebuild();
  }

  private rebuild(): void {
    this.allBlocks = [...WORD_BLOCKS, ...this.own];
    const gone = new Set((this.discardedPairs ?? []).map(pairKey));
    this.allWords = uniqueWords(this.allBlocks.flatMap((block) => block.words)).filter(
      (pair) => !gone.has(pairKey(pair)),
    );
  }
}

/** De kastade glosorna ur lagringen. Det som inte är en glosa faller bort. */
function readDiscarded(): WordPair[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(DISCARDED_KEY) ?? '[]');
    return Array.isArray(raw)
      ? raw
          .filter(
            (item): item is WordPair =>
              typeof item === 'object' && item !== null && typeof item.en === 'string' && typeof item.sv === 'string',
          )
          .map((pair) => ({ en: pair.en, sv: pair.sv }))
      : [];
  } catch {
    return [];
  }
}

function isBuiltIn(id: string): boolean {
  return WORD_BLOCKS.some((block) => block.id === id);
}
