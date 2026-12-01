import { describe, expect, it } from 'vitest';
import { emptyProfile } from '../intro/profile';
import { Statement } from './distractors';
import { describeMistake, hookFromReply, hookRequestText, isStubborn, mentions } from './memory-hook';

const pair = { en: 'although', sv: 'fast' };
const statement = (truthy: boolean, shown: string): Statement => ({
  pair,
  direction: 'en',
  asked: 'although',
  shown,
  truthy,
});

describe('isStubborn', () => {
  it('räknar fel och vet ej bland de senaste svaren', () => {
    expect(isStubborn(['hit', 'miss'])).toBe(false);
    expect(isStubborn(['miss', 'hit', 'unsure'])).toBe(true);
    expect(isStubborn(['miss', 'miss', 'hit', 'hit', 'hit'])).toBe(true);
    expect(isStubborn(['slow', 'hit', 'hit'])).toBe(false);
  });
});

describe('describeMistake', () => {
  // Bara ett felaktigt «sant» säger vad ordet förväxlats med.
  it('säger vad ordet förväxlades med när eleven godtog ett felsvar', () => {
    expect(describeMistake(statement(false, 'dock'), 'miss')).toContain('trodde att «although» betyder «dock»');
  });

  it('säger att rätt översättning inte kändes igen', () => {
    expect(describeMistake(statement(true, 'fast'), 'miss')).toContain('kände inte igen');
  });

  it('säger vet ej som vet ej', () => {
    expect(describeMistake(statement(true, 'fast'), 'unsure')).toContain('«vet ej»');
  });
});

describe('hookRequestText', () => {
  it('skickar glosan, felet och personbilden', () => {
    const profile = {
      ...emptyProfile(),
      breaks: [
        {
          text: 'Jag pratar med djur jag möter',
          answer: 'yes' as const,
          opens: 'tycker om djur',
          area: 'animals' as const,
          kind: 'person' as const,
        },
      ],
    };
    const text = hookRequestText(pair, 'Eleven trodde fel.', profile);
    expect(text).toContain('although = fast');
    expect(text).toContain('Eleven trodde fel.');
    expect(text).toContain('Om personen');
    expect(text).toContain('tycker om djur');
  });

  it('säger det rakt ut när appen inte vet något', () => {
    expect(hookRequestText(pair, 'x', null)).toContain('vet ingenting om eleven');
  });
});

describe('hookFromReply', () => {
  it('behåller en mening som innehåller glosan', () => {
    const reply = { en: 'The cow, although tired, kept walking.', sv: 'Kon, fast trött, fortsatte gå.' };
    expect(hookFromReply(reply, pair)).toEqual(reply);
  });

  // En krok som handlar om något annat är ingen krok.
  it('kastar en mening utan glosan', () => {
    expect(hookFromReply({ en: 'The cow was tired.', sv: 'Kon var trött.' }, pair)).toBeNull();
  });

  it('kastar för långt, tomt och skräp', () => {
    const long = `although ${'very '.repeat(25)}long`;
    expect(hookFromReply({ en: long, sv: 'x' }, pair)).toBeNull();
    expect(hookFromReply({ en: 'although', sv: ' ' }, pair)).toBeNull();
    for (const junk of [null, 'text', [], { en: 7, sv: 'x' }]) {
      expect(hookFromReply(junk, pair)).toBeNull();
    }
  });
});

describe('mentions', () => {
  it('hittar böjningar och fraser', () => {
    expect(mentions('She walked home.', 'walk')).toBe(true);
    expect(mentions('I gave up on it.', 'give up')).toBe(false);
    expect(mentions('I am giving up now.', 'give up')).toBe(true);
    expect(mentions('Dogs bark.', 'dog')).toBe(true);
  });

  // Hellre ingen krok än en som inte innehåller ordet.
  it('hittar inte oregelbundna former', () => {
    expect(mentions('We went home.', 'go')).toBe(false);
  });
});
