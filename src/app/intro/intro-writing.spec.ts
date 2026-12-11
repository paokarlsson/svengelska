import { describe, expect, it } from 'vitest';
import { INTRO_INSTRUCTIONS, INTRO_SCHEMA, batchFromReply, introRequestText } from './intro-writing';
import { emptyProfile } from './profile';

const statement = (text: string, opens = 'något') => ({ text, opens });

describe('uppdraget', () => {
  it('säger att korten är påståenden som är sanna eller falska', () => {
    expect(INTRO_INSTRUCTIONS).toContain('aldrig frågor');
    expect(INTRO_SCHEMA.required).toEqual(['statements']);
  });

  it('skickar det appen vet och det som redan visats', () => {
    const text = introRequestText({ ...emptyProfile(), age: 'adult', interests: ['musik'] }, ['Jag lagar gärna mat']);
    expect(text).toContain('vuxen');
    expect(text).toContain('musik');
    expect(text).toContain('Jag lagar gärna mat');
  });
});

describe('batchFromReply', () => {
  it('behåller påståenden med område', () => {
    const batch = batchFromReply({ statements: [statement('Jag har klappat en ko.', 'bondgården')] }, []);
    expect(batch).toEqual({
      statements: [{ text: 'Jag har klappat en ko', opens: 'bondgården' }],
    });
  });

  it('släpper frågor, påståenden utan område och det som redan visats', () => {
    const batch = batchFromReply(
      {
        statements: [
          statement('Gillar du djur?'),
          statement('Jag kan vissla', ' '),
          statement('Jag lagar gärna mat'),
          statement('Jag har sett en älg', 'skogens djur'),
        ],
      },
      ['Jag lagar gärna mat'],
    );
    expect(batch?.statements.map((item) => item.text)).toEqual(['Jag har sett en älg']);
  });

  it('ger inget när ingenting gick att använda', () => {
    for (const junk of [null, 'text', [], { statements: [] }, { statements: 'Jag' }]) {
      expect(batchFromReply(junk, [])).toBeNull();
    }
  });
});
