import { describe, expect, it } from 'vitest';
import {
  AREAS,
  Break,
  SEEDS,
  areaWeights,
  breakNote,
  breakPlan,
  breaksFromReply,
  describePlan,
  followUpOf,
  nextBreak,
  pick,
} from './breaks';
import { Note } from './profile';

const yes = (text: string): Note => ({ text, answer: 'yes' });
const no = (text: string): Note => ({ text, answer: 'no' });
const withThen = SEEDS.find((seed) => seed.then !== undefined)!;
/** Fröet som avbrott, som `nextBreak` ger det. */
const asItem = (seed: (typeof SEEDS)[number]): Break => ({ text: seed.text, opens: seed.opens, area: seed.area });

describe('fröna', () => {
  // Knasigt får det vara, men ett ja ska öppna något.
  it('öppnar alla ett ordområde', () => {
    for (const seed of SEEDS) {
      expect(seed.opens.trim().length, seed.text).toBeGreaterThan(3);
    }
  });

  // Följdfrågan visas ett avbrott senare. «Jag skulle vilja träffa det» gick
  // inte att förstå när det kom.
  it('har följdfrågor som går att förstå utan fröet', () => {
    for (const seed of SEEDS.filter((item) => item.then !== undefined)) {
      expect(seed.then).toMatch(/^Jag /);
      expect(seed.then).not.toMatch(/\b(det|dem|den|dit|där)\b/i);
    }
  });

  it('hör alla till ett område', () => {
    const ids: string[] = AREAS.map((area) => area.id);
    for (const seed of SEEDS) {
      expect(ids, seed.text).toContain(seed.area);
    }
  });

  // Personkorten är borttagna. Inget frö ska säga vem någon är.
  it('har inga personkort kvar', () => {
    for (const seed of SEEDS) {
      expect(seed.opens, seed.text).not.toMatch(/exempel kan/);
      expect('kind' in seed, seed.text).toBe(false);
    }
  });

  it('har inga frön med samma text, och inga följdfrågor som också är frön', () => {
    const texts = SEEDS.map((seed) => seed.text);
    expect(new Set(texts).size).toBe(texts.length);
    for (const seed of SEEDS) {
      expect(texts).not.toContain(seed.then);
    }
  });
});

describe('nextBreak', () => {
  it('tar ett frö som inte frågats, med sitt område', () => {
    const asked = SEEDS.slice(1).map((seed) => no(seed.text));
    expect(nextBreak(asked, null)).toEqual(asItem(SEEDS[0]));
  });

  // Så byggs ett avbrott vidare på utan en modell.
  it('ger följdfrågan efter ett ja, i samma område', () => {
    const expected = { text: withThen.then, opens: withThen.opens, area: withThen.area };
    expect(nextBreak([yes(withThen.text)], null)).toEqual(expected);
    expect(followUpOf([yes(withThen.text)])).toEqual(expected);
  });

  it('ger ingen följdfråga efter ett nej eller vet ej', () => {
    expect(followUpOf([no(withThen.text)])).toBeNull();
    expect(followUpOf([{ text: withThen.text, answer: 'unsure' }])).toBeNull();
  });

  it('frågar inte följdfrågan två gånger', () => {
    expect(followUpOf([yes(withThen.text), yes(withThen.then!), yes(withThen.text)])).toBeNull();
  });

  it('frågar bara det som passar åldern', () => {
    const adultOnly = SEEDS.find((seed) => seed.ages?.length === 1 && seed.ages[0] === 'adult')!;
    const asked = SEEDS.filter((seed) => seed !== adultOnly).map((seed) => no(seed.text));
    expect(nextBreak(asked, 'child')).toBeNull();
    expect(nextBreak(asked, 'adult')?.text).toBe(adultOnly.text);
    expect(nextBreak(asked, null)?.text).toBe(adultOnly.text);
  });
});


describe('pick', () => {
  const lived = (area: Break['area'], text = `upplevt ${area}`): Break => ({ text, opens: 'x', area });
  const note = (item: Break, answer: Note['answer']): Note => breakNote(item, answer === 'yes' ? 'affirm' : answer === 'no' ? 'deny' : 'unsure');

  it('tar området som frågats minst', () => {
    const asked = [note(lived('sport'), 'no'), note(lived('music'), 'no')];
    const open = [lived('sport', 'a'), lived('music', 'b'), lived('food', 'c')];
    expect(pick(open, asked, () => 0)?.area).toBe('food');
  });

  it('väljer också avbrott utan område', () => {
    expect(pick([{ text: 'ur banken', opens: 'x' }], [], () => 0)?.text).toBe('ur banken');
  });

  it('ger null när inget finns', () => {
    expect(pick([], [])).toBeNull();
  });

  // Hela livet: lika många avbrott som det finns områden med frön täcker dem alla.
  it('sprider fröna över alla områden innan något område får ett andra', () => {
    const seeded = new Set(SEEDS.map((seed) => seed.area));
    const asked: Note[] = [];
    for (let i = 0; i < seeded.size; i++) {
      const item = nextBreak(asked, null, () => 0.5)!;
      asked.push(breakNote(item, 'deny'));
    }
    expect(new Set(asked.map((item) => item.area)).size).toBe(seeded.size);
  });
});

describe('breakPlan', () => {
  it('ber om avbrott i tre olika områden som inte frågats', () => {
    const plan = breakPlan([], () => 0.5);
    expect(plan).toHaveLength(3);
    expect(new Set(plan.map((slot) => slot.area)).size).toBe(3);
  });

  it('gräver först i ett färskt ja, och tar resten ur de minst frågade', () => {
    const asked: Note[] = AREAS.filter((area) => area.id !== 'food').map((area) => ({
      text: `p ${area.id}`,
      answer: 'no',
      area: area.id,
    }));
    asked.push({ text: 'Jag har klappat en ko', answer: 'yes', area: 'animals' });
    const plan = breakPlan(asked, () => 0.5);
    expect(plan[0]).toEqual({ area: 'animals' });
    expect(plan[1]).toEqual({ area: 'food' });
    expect(describePlan(plan, asked)).toContain('grävs i: eleven sa sant på «Jag har klappat en ko»');
  });
});

describe('breakNote', () => {
  it('sparar svepet och området', () => {
    const item = { text: 'x', opens: 'y' };
    expect(breakNote(item, 'affirm')).toEqual({ text: 'x', answer: 'yes', opens: 'y' });
    expect(breakNote(item, 'deny').answer).toBe('no');
    expect(breakNote(item, 'unsure').answer).toBe('unsure');
  });

  it('sparar området', () => {
    const item: Break = { text: 'x', opens: 'y', area: 'music' };
    expect(breakNote(item, 'affirm')).toEqual({ text: 'x', answer: 'yes', opens: 'y', area: 'music' });
  });
});

describe('breaksFromReply', () => {
  it('släpper frågor: ett kort ska vara sant eller falskt', () => {
    expect(breaksFromReply({ breaks: [{ text: 'Har du sett en val?', opens: 'havet' }] }, [])).toEqual([]);
  });

  it('behåller avbrotten, utan skiljetecken på slutet', () => {
    const reply = {
      breaks: [
        { text: 'Jag har sett en val!', opens: 'havet' },
        { text: ' Jag kan jonglera. ', opens: 'cirkus' },
      ],
    };
    expect(breaksFromReply(reply, [])).toEqual([
      { text: 'Jag har sett en val', opens: 'havet' },
      { text: 'Jag kan jonglera', opens: 'cirkus' },
    ]);
  });

  // Ett avbrott som inte öppnar något är just det som inte ska visas.
  it('släpper avbrott utan område, det som redan frågats, dubbletter och skräp', () => {
    const reply = {
      breaks: [
        { text: 'Jag kan jonglera', opens: 'cirkus' },
        { text: 'jag kan jonglera', opens: 'cirkus' },
        { text: 'Jag kan vissla', opens: '  ' },
        { text: 'Jag har sett en val', opens: 'havet' },
        'Jag är en sträng',
        7,
      ],
    };
    expect(breaksFromReply(reply, [no('Jag har sett en val')])).toEqual([
      { text: 'Jag kan jonglera', opens: 'cirkus' },
    ]);
  });

  it('behåller området, släpper ett område appen inte känner och bryr sig inte om en sort', () => {
    const reply = {
      breaks: [
        { text: 'Jag spelar schack', opens: 'spel', area: 'games', kind: 'experience' },
        { text: 'Jag sjunger i duschen', opens: 'gillar musik', area: 'music', kind: 'person' },
        { text: 'Jag har åkt raket', opens: 'rymden', area: 'space', kind: 'experience' },
      ],
    };
    expect(breaksFromReply(reply, [])).toEqual([
      { text: 'Jag spelar schack', opens: 'spel', area: 'games' },
      { text: 'Jag sjunger i duschen', opens: 'gillar musik', area: 'music' },
      { text: 'Jag har åkt raket', opens: 'rymden' },
    ]);
  });

  it('ger inget för ett svar som inte är en lista', () => {
    for (const junk of [null, 'text', [], { breaks: 'Jag' }, { statements: ['Jag'] }]) {
      expect(breaksFromReply(junk, [])).toEqual([]);
    }
  });
});
