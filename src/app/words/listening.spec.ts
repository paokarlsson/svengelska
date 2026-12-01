import { describe, expect, it } from 'vitest';
import {
  LISTEN_WORDS,
  Seen,
  listenOrder,
  settlingScore,
  settlingWords,
  withListening,
} from './listening';
import { DirectedWord, WordBlock, WordPair, pairKey, wordKey } from './word-catalog';

function words(prefix: string, count: number): WordPair[] {
  return Array.from({ length: count }, (_, i) => ({ en: `${prefix}${i}`, sv: `${prefix}-sv${i}` }));
}

function block(id: string, pairs: WordPair[]): WordBlock {
  return { id, name: id, words: pairs };
}

const UNSEEN: Seen = { attempts: 0, mastery: 'weak', lastSeen: null };

function seenOf(table: Record<string, Seen>) {
  return (word: DirectedWord): Seen => table[wordKey(word.pair, word.direction)] ?? UNSEEN;
}

/** Samma läge åt båda hållen. */
function both(pair: WordPair, seen: Seen): Record<string, Seen> {
  return { [wordKey(pair, 'en')]: seen, [wordKey(pair, 'sv')]: seen };
}

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

describe('settlingScore', () => {
  const [pair] = words('a', 1);

  it('tar inte med ett ord som aldrig setts', () => {
    expect(settlingScore(pair, seenOf({}))).toBeNull();
  });

  it('tar inte med ett ord som sitter åt båda hållen', () => {
    const table = both(pair, { attempts: 6, mastery: 'mastered', lastSeen: 5 });
    expect(settlingScore(pair, seenOf(table))).toBeNull();
  });

  it('tar med ett ord som sitter åt ett håll men inte åt det andra', () => {
    const table = {
      [wordKey(pair, 'en')]: { attempts: 6, mastery: 'mastered', lastSeen: 5 } as Seen,
      [wordKey(pair, 'sv')]: { attempts: 3, mastery: 'weak', lastSeen: 4 } as Seen,
    };
    expect(settlingScore(pair, seenOf(table))).not.toBeNull();
  });
});

describe('settlingWords', () => {
  it('lägger ord på väg före svaga, och det senast sedda först inom varje sort', () => {
    const [weakNew, learningOld, learningNew] = words('w', 3);
    const table = {
      ...both(weakNew, { attempts: 2, mastery: 'weak', lastSeen: 300 }),
      ...both(learningOld, { attempts: 3, mastery: 'learning', lastSeen: 100 }),
      ...both(learningNew, { attempts: 3, mastery: 'learning', lastSeen: 200 }),
    };
    expect(settlingWords([weakNew, learningOld, learningNew], seenOf(table))).toEqual([
      learningNew,
      learningOld,
      weakNew,
    ]);
  });

  it('tar varje ord en gång', () => {
    const [pair] = words('d', 1);
    const table = both(pair, { attempts: 2, mastery: 'learning', lastSeen: 1 });
    expect(settlingWords([pair, { ...pair }], seenOf(table))).toHaveLength(1);
  });
});

describe('withListening', () => {
  const lists = Array.from({ length: 9 }, (_, i) => block(`b${i}`, words(`b${i}-`, 5)));
  const all = lists.flatMap((b) => b.words);
  const everySeen = Object.assign(
    {},
    ...all.map((pair, i) => both(pair, { attempts: 3, mastery: 'learning', lastSeen: i })),
  );

  it('lägger en ljudlista efter var fjärde lista, och en sist för resten', () => {
    const deck = withListening(lists, (b) => b.words, all, seenOf(everySeen));
    expect(deck.map((entry) => entry.kind)).toEqual([
      'list', 'list', 'list', 'list', 'listen',
      'list', 'list', 'list', 'list', 'listen',
      'list', 'listen',
    ]);
  });

  it('hämtar först ur listorna ljudlistan står efter', () => {
    const deck = withListening(lists, (b) => b.words, all, seenOf(everySeen));
    const first = deck.find((entry) => entry.kind === 'listen');
    const near = new Set(lists.slice(0, 4).flatMap((b) => b.words.map(pairKey)));
    expect(first?.kind === 'listen' && first.words.every((pair) => near.has(pairKey(pair)))).toBe(true);
    expect(first?.kind === 'listen' && first.words.length).toBe(LISTEN_WORDS);
  });

  it('låter inte två ljudlistor dela ord när det finns nog', () => {
    const deck = withListening(lists, (b) => b.words, all, seenOf(everySeen));
    const keys = deck.flatMap((entry) => (entry.kind === 'listen' ? entry.words.map(pairKey) : []));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gör ingen ljudlista för den som inte övat', () => {
    const deck = withListening(lists, (b) => b.words, all, seenOf({}));
    expect(deck.every((entry) => entry.kind === 'list')).toBe(true);
  });

  it('hoppar över de kastade orden', () => {
    const [gone] = lists[0].words;
    const deck = withListening(
      lists.slice(0, 4),
      (b) => b.words.filter((pair) => pair !== gone),
      all.filter((pair) => pair !== gone),
      seenOf(everySeen),
    );
    const listen = deck.find((entry) => entry.kind === 'listen');
    expect(listen?.kind === 'listen' && listen.words.includes(gone)).toBe(false);
  });
});

describe('listenOrder', () => {
  const pairs = words('o', 6);

  it('spelar varje ord två gånger', () => {
    const order = listenOrder(pairs, seeded(3));
    expect(order).toHaveLength(12);
    for (const pair of pairs) {
      expect(order.filter((other) => other === pair)).toHaveLength(2);
    }
  });

  it('spelar alla en gång innan något kommer igen', () => {
    const order = listenOrder(pairs, seeded(7));
    expect(new Set(order.slice(0, 6))).toEqual(new Set(pairs));
  });

  it('spelar aldrig samma ord två gånger i rad vid skarven', () => {
    for (let seed = 1; seed < 60; seed++) {
      const order = listenOrder(pairs, seeded(seed));
      expect(order[6]).not.toBe(order[5]);
    }
  });
});
