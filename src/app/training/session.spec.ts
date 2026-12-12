import { beforeEach, describe, expect, it } from 'vitest';
import { Task, TrainingSession } from './session';
import { CALIBRATION_CARDS } from './calibration';
import { ROUND_WORDS } from './round';
import { TrainingEngine } from './training-engine';
import { Response } from './word-state';
import { ProgressDocument, ProgressRepository, emptyDocument } from '../services/progress-store';
import { WordPair, pairKey } from '../words/word-catalog';

class MemoryRepository implements ProgressRepository {
  private document = emptyDocument();
  async load(): Promise<ProgressDocument> {
    return this.document;
  }
  async save(document: ProgressDocument): Promise<void> {
    this.document = document;
  }
  async clear(): Promise<void> {
    this.document = emptyDocument();
  }
}

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function words(count: number): WordPair[] {
  return Array.from({ length: count }, (_, i) => ({
    en: `w${i}`,
    sv: `o${i}`,
    distractorsEn: [`w${(i + 1) % count}`],
    distractorsSv: [`o${(i + 1) % count}`],
  }));
}

const CATALOG = words(30);

/** Spelar ett helt varv med samma svar på varje kort. Returnerar uppgifterna. */
function play(session: TrainingSession, response: Response | ((task: Task) => Response)): Task[] {
  const seen: Task[] = [];
  for (let guard = 0; guard < 200; guard++) {
    const task = session.nextTask();
    if (task === null) {
      return seen;
    }
    seen.push(task);
    session.record(task, typeof response === 'function' ? response(task) : response, 1);
  }
  throw new Error('varvet tog aldrig slut');
}

describe('TrainingSession', () => {
  let engine: TrainingEngine;

  beforeEach(async () => {
    engine = new TrainingEngine();
    engine.useRepository(new MemoryRepository());
    await engine.hydrate();
    // Budgeten är avstängd i appen men ska fortfarande hålla när den slås på.
    engine.limitNewWords = true;
    engine.setNewWordsPerDay(ROUND_WORDS);
  });

  function round(seed = 1): TrainingSession {
    return new TrainingSession(engine, CATALOG, CATALOG, seeded(seed));
  }

  it('värmer upp med elevens egna nivå när inga ord sitter än', () => {
    const warmup = words(6).map((pair) => ({ ...pair, en: `warm-${pair.en}`, sv: `värm-${pair.sv}` }));
    const session = new TrainingSession(engine, CATALOG, CATALOG, seeded(1), Date.now(), warmup);
    const probes = play(session, 'affirm').filter((task) => task.calibration !== null);
    expect(probes.every((task) => task.statement.pair.en.startsWith('warm-'))).toBe(true);
  });

  it('visar bara varvets egna kort när uppvärmningen är avstängd', () => {
    const fresh = CATALOG.slice(0, ROUND_WORDS);
    const session = new TrainingSession(engine, CATALOG, fresh, seeded(1), Date.now(), null);
    const tasks = play(session, 'affirm');
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.every((task) => task.calibration === null)).toBe(true);
    const listed = new Set(fresh.map(pairKey));
    expect(tasks.every((task) => listed.has(pairKey(task.statement.pair)))).toBe(true);
  });

  describe('nya ord', () => {
    const right = (task: Task): Response => (task.statement.truthy ? 'affirm' : 'deny');

    it('räknar första försöket på varje håll som aldrig setts', () => {
      const session = round();
      play(session, right);
      // Kalibreringen räknas inte, och inte heller andra chanser.
      expect(session.summary().fresh).toEqual({ answered: ROUND_WORDS * 2, hits: ROUND_WORDS * 2 });
    });

    it('räknar inte ett ord som setts förut som nytt', async () => {
      play(round(1), right);
      const again = round(1);
      play(again, right);
      expect(again.summary().fresh.answered).toBeLessThan(ROUND_WORDS * 2);
    });

    it('räknar bara rätt i tempo som rätt', () => {
      const session = round();
      play(session, 'unsure');
      expect(session.summary().fresh.hits).toBe(0);
      expect(session.summary().fresh.answered).toBe(ROUND_WORDS * 2);
    });

    it('räknar provorden för sig, bara från engelska', () => {
      const probes = [
        { pair: { en: 'p-low', sv: 'q-low', distractorsEn: ['w0'], distractorsSv: ['o0'] }, step: 2 },
        { pair: { en: 'p-high', sv: 'q-high', distractorsEn: ['w1'], distractorsSv: ['o1'] }, step: 6 },
      ];
      const session = new TrainingSession(engine, CATALOG, CATALOG, seeded(1), Date.now(), undefined, probes);
      play(session, (task) => (task.statement.pair.en === 'p-high' ? 'unsure' : right(task)));
      const summary = session.summary();
      expect(summary.fresh).toEqual({ answered: (ROUND_WORDS - 2) * 2, hits: (ROUND_WORDS - 2) * 2 });
      expect(summary.probes).toEqual(expect.arrayContaining([{ step: 2, hit: true }, { step: 6, hit: false }]));
      expect(summary.probes).toHaveLength(2);
      expect(session.probesInRound.sort()).toEqual(['p-high', 'p-low']);
    });
  });

  it('inleder varvet med kalibreringen och sedan tjugo kort', () => {
    const session = round();
    expect(session.target).toBe(ROUND_WORDS * 2);

    const tasks = play(session, 'affirm');
    const probes = tasks.filter((task) => task.calibration !== null);
    expect(probes).toHaveLength(CALIBRATION_CARDS);
    // Kalibreringen ligger först, och inte utspridd i varvet.
    expect(tasks.slice(0, CALIBRATION_CARDS).every((task) => task.calibration !== null)).toBe(true);
  });

  it('visar varje ord åt båda hållen', () => {
    const tasks = play(round(), 'affirm').filter((task) => task.calibration === null);
    const byWord = new Map<string, Set<string>>();
    for (const task of tasks) {
      const key = pairKey(task.statement.pair);
      byWord.set(key, (byWord.get(key) ?? new Set()).add(task.statement.direction));
    }
    expect(byWord.size).toBe(ROUND_WORDS);
    for (const directions of byWord.values()) {
      expect([...directions].sort()).toEqual(['en', 'sv']);
    }
  });

  it('lägger aldrig samma ords två håll intill varandra', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const scored = play(round(seed), 'affirm').filter((task) => task.calibration === null);
      for (let i = 1; i < scored.length; i++) {
        expect(pairKey(scored[i].statement.pair)).not.toBe(pairKey(scored[i - 1].statement.pair));
      }
    }
  });

  /**
   * Kalibreringen är ett instrument och ingen övning. Räknades provet skulle
   * mätstickan ligga i samma hög som det den mäter.
   */
  it('låter kalibreringen inte bli en dom eller en låda', () => {
    const session = round();
    const probe = session.nextTask()!;
    expect(probe.calibration).not.toBeNull();

    session.record(probe, 'affirm', 1.2);
    const word = { pair: probe.statement.pair, direction: probe.statement.direction };
    expect(engine.statFor(word).attempts).toBe(0);
    expect(session.answered).toBe(0);
  });

  it('kastar ett kalibreringsprov som mötts med «vet ej»', () => {
    // Ett lätt ord som inte var lätt mäter fel sak med rätt precision.
    const session = round();
    const first = session.nextTask()!;
    session.record(first, 'unsure', 1.2);

    const replacement = session.nextTask()!;
    expect(replacement.calibration).toBe(first.calibration);
    expect(pairKey(replacement.statement.pair)).not.toBe(pairKey(first.statement.pair));
  });

  it('kommer förbi kalibreringen även för den som svepar «vet ej» på allt', () => {
    // Ett varv som aldrig börjar är sämre än ett varv med grundvärden som golv.
    const tasks = play(round(), 'unsure');
    expect(tasks.filter((task) => task.calibration === null).length).toBeGreaterThan(0);
  });

  /**
   * Varvet ska täcka varje ord åt båda hållen minst en gång. Ett varv som
   * kortas av sina egna misstag täcker minst där det behövs mest.
   */
  it('tar tillbaka ett missat kort efter de tjugo, inte i stället för ett', () => {
    const session = round();
    let firstScored: Task | null = null;
    const tasks = play(session, (task) => {
      if (task.calibration !== null) {
        return 'affirm';
      }
      if (firstScored === null) {
        firstScored = task;
        // Ett svar som garanterat är fel, oavsett vad kortet påstod.
        return task.statement.truthy ? 'deny' : 'affirm';
      }
      return task.statement.truthy ? 'affirm' : 'deny';
    });

    const scored = tasks.filter((task) => task.calibration === null);
    expect(scored).toHaveLength(ROUND_WORDS * 2 + 1);
    expect(pairKey(scored.at(-1)!.statement.pair)).toBe(pairKey(firstScored!.statement.pair));
  });

  it('tar tillbaka ett «vet ej» på samma sätt som ett fel', () => {
    const session = round();
    let once = false;
    const tasks = play(session, (task) => {
      if (task.calibration !== null) {
        return 'affirm';
      }
      if (!once) {
        once = true;
        return 'unsure';
      }
      return task.statement.truthy ? 'affirm' : 'deny';
    });
    expect(tasks.filter((task) => task.calibration === null)).toHaveLength(ROUND_WORDS * 2 + 1);
  });

  it('räknar de fyra utfallen var för sig', () => {
    const session = round();
    play(session, (task) =>
      task.calibration !== null ? 'affirm' : task.statement.truthy ? 'affirm' : 'unsure',
    );
    const summary = session.summary();
    expect(summary.answered).toBe(summary.hits + summary.slow + summary.misses + summary.unsure);
    expect(summary.unsure).toBeGreaterThan(0);
    expect(summary.words).toBe(ROUND_WORDS);
  });

  it('säger vilka håll som flyttade fram', () => {
    const session = round();
    play(session, (task) =>
      task.calibration !== null ? 'affirm' : task.statement.truthy ? 'affirm' : 'deny',
    );
    const summary = session.summary();
    expect(summary.advanced.length).toBeGreaterThan(0);
    expect(summary.misses).toBe(0);
  });

  describe('sviten', () => {
    /** Svarar på de räknade korten med `answer`, och rätt på kalibreringen. */
    function playWith(session: TrainingSession, answer: (task: Task, index: number) => Response) {
      let index = 0;
      return play(session, (task) => {
        if (task.calibration !== null) {
          return task.statement.truthy ? 'affirm' : 'deny';
        }
        return answer(task, index++);
      });
    }
    const right = (task: Task): Response => (task.statement.truthy ? 'affirm' : 'deny');
    const wrong = (task: Task): Response => (task.statement.truthy ? 'deny' : 'affirm');

    it('växer med varje rätt svar i tempo', () => {
      const session = round();
      playWith(session, right);

      expect(session.streak).toBe(ROUND_WORDS * 2);
      expect(session.summary().longest).toBe(ROUND_WORDS * 2);
    });

    it('räknar inte kalibreringen', () => {
      const session = round();
      for (let i = 0; i < CALIBRATION_CARDS; i++) {
        const probe = session.nextTask()!;
        session.record(probe, right(probe), 1);
      }
      expect(session.streak).toBe(0);
    });

    it('nollas av ett fel', () => {
      const session = round();
      playWith(session, (task, index) => (index === 5 ? wrong(task) : right(task)));

      // Fem före felet; efter det resten av varvet plus kortet som kom tillbaka.
      expect(session.summary().longest).toBe(ROUND_WORDS * 2 - 6 + 1);
    });

    // Hela poängen med regeln: den som inte vet behåller sin svit genom att
    // säga det, och riskerar den genom att chansa.
    it('nollas aldrig av ett «vet ej»', () => {
      const honest = round(3);
      playWith(honest, (task, index) => (index === 5 ? 'unsure' : right(task)));

      const guessing = round(3);
      playWith(guessing, (task, index) => (index === 5 ? wrong(task) : right(task)));

      expect(honest.summary().longest).toBeGreaterThan(guessing.summary().longest);
      expect(honest.summary().longest).toBe(ROUND_WORDS * 2);
    });

    it('växer inte av ett «vet ej»', () => {
      const session = round();
      playWith(session, () => 'unsure');
      expect(session.summary().longest).toBe(0);
    });

    it('växer inte av ett rätt som var segt, men nollas inte heller av det', () => {
      const session = round();
      let index = 0;
      for (let guard = 0; guard < 200; guard++) {
        const task = session.nextTask();
        if (task === null) {
          break;
        }
        // Tio sekunder är långt över varje golv: rätt, men segt.
        const slow = task.calibration === null && index++ === 5;
        session.record(task, right(task), slow ? 10 : 1);
      }

      expect(session.summary().slow).toBe(1);
      expect(session.summary().longest).toBe(ROUND_WORDS * 2 - 1);
    });
  });

  it('blir hellre kort än fyller ut: tom budget och inget moget ger inget varv', () => {
    engine.setNewWordsPerDay(0);
    const session = round();
    expect(session.target).toBe(0);
    expect(session.nextTask()).toBeNull();
    expect(session.done).toBe(true);
  });

  it('säger ifrån när varvet inte räckte till tio ord', () => {
    engine.setNewWordsPerDay(3);
    const session = round();
    expect(session.words).toBe(3);
    expect(session.short).toBe(true);
  });

  // Ett omöjligt kort kastas ur varvet åt båda hållen, och varvet lovar färre.
  it('kastar en glosa ur varvet, åt båda hållen', () => {
    const session = round();
    while (session.nextTask()?.calibration !== null) {
      session.record(session.nextTask()!, 'affirm', 1);
    }
    const first = session.nextTask()!;
    const target = session.target;
    session.discard(first.statement.pair);
    expect(session.target).toBe(target - 2);
    const rest = play(session, 'unsure');
    expect(rest.some((task) => pairKey(task.statement.pair) === pairKey(first.statement.pair))).toBe(false);
  });

  it('kastar också ett kort som väntar på sin andra chans', () => {
    const session = round();
    let missed: Task | null = null;
    for (let guard = 0; guard < 100 && missed === null; guard++) {
      const task = session.nextTask()!;
      session.record(task, task.calibration === null ? 'unsure' : 'affirm', 1);
      if (task.calibration === null) {
        missed = task;
      }
    }
    session.discard(missed!.statement.pair);
    const rest = play(session, 'affirm');
    expect(rest.some((task) => pairKey(task.statement.pair) === pairKey(missed!.statement.pair))).toBe(false);
  });
});
