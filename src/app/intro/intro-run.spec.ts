import { describe, expect, it } from 'vitest';
import { CATEGORIES, IntroCard, IntroRun, labelsOf } from './intro-run';
import { Response } from '../training/word-state';

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

/** Spelar ordkorten till slut. */
function play(run: IntroRun, respond: (card: IntroCard) => Response): IntroCard[] {
  const seen: IntroCard[] = [];
  for (let guard = 0; guard < 50; guard++) {
    const card = run.next();
    if (card === null) {
      return seen;
    }
    seen.push(card);
    run.answer(respond(card));
  }
  throw new Error('rundan tog aldrig slut');
}

const honest = (upTo: number) => (card: IntroCard): Response => {
  if (card.kind !== 'probe' || card.level === null) {
    return 'deny';
  }
  if (card.level >= upTo) {
    return 'unsure';
  }
  return card.statement.truthy ? 'affirm' : 'deny';
};

describe('IntroRun', () => {
  it('börjar med temana, och bara dem', () => {
    const card = new IntroRun(seeded(1)).next()!;
    expect(card.kind).toBe('pick');
    expect(card.kind === 'pick' && card.options).toHaveLength(12);
  });

  it('frågar inget om vem man är', () => {
    const run = new IntroRun(seeded(1));
    run.choose(['music']);
    const seen = play(run, honest(4));
    expect(seen.every((card) => card.kind === 'probe')).toBe(true);
    expect(seen).toHaveLength(8);
  });

  it('svarar inte på ett ordsvep innan temana valts', () => {
    const run = new IntroRun(seeded(1));
    run.answer('affirm');
    expect(run.next()!.kind).toBe('pick');
    expect(run.answered).toBe(0);
  });

  it('sparar temana som intressen, i listans ordning, och släpper okända', () => {
    const run = new IntroRun(seeded(1));
    run.choose(['travel', 'nonsense', 'animals']);
    play(run, honest(3));
    expect(run.profile().interests).toEqual(['djur, natur och friluftsliv', 'resor och semester']);
  });

  it('godtar att inget tema väljs', () => {
    const run = new IntroRun(seeded(1));
    run.choose([]);
    play(run, honest(3));
    expect(run.profile().interests).toEqual([]);
    expect(run.profile().level).not.toBeNull();
  });

  it('lämnar nivå, spann och frågade ord', () => {
    const run = new IntroRun(seeded(1));
    run.choose([]);
    play(run, honest(5));
    const profile = run.profile();
    expect(Math.abs(profile.level! - 5)).toBeLessThanOrEqual(1);
    expect(profile.range![0]).toBeLessThanOrEqual(profile.level!);
    expect(profile.range![1]).toBeGreaterThanOrEqual(profile.level!);
    expect(profile.probed).toHaveLength(8);
    expect(profile.age).toBeNull();
  });

  it('säger nivån är okänd innan testet är klart', () => {
    const run = new IntroRun(seeded(1));
    expect(run.profile().level).toBeNull();
    run.choose([]);
    run.answer('affirm');
    expect(run.profile().level).toBeNull();
  });

  it('har en mätare som går framåt och slutar på ett', () => {
    const run = new IntroRun(seeded(1));
    let last = run.progress;
    run.choose([]);
    for (let card = run.next(); card !== null; card = run.next()) {
      run.answer('unsure');
      expect(run.progress).toBeGreaterThan(last);
      last = run.progress;
    }
    expect(run.progress).toBe(1);
    expect(run.done).toBe(true);
  });

  it('visar temanas namn ur intressena', () => {
    expect(labelsOf([CATEGORIES[0].interest, 'något annat'])).toEqual([CATEGORIES[0].label, 'något annat']);
  });
});
