import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { Statement } from '../words/distractors';
import { ApiKeyStore } from './api-key-store';
import { HOOKS_KEY, HookStore, readHooks } from './hook-store';

const statement: Statement = {
  pair: { en: 'although', sv: 'fast' },
  direction: 'en',
  asked: 'although',
  shown: 'dock',
  truthy: false,
};

describe('HookStore', () => {
  let hooks: HookStore;
  let sent: string[];
  let reply: unknown;

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    // Appen som den är utan server: då är det den egna nyckeln som avgör.
    TestBed.inject(ApiKeyStore).viaBackend = false;
    hooks = TestBed.inject(HookStore);
    sent = [];
    reply = { en: 'The cow, although tired, kept walking.', sv: 'Kon, fast trött, fortsatte gå.' };
    hooks.ask = async (_key, request) => {
      sent.push(request);
      return reply;
    };
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const withKey = () => TestBed.inject(ApiKeyStore).save('sk-ant-test');

  it('gör ingenting utan nyckel', async () => {
    expect(hooks.after(statement, 'miss', ['miss', 'miss'])).toBeNull();
    await settle();
    expect(sent).toHaveLength(0);
  });

  it('skriver inget för ett ord som inte är envist, eller ett rätt svar', async () => {
    withKey();
    expect(hooks.after(statement, 'miss', ['hit', 'miss'])).toBeNull();
    expect(hooks.after(statement, 'hit', ['miss', 'miss', 'hit'])).toBeNull();
    await settle();
    expect(sent).toHaveLength(0);
  });

  // Skrivs när ordet blir envist, visas vid nästa miss: ingen väntar på den.
  it('skriver kroken i förväg och visar den vid nästa miss', async () => {
    withKey();
    expect(hooks.after(statement, 'miss', ['miss', 'miss'])).toBeNull();
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('although = fast');
    expect(sent[0]).toContain('«dock»');

    const due = hooks.after(statement, 'unsure', ['miss', 'miss', 'unsure']);
    expect(due).toMatchObject({ en: 'The cow, although tired, kept walking.' });
    expect(sent).toHaveLength(1);
  });

  it('visar samma krok en gång per varv', async () => {
    withKey();
    hooks.after(statement, 'miss', ['miss', 'miss']);
    await settle();
    expect(hooks.after(statement, 'miss', ['miss', 'miss', 'miss'])).not.toBeNull();
    expect(hooks.after(statement, 'miss', ['miss', 'miss', 'miss'])).toBeNull();
    hooks.newRound();
    expect(hooks.after(statement, 'miss', ['miss', 'miss', 'miss'])).not.toBeNull();
    expect(readHooks(JSON.parse(localStorage.getItem(HOOKS_KEY)!))['en:although=fast'].shown).toBe(2);
  });

  // Ett ord som slutat vara envist behöver ingen krok, även om en finns.
  it('visar ingen krok för ett ord som slutat vara envist', async () => {
    withKey();
    hooks.after(statement, 'miss', ['miss', 'miss']);
    await settle();
    expect(hooks.after(statement, 'miss', ['hit', 'hit', 'hit', 'hit', 'miss'])).toBeNull();
  });

  it('sparar ingen krok som inte innehåller ordet', async () => {
    withKey();
    reply = { en: 'The cow was tired.', sv: 'Kon var trött.' };
    hooks.after(statement, 'miss', ['miss', 'miss']);
    await settle();
    expect(hooks.after(statement, 'miss', ['miss', 'miss', 'miss'])).toBeNull();
    expect(localStorage.getItem(HOOKS_KEY)).toBeNull();
  });

  it('glömmer allt vid omstart', async () => {
    withKey();
    hooks.after(statement, 'miss', ['miss', 'miss']);
    await settle();
    hooks.clear();
    expect(localStorage.getItem(HOOKS_KEY)).toBeNull();
    expect(hooks.after(statement, 'miss', ['miss', 'miss', 'miss'])).toBeNull();
  });
});

describe('readHooks', () => {
  it('behåller det som känns igen och släpper resten', () => {
    expect(
      readHooks({ a: { en: 'x', sv: 'y', at: 3, shown: 1 }, b: { en: 'x' }, c: 'z', d: { en: 'x', sv: 'y' } }),
    ).toEqual({ a: { en: 'x', sv: 'y', at: 3, shown: 1 }, d: { en: 'x', sv: 'y', at: 0, shown: 0 } });
    expect(readHooks(null)).toEqual({});
  });
});
