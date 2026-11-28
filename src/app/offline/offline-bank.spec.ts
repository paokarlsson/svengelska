import { describe, expect, it } from 'vitest';
import { Profile, emptyProfile } from '../intro/profile';
import { TRAIT_IDS } from '../intro/profile';
import { Bank, breaksFromBank, introFromBank, pickList, readBank } from './offline-bank';

const pair = (en: string, sv: string) => ({ en, sv, distractorsEn: ['x'], distractorsSv: ['y'] });
const list = (name: string, level: number | null, age: Bank['lists'][number]['age'] = null) => ({
  name,
  level,
  age,
  words: [pair(`${name}-a`, 'a'), pair(`${name}-b`, 'b')],
});
const none = { names: [], words: [] };
const adult = (more: Partial<Profile> = {}): Profile => ({ ...emptyProfile(), age: 'adult', level: 4, ...more });

describe('readBank', () => {
  it('behåller det som känns igen och släpper resten', () => {
    const bank = readBank({
      lists: [{ name: 'Deckare', level: 4, age: 'adult', words: [{ en: 'clue', sv: 'ledtråd' }] }, { name: 'Tom', words: [] }],
      statements: [{ text: 'Jag har grillat i regnet', opens: 'grillning' }, { text: 'Utan område' }],
      traits: [{ trait: 'challenge', text: 'Jag vill slita', keyed: 1 }, { trait: 'lazy', text: 'x', keyed: 1 }],
      breaks: [{ text: 'Jag har sett en val', opens: 'havet', age: 'pensionär' }],
    });
    expect(bank.lists).toEqual([{ name: 'Deckare', level: 4, age: 'adult', words: [{ en: 'clue', sv: 'ledtråd' }] }]);
    expect(bank.statements).toEqual([{ text: 'Jag har grillat i regnet', opens: 'grillning', age: null }]);
    expect(bank.traits.map((item) => item.trait)).toEqual(['challenge']);
    expect(bank.breaks).toEqual([{ text: 'Jag har sett en val', opens: 'havet', age: null }]);
  });

  it('ger en tom bank för skräp', () => {
    expect(readBank(null)).toEqual({ lists: [], statements: [], traits: [], breaks: [] });
  });
});

describe('pickList', () => {
  const bank: Bank = {
    lists: [list('Hus och hem', 1), list('Deckare och brott', 4), list('Juridik', 7), list('Okänd nivå', null)],
    statements: [],
    traits: [],
    breaks: [],
  };

  it('tar listan på elevens nivå', () => {
    expect(pickList(bank, adult(), none)?.name).toBe('Deckare och brott');
  });

  it('låter ett intresse avgöra mellan listor på samma nivå', () => {
    const two: Bank = { ...bank, lists: [list('Bilar i verkstaden', 4), list('Trädgård och odling', 4)] };
    const profile = adult({ breaks: [{ text: 'Jag har odlat tomater', answer: 'yes', opens: 'trädgård' }] });
    for (const seed of [0.1, 0.5, 0.9]) {
      expect(pickList(two, profile, none, '', () => seed)?.name).toBe('Trädgård och odling');
    }
  });

  it('tar inte en lista eleven redan har, till namnet eller till orden', () => {
    expect(pickList(bank, adult(), { names: ['Deckare och brott'], words: [] })?.name).not.toBe('Deckare och brott');
    const deckare = bank.lists[1];
    expect(pickList(bank, adult(), { names: [], words: deckare.words })?.name).not.toBe('Deckare och brott');
  });

  it('tar bara listor som har med önskemålet att göra', () => {
    expect(pickList(bank, adult(), none, 'juridik')?.name).toBe('Juridik');
    expect(pickList(bank, adult(), none, 'rymden')).toBeNull();
  });

  it('tar inte en lista skriven för ett barn åt en vuxen', () => {
    const kids: Bank = { ...bank, lists: [list('Rasten', 4, 'child')] };
    expect(pickList(kids, adult(), none)).toBeNull();
  });
});

describe('introFromBank', () => {
  const bank = readBank({
    statements: [
      { text: 'Jag har bytt däck', opens: 'bilar', age: 'adult' },
      { text: 'Jag har byggt en snögubbe', opens: 'snö', age: 'child' },
      { text: 'Jag har sett en älg', opens: 'skogen' },
    ],
    traits: TRAIT_IDS.flatMap((trait) => [
      { trait, text: `${trait} ett`, keyed: 1 },
      { trait, text: `${trait} två`, keyed: -1 },
    ]),
  });

  it('tar påståenden för åldern, och inget som redan visats', () => {
    const batch = introFromBank(bank, 'adult', ['Jag har sett en älg'])!;
    expect(batch.statements.map((item) => item.text)).toEqual(['Jag har bytt däck']);
  });

  it('tar ett påstående per drag', () => {
    const batch = introFromBank(bank, 'adult', [])!;
    expect(batch.traits.map((item) => item.trait)).toEqual([...TRAIT_IDS]);
  });

  it('ger inget ur en tom bank', () => {
    expect(introFromBank(readBank({}), 'adult', [])).toBeNull();
  });
});

describe('breaksFromBank', () => {
  it('tar avbrotten för åldern', () => {
    const bank = readBank({ breaks: [{ text: 'A', opens: 'a', age: 'child' }, { text: 'B', opens: 'b' }] });
    expect(breaksFromBank(bank, 'adult').map((item) => item.text)).toEqual(['B']);
  });
});
