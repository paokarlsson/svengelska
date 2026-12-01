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
import { TRAITS } from './personality';
import { Note } from './profile';

const yes = (text: string): Note => ({ text, answer: 'yes' });
const no = (text: string): Note => ({ text, answer: 'no' });
const withThen = SEEDS.find((seed) => seed.then !== undefined)!;
/** Fröet som avbrott, som `nextBreak` ger det. */
const asItem = (seed: (typeof SEEDS)[number]): Break => {
  const item: Break = { text: seed.text, opens: seed.opens, area: seed.area };
  if (seed.kind === 'person') {
    item.kind = 'person';
  }
  return item;
};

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

  // Brett först: varje område har ett kort om personen innan något grävs i.
  it('har ett personkort i varje område, och bara ett', () => {
    for (const area of AREAS) {
      const person = SEEDS.filter((seed) => seed.area === area.id && seed.kind === 'person');
      expect(person, area.id).toHaveLength(1);
    }
  });

  // Personkorten är inte personligheten. Dragen frågas redan i startrundan.
  it('frågar inte om det personligheten redan frågar om', () => {
    const traits = TRAITS.map((trait) => trait.text.toLowerCase());
    for (const seed of SEEDS.filter((item) => item.kind === 'person')) {
      expect(traits).not.toContain(seed.text.toLowerCase());
      expect(seed.text).not.toMatch(/humor|skratta|ordvits/i);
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
  const person = (area: Break['area'], text = `person ${area}`): Break => ({ text, opens: 'x', area, kind: 'person' });
  const lived = (area: Break['area'], text = `upplevt ${area}`): Break => ({ text, opens: 'x', area });
  const note = (item: Break, answer: Note['answer']): Note => breakNote(item, answer === 'yes' ? 'affirm' : answer === 'no' ? 'deny' : 'unsure');

  it('tar personkortet före upplevelsekorten i ett område', () => {
    expect(pick([lived('sport'), person('sport')], [], () => 0)).toEqual(person('sport'));
  });

  it('tar området som frågats minst', () => {
    const asked = [note(person('sport'), 'no'), note(lived('music'), 'no')];
    const open = [lived('sport', 'a'), lived('music', 'b'), lived('food', 'c')];
    expect(pick(open, asked, () => 0)?.area).toBe('food');
  });

  // Ett ja på ett personkort är ett intresse som syns. Det grävs i direkt.
  it('gräver i området direkt efter ett ja på personkortet', () => {
    const asked = [note(person('animals'), 'yes')];
    const open = [person('food'), lived('animals'), lived('music')];
    expect(pick(open, asked, () => 0)).toEqual(lived('animals'));
  });

  // Ett nej skjuter området bakåt, men stänger det inte.
  it('lägger ett område med nej på personkortet sist', () => {
    const asked = [note(person('sport'), 'no'), note(lived('food'), 'yes')];
    expect(areaWeights(asked).get('sport')).toBe(2);
    expect(pick([lived('sport'), lived('food', 'mer mat')], asked, () => 0)?.area).toBe('food');
    expect(pick([lived('sport')], asked, () => 0)?.area).toBe('sport');
  });

  it('väljer också avbrott utan område', () => {
    expect(pick([{ text: 'ur banken', opens: 'x' }], [], () => 0)?.text).toBe('ur banken');
  });

  it('ger null när inget finns', () => {
    expect(pick([], [])).toBeNull();
  });

  // Hela livet: tolv avbrott i rad utan svar täcker alla tolv områden.
  it('sprider fröna över alla områden innan något område får ett andra', () => {
    const asked: Note[] = [];
    for (let i = 0; i < AREAS.length; i++) {
      const item = nextBreak(asked, null, () => 0.5)!;
      asked.push(breakNote(item, 'deny'));
    }
    expect(new Set(asked.map((item) => item.area)).size).toBe(AREAS.length);
    expect(asked.every((item) => item.kind === 'person')).toBe(true);
  });
});

describe('breakPlan', () => {
  it('ber om personkort i de områden som inte frågats', () => {
    const plan = breakPlan([], () => 0.5);
    expect(plan).toHaveLength(3);
    expect(plan.every((slot) => slot.kind === 'person')).toBe(true);
    expect(new Set(plan.map((slot) => slot.area)).size).toBe(3);
  });

  it('gräver först i ett färskt ja, och tar resten ur de minst frågade', () => {
    const asked: Note[] = AREAS.filter((area) => area.id !== 'food').map((area) => ({
      text: `p ${area.id}`,
      answer: 'no',
      area: area.id,
      kind: 'person',
    }));
    asked.push({ text: 'Jag pratar med djur jag möter', answer: 'yes', area: 'animals', kind: 'person' });
    const plan = breakPlan(asked, () => 0.5);
    expect(plan[0]).toEqual({ area: 'animals', kind: 'experience' });
    expect(plan[1]).toEqual({ area: 'food', kind: 'person' });
    expect(plan[2].kind).toBe('experience');
    expect(describePlan(plan, asked)).toContain('grävs i: eleven sa sant på «Jag pratar med djur jag möter»');
  });
});

describe('breakNote', () => {
  it('sparar svepet och området', () => {
    const item = { text: 'x', opens: 'y' };
    expect(breakNote(item, 'affirm')).toEqual({ text: 'x', answer: 'yes', opens: 'y' });
    expect(breakNote(item, 'deny').answer).toBe('no');
    expect(breakNote(item, 'unsure').answer).toBe('unsure');
  });

  it('sparar området och om det var ett personkort', () => {
    const item: Break = { text: 'x', opens: 'y', area: 'music', kind: 'person' };
    expect(breakNote(item, 'affirm')).toEqual({ text: 'x', answer: 'yes', opens: 'y', area: 'music', kind: 'person' });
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

  it('behåller område och sort, och släpper ett område appen inte känner', () => {
    const reply = {
      breaks: [
        { text: 'Jag spelar schack', opens: 'spel', area: 'games', kind: 'experience' },
        { text: 'Jag sjunger i duschen', opens: 'gillar musik', area: 'music', kind: 'person' },
        { text: 'Jag har åkt raket', opens: 'rymden', area: 'space', kind: 'experience' },
      ],
    };
    expect(breaksFromReply(reply, [])).toEqual([
      { text: 'Jag spelar schack', opens: 'spel', area: 'games' },
      { text: 'Jag sjunger i duschen', opens: 'gillar musik', area: 'music', kind: 'person' },
      { text: 'Jag har åkt raket', opens: 'rymden' },
    ]);
  });

  it('ger inget för ett svar som inte är en lista', () => {
    for (const junk of [null, 'text', [], { breaks: 'Jag' }, { statements: ['Jag'] }]) {
      expect(breaksFromReply(junk, [])).toEqual([]);
    }
  });
});
