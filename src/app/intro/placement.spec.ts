import { describe, expect, it } from 'vitest';
import {
  BANK,
  MOVES,
  PSEUDO,
  Placement,
  PlacementCard,
  START,
  latticeNodes,
  moveFrom,
  probeWords,
  resultAt,
  warmupWords,
  wordsOnStep,
} from './placement';
import { TOP_LEVEL } from './profile';
import { Response } from '../training/word-state';

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

/** Spelar testet till slut. Returnerar korten som visades. */
function play(placement: Placement, respond: (card: PlacementCard) => Response): PlacementCard[] {
  const seen: PlacementCard[] = [];
  for (let guard = 0; guard < 50; guard++) {
    const card = placement.next();
    if (card === null) {
      return seen;
    }
    seen.push(card);
    placement.answer(respond(card));
  }
  throw new Error('testet tog aldrig slut');
}

/** Kan allt under steg `upTo` och säger ärligt vet ej om resten. Nej på påhittade ord. */
function knowing(upTo: number) {
  return (card: PlacementCard): Response => {
    if (card.step === null) {
      return 'deny';
    }
    if (card.step >= upTo) {
      return 'unsure';
    }
    return card.statement.truthy ? 'affirm' : 'deny';
  };
}

describe('Placement', () => {
  it('är alltid tio kort: åtta riktiga och två påhittade', () => {
    for (let upTo = 0; upTo <= TOP_LEVEL; upTo++) {
      const seen = play(new Placement(seeded(upTo + 1)), knowing(upTo));
      expect(seen).toHaveLength(10);
      expect(seen.filter((card) => card.step === null)).toHaveLength(2);
    }
  });

  it('lägger de påhittade orden som tredje och sjunde kort', () => {
    const seen = play(new Placement(seeded(3)), knowing(4));
    expect(seen.map((card) => card.step === null)).toEqual([
      false, false, true, false, false, false, true, false, false, false,
    ]);
  });

  it('hamnar högst ett steg från den som kan allt under ett visst steg', () => {
    for (let upTo = 0; upTo <= TOP_LEVEL; upTo++) {
      for (const seed of [1, 2, 3]) {
        const placement = new Placement(seeded(seed));
        play(placement, knowing(upTo));
        const result = placement.result()!;
        expect(Math.abs(result.level - upTo)).toBeLessThanOrEqual(1);
        expect(result.range[0]).toBeLessThanOrEqual(upTo);
        expect(result.range[1]).toBeGreaterThanOrEqual(upTo);
      }
    }
  });

  it('ger nivå noll åt den som säger vet ej på allt', () => {
    const placement = new Placement(seeded(1));
    play(placement, () => 'unsure');
    expect(placement.result()!.level).toBe(0);
  });

  // Den som säger sant om ord som inte finns chansar, och då säger hens rätta
  // svar mindre: golvet går ner ett steg per påhittat ord.
  it('sänker golvet för den som säger sant om påhittade ord', () => {
    const honest = new Placement(seeded(5));
    play(honest, knowing(6));
    const guessing = new Placement(seeded(5));
    play(guessing, (card) => (card.step === null ? 'affirm' : knowing(6)(card)));
    expect(guessing.result()!.guesses).toBe(2);
    expect(guessing.result()!.level).toBe(honest.result()!.level);
    expect(guessing.result()!.range[0]).toBe(Math.max(0, honest.result()!.range[0] - 2));
  });

  it('börjar med ett sant påstående', () => {
    for (let seed = 1; seed < 20; seed++) {
      expect(new Placement(seeded(seed)).next()!.statement.truthy).toBe(true);
    }
  });

  it('frågar aldrig samma ord två gånger', () => {
    for (let seed = 1; seed < 10; seed++) {
      const seen = play(new Placement(seeded(seed)), knowing(9));
      const words = seen.map((card) => card.statement.asked);
      expect(new Set(words).size).toBe(words.length);
    }
  });

  it('börjar mitt på skalan', () => {
    expect(new Placement(seeded(1)).next()!.step).toBe(Math.floor(START));
  });

  it('har inget resultat innan testet är klart', () => {
    const placement = new Placement(seeded(1));
    placement.answer('affirm');
    expect(placement.result()).toBeNull();
  });

  describe('rutnätet', () => {
    // Rätt sedan fel hamnar där fel sedan rätt gör, när hoppen är lika stora.
    it('låter grenarna mötas', () => {
      const equal = MOVES.findIndex((size, index) => size === MOVES[index + 1]);
      const p = 4.5;
      const a = moveFrom(moveFrom(p, equal, true), equal + 1, false);
      const b = moveFrom(moveFrom(p, equal, false), equal + 1, true);
      expect(a).toBe(b);
    });

    it('är litet: 75 noder och inte 511 som ett träd', () => {
      expect(latticeNodes()).toBe(75);
    });

    it('har stora hopp först och små sist', () => {
      for (let index = 1; index < MOVES.length; index++) {
        expect(MOVES[index]).toBeLessThanOrEqual(MOVES[index - 1]);
      }
    });

    it('ger ett spann runt nivån, inom skalan', () => {
      expect(resultAt(0, 0)).toEqual({ level: 0, range: [0, 1] });
      expect(resultAt(4.5, 0)).toEqual({ level: 4, range: [3, 5] });
      expect(resultAt(TOP_LEVEL, 0)).toEqual({ level: TOP_LEVEL, range: [TOP_LEVEL - 1, TOP_LEVEL] });
    });
  });

  describe('banken', () => {
    it('har tio ord per steg, fem sanna och fem falska', () => {
      expect(BANK).toHaveLength(TOP_LEVEL);
      for (const step of BANK) {
        expect(step).toHaveLength(10);
        expect(step.filter((probe) => probe.shown === probe.truth)).toHaveLength(5);
      }
    });

    it('har varje ord en gång', () => {
      const words = BANK.flat().map((probe) => probe.en);
      expect(new Set(words).size).toBe(words.length);
    });

    it('har fällan bland felsvaren, och aldrig det rätta', () => {
      for (const probe of BANK.flat()) {
        expect(probe.others.sv).not.toContain(probe.truth);
        expect(probe.others.en).not.toContain(probe.en);
        if (probe.shown !== probe.truth) {
          expect(probe.others.sv).toContain(probe.shown);
        }
      }
    });

    it('har inga påhittade ord som finns i banken', () => {
      const words = new Set(BANK.flat().map((probe) => probe.en));
      for (const item of PSEUDO) {
        expect(words.has(item.en)).toBe(false);
      }
    });
  });

  describe('probeWords', () => {
    it('ger ett ord under spannet och två över', () => {
      const picked = probeWords([3, 5], () => false, seeded(1));
      expect(picked.map((probe) => probe.step)).toEqual([2, 5, 6]);
    });

    it('håller sig inom banken', () => {
      expect(probeWords([0, 1], () => false, seeded(1)).map((probe) => probe.step)).toEqual([1, 2]);
      expect(probeWords([7, TOP_LEVEL], () => false, seeded(1)).map((probe) => probe.step)).toEqual([6]);
    });

    it('frågar inte ett ord som redan frågats', () => {
      const asked = new Set(BANK[5].slice(0, 9).map((probe) => probe.en));
      const picked = probeWords([5, 5], (en) => asked.has(en), seeded(1));
      expect(picked.find((probe) => probe.step === 5)!.pair.en).toBe(BANK[5][9].en);
    });

    it('ger felsvar åt båda hållen', () => {
      for (const probe of probeWords([3, 5], () => false, seeded(2))) {
        expect(probe.pair.distractorsEn!.length).toBeGreaterThan(0);
        expect(probe.pair.distractorsSv!.length).toBeGreaterThan(0);
      }
    });
  });

  describe('warmupWords', () => {
    it('ger ingen uppvärmning under steg 2', () => {
      expect(warmupWords(null)).toBeNull();
      expect(warmupWords(1)).toBeNull();
    });

    // Loggen: `red = röd` inledde varv för en vuxen som klarade `although`.
    it('ger exempelorden på de två stegen under nivån', () => {
      const words = warmupWords(4)!.map((pair) => pair.en);
      expect(words).toEqual([...wordsOnStep(2), ...wordsOnStep(3)]);
    });
  });

  it('har två exempelord för varje steg, och inga för ett som inte finns', () => {
    expect(wordsOnStep(0)).toEqual(['cat', 'house']);
    expect(wordsOnStep(BANK.length)).toEqual([]);
  });
});
