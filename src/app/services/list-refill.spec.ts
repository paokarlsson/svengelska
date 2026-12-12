import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProfile } from '../intro/profile';
import { WordBlock } from '../words/word-catalog';
import { WordLibrary } from '../words/word-library';
import { ApiKeyStore } from './api-key-store';
import { ListRefill } from './list-refill';
import { ListWriter } from './list-writer';
import { ProfileStore } from './profile-store';
import { TrainingEngine } from '../training/training-engine';

describe('ListRefill', () => {
  let refill: ListRefill;
  let library: WordLibrary;
  let asked: number;
  let fail: boolean;

  const block = (n: number): WordBlock => ({
    id: `egen-niva-${n}`,
    name: `Nivå ${n}`,
    level: 5,
    words: [{ en: `word${n}`, sv: `ord${n}` }],
  });

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    asked = 0;
    fail = false;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ListWriter,
          useValue: {
            write: async () => {
              asked++;
              if (fail) {
                throw new Error('slut på krediter');
              }
              return block(asked);
            },
          },
        },
      ],
    });
    // Appen som den är utan server: då är det den egna nyckeln som avgör.
    TestBed.inject(ApiKeyStore).viaBackend = false;
    refill = TestBed.inject(ListRefill);
    library = TestBed.inject(WordLibrary);
  });

  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  const adult = () => TestBed.inject(ProfileStore).save({ ...emptyProfile(), age: 'adult', level: 5 });
  const withKey = () => TestBed.inject(ApiKeyStore).viaBackend = true;

  it('döljer inget utan nyckel', () => {
    adult();
    expect(refill.hidden()).toEqual([]);
    expect(refill.shown()).toEqual(library.blocks);
  });

  it('döljer inget för den vars nivå passar listorna', () => {
    withKey();
    TestBed.inject(ProfileStore).save({ ...emptyProfile(), level: 1 });
    expect(refill.hidden()).toEqual([]);
    refill.topUp();
    expect(asked).toBe(0);
  });

  // En vuxen med nyckel ska inte se lågstadiets listor, utan nya på sin nivå.
  it('döljer de inbyggda listorna och skriver tre nya i deras ställe, en i taget', async () => {
    adult();
    withKey();
    const builtIn = library.blocks.length;
    expect(refill.hidden()).toHaveLength(builtIn);
    expect(refill.shown()).toEqual([]);

    const added: string[] = [];
    refill.added.subscribe((item) => added.push(item.id));
    refill.topUp();
    refill.topUp();
    await settle();

    expect(asked).toBe(3);
    expect(added).toEqual(['egen-niva-1', 'egen-niva-2', 'egen-niva-3']);
    expect(refill.shown().map((item) => item.id)).toEqual(added);
    expect(refill.missing()).toBe(0);
  });

  // En vuxen med nyckel ska inte se lågstadiets listor, och det ska alltid
  // finnas tre att börja på. Börjar man på en skrivs en ny.
  it('skriver en ny när en av de oprövade har börjats på', async () => {
    adult();
    withKey();
    refill.topUp();
    await settle();
    expect(asked).toBe(3);

    const started = library.byId('egen-niva-1')!;
    const pair = started.words[0];
    TestBed.inject(TrainingEngine).record(
      { pair, direction: 'en', asked: pair.en, shown: pair.sv, truthy: true },
      'affirm',
      1,
    );
    expect(refill.untried().map((item) => item.id)).toEqual(['egen-niva-2', 'egen-niva-3']);
    refill.topUp();
    await settle();
    expect(asked).toBe(4);
    expect(refill.untried()).toHaveLength(3);
  });

  // Ett barn på lågstadiets nivå har byggets listor att börja på.
  it('räknar byggets listor som oprövade för den vars nivå de passar', () => {
    withKey();
    TestBed.inject(ProfileStore).save({ ...emptyProfile(), age: 'child', level: 1 });
    expect(refill.untried().length).toBeGreaterThanOrEqual(3);
    expect(refill.missing()).toBe(0);
  });

  it('skriver inget för den som inte gjort startrundan', () => {
    withKey();
    expect(refill.missing()).toBe(0);
  });

  it('räknar inte en lista där alla ord kastats', async () => {
    adult();
    withKey();
    refill.topUp();
    await settle();
    for (const pair of library.byId('egen-niva-1')!.words) {
      library.discard(pair);
    }
    expect(refill.missing()).toBe(1);
  });

  it('väntar medan någon annan skriver', () => {
    adult();
    withKey();
    refill.topUp(true);
    expect(asked).toBe(0);
  });

  // En felaktig nyckel ska inte ge ett nytt anrop varje gång startsidan visas.
  it('slutar efter ett fel, tills den startas om', async () => {
    adult();
    withKey();
    fail = true;
    refill.topUp();
    await settle();
    refill.topUp();
    await settle();
    expect(asked).toBe(1);

    fail = false;
    refill.reset();
    refill.topUp();
    await settle();
    expect(asked).toBe(4);
  });

  it('säger att det misslyckades, och försöker igen på begäran', async () => {
    adult();
    withKey();
    fail = true;
    refill.topUp();
    await settle();
    expect(refill.failed).toBe(true);

    fail = false;
    refill.retry();
    expect(refill.failed).toBe(false);
    await settle();
    expect(asked).toBe(4);
  });
});
