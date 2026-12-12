import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProfile } from '../intro/profile';
import { RoundSummary } from '../training/session';
import { PROFILE_KEY, ProfileStore } from './profile-store';

function summary(more: Partial<RoundSummary> = {}): RoundSummary {
  return {
    answered: 20,
    hits: 15,
    slow: 1,
    misses: 3,
    unsure: 1,
    words: 10,
    advanced: [],
    mastered: 0,
    longest: 8,
    fresh: { answered: 18, hits: 17 },
    firstTry: { answered: 20, hits: 17 },
    probes: [],
    ...more,
  };
}

describe('ProfileStore', () => {
  beforeEach(() => localStorage.clear());

  it('sparar profilen med versionsrad', () => {
    new ProfileStore().save({ ...emptyProfile(), level: 7 });
    expect(JSON.parse(localStorage.getItem(PROFILE_KEY)!)).toMatchObject({ version: 2, level: 7 });
    expect(new ProfileStore().profile?.level).toBe(7);
  });

  it('antecknar inget för den som inte har någon profil', () => {
    const store = new ProfileStore();
    store.noteRound('l', 3, summary());
    expect(store.profile).toBeNull();
  });

  it('antecknar hur ett klart varvs nya ord gick', () => {
    const store = new ProfileStore();
    store.save(emptyProfile());
    store.noteRound('egen-deg', 4, summary());

    const read = new ProfileStore().profile!;
    expect(read.rounds).toEqual([{ list: 'egen-deg', aim: 4, answered: 18, hits: 17 }]);
  });

  it('säger inget om nivån för en lista utan känd nivå, eller ett varv utan nya ord', () => {
    const store = new ProfileStore();
    store.save(emptyProfile());
    store.noteRound('gammal', null, summary());
    store.noteRound('egen', 3, summary({ fresh: { answered: 0, hits: 0 } }));
    expect(store.profile!.rounds).toBeUndefined();
  });

  it('antecknar provorden och minns att de frågats', () => {
    const store = new ProfileStore();
    store.save({ ...emptyProfile(), level: 4, range: [3, 5], probed: ['cat'] });
    store.noteRound('egen', 4, summary({ probes: [{ step: 5, hit: true }] }), ['to deny', 'cat']);

    const read = new ProfileStore().profile!;
    expect(read.rounds![0].probes).toEqual([{ step: 5, hit: true }]);
    expect(read.probed).toEqual(['cat', 'to deny']);
    expect(read.range).toEqual([3, 5]);
  });
});
