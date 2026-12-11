/**
 * Vad appen vet om den som övar, utöver mätningarna.
 *
 * Framstegsdokumentet säger vad någon *kan*, ord för ord. Det här säger vem hen
 * är: vad hen tycker om, ungefär hur gammal hen är, om hen övar för att hen
 * vill, hur hen vill ha det — och var det är lagom att lägga orden. Det är vad
 * som gör att samma app kan skriva en lista åt en tioåring som gillar hästar
 * och en åt en fyrtiofemåring som reser i jobbet, utan att någon av dem ställer
 * in en nivå.
 *
 * Nivån *spåras* och sätts inte bara en gång. Startrundans prov ger en första
 * gissning (`level`). Varven flyttar den sedan (`rounds`), och det är den
 * flyttade nivån listorna skrivs mot. Se `skill.ts`.
 *
 * Här fanns förut också en personlighet: fem drag som startrundan frågade om
 * (`traits`) och vanor räknade ur varven (`habits`). Den är borttagen — den gav
 * mest brus i listorna. En profil som sparats med dem läses utan dem.
 *
 * Det som lagras är det som hänt och inte slutsatsen. Vad appen tror om nivån
 * räknas fram vid läsning, av samma skäl som ett ords
 * etikett gör det i framstegsdokumentet: sparas både underlaget och slutsatsen
 * kan de glida isär.
 *
 * Allt här är valfritt. Den som hoppade över en fråga har `null` där, och en
 * profil med bara `null` är en giltig profil: appen vet då inget och frågar
 * modellen utan att låtsas något annat.
 */

import { AreaId, isArea } from './areas';

/** Åldern som ett spann. Ett år vore mer än appen behöver veta. */
export type AgeBand = 'child' | 'teen' | 'adult';

/**
 * Så många trappsteg nivåprovet har. Noll är «klarade inget av dem».
 *
 * Var fem fram till version 2 av profilen, med `meticulous` som översta steg.
 * Det räckte inte för en vuxen som läser engelska till vardags: hen nådde taket
 * på åtta kort och fick sedan en lista om mjöl och deg.
 */
export const TOP_LEVEL = 9;

/** Profilens form. Höjs när ett fält byter betydelse, inte när ett tillkommer. */
export const PROFILE_VERSION = 2;

/**
 * Version 1:s nivåer på version 2:s skala. Stegen som fanns kvar fick nya
 * platser när trappan fick fler: `meticulous` var steg 4 och är nu steg 5.
 * Den som klarade `reluctant` men inte `meticulous` har aldrig prövats på steget
 * emellan, och räknas som att hen inte klarat det.
 */
const LEVEL_FROM_V1 = [0, 1, 2, 3, 4, 6] as const;

/** Ett svar på en följdfråga: påståendet som eleven såg det, och vad hen svepte. */
export interface Note {
  text: string;
  answer: 'yes' | 'no' | 'unsure';
  /** För ett avbrott: ordområdet ett ja öppnar. Se `breaks.ts`. */
  opens?: string;
  /** För ett avbrott: området det hör till. Saknas på avbrott från före områdena. */
  area?: AreaId;
}

/** Så många avbrott profilen minns. Fler än så säger inte modellen något nytt. */
export const BREAKS_KEPT = 30;

/**
 * Hur ett varvs nya ord gick. Underlaget för att flytta nivån.
 *
 * Bara håll som aldrig setts förut, och bara första försöket på dem, med flit:
 * ett övat ord som sitter säger att övningen fungerar, inte att listan var för
 * lätt.
 */
export interface RoundNote {
  /** Listans id, för den som läser loggen. */
  list: string;
  /** Nivån listan skrevs för, på samma skala som `level`. */
  aim: number;
  /** Aldrig sedda håll som besvarades, och hur många av dem som var rätt i tempo. */
  answered: number;
  hits: number;
  /**
   * Provorden i varvet: steget de hämtades från och om första försöket satt
   * i tempo. Se `probeWords()` i `placement.ts`. Saknas på varv utan provord.
   */
  probes?: ProbeNote[];
}

/** Ett provord och hur det gick. */
export interface ProbeNote {
  step: number;
  hit: boolean;
}

/** Så många varv nivån minns. De äldsta faller bort; nivån ska kunna röra sig. */
export const ROUNDS_KEPT = 12;

export interface Profile {
  /** Det den som övar sa ja till, som det ska stå i frågan till modellen. */
  interests: string[];
  age: AgeBand | null;
  /** Om hen övar för att hen själv vill. `null` = sa inget. */
  voluntary: boolean | null;
  /**
   * Hur många trappsteg nivåprovet klarades, 0–`TOP_LEVEL`. `null` innan
   * provet gjorts — att inte ha prövats är inte samma sak som att inte kunna.
   *
   * Det här är provets svar och ändras aldrig efteråt. Nivån listorna skrivs
   * mot är `skillOf()` i `skill.ts`, som börjar här och flyttas av varven.
   */
  level: number | null;
  /**
   * Spannet nivåtestet lämnade, lägst och högst. Saknas för en profil från
   * före spannet — då är spannet bara `level`. Precis som `level` ändras det
   * aldrig efteråt; spannet listorna skrivs mot är `skillRange()`.
   */
  range?: [number, number];
  /**
   * Bankens ord som redan frågats, i testet eller som provord i ett varv. Ett
   * ord frågas bara en gång.
   */
  probed?: string[];
  /**
   * Svaren på följdfrågorna som Claude skrev efter startrundan, i den ordning
   * de besvarades. Saknas för den som sa att appen visste nog.
   */
  notes?: Note[];
  /**
   * Svaren på avbrotten — de lösa påståendena mellan orden, se `breaks.ts`. I
   * den ordning de besvarades, de senaste `BREAKS_KEPT`.
   */
  breaks?: Note[];
  /** Första varvet på de senaste listorna, äldst först. */
  rounds?: RoundNote[];
}

export function emptyProfile(): Profile {
  return { interests: [], age: null, voluntary: null, level: null };
}

/** Om profilen säger något alls. En tom profil ska inte nämnas för modellen. */
export function saysSomething(profile: Profile): boolean {
  return (
    profile.interests.length > 0 ||
    profile.age !== null ||
    profile.voluntary !== null ||
    profile.level !== null ||
    (profile.notes?.length ?? 0) > 0 ||
    (profile.breaks ?? []).some((note) => note.answer !== 'unsure')
  );
}

/**
 * En profil ur något som kanske är en profil.
 *
 * Samma hållning som `normalize()` i `progress-store.ts`: det som känns igen
 * behålls, resten blir sitt tomma värde. En profil utan versionsrad är skriven
 * av version 1, och dess nivå flyttas till den nya trappans skala.
 */
export function readProfile(value: unknown): Profile {
  const profile = emptyProfile();
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return profile;
  }
  const raw = value as Record<string, unknown>;
  const legacy = raw['version'] !== PROFILE_VERSION;

  if (Array.isArray(raw['interests'])) {
    profile.interests = raw['interests']
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim());
  }
  if (raw['age'] === 'child' || raw['age'] === 'teen' || raw['age'] === 'adult') {
    profile.age = raw['age'];
  }
  if (typeof raw['voluntary'] === 'boolean') {
    profile.voluntary = raw['voluntary'];
  }
  if (isNumber(raw['level'])) {
    profile.level = legacy
      ? LEVEL_FROM_V1[clamp(Math.round(raw['level']), 0, LEVEL_FROM_V1.length - 1)]
      : clamp(Math.round(raw['level']), 0, TOP_LEVEL);
  }
  const range = raw['range'];
  if (!legacy && Array.isArray(range) && range.length === 2 && range.every(isNumber)) {
    const low = clamp(Math.round(Math.min(range[0], range[1])), 0, TOP_LEVEL);
    const high = clamp(Math.round(Math.max(range[0], range[1])), 0, TOP_LEVEL);
    profile.range = [low, high];
  }
  if (Array.isArray(raw['probed'])) {
    const probed = raw['probed'].filter((item): item is string => typeof item === 'string');
    if (probed.length > 0) {
      profile.probed = probed;
    }
  }
  const notes = readNotes(raw['notes']);
  if (notes.length > 0) {
    profile.notes = notes;
  }
  const breaks = readNotes(raw['breaks']).slice(-BREAKS_KEPT);
  if (breaks.length > 0) {
    profile.breaks = breaks;
  }

  const rounds = Array.isArray(raw['rounds']) ? raw['rounds'].filter(isRoundNote) : [];
  if (rounds.length > 0) {
    profile.rounds = rounds.slice(-ROUNDS_KEPT).map((note) => ({
      list: note.list,
      aim: clamp(note.aim, 0, TOP_LEVEL),
      answered: Math.round(note.answered),
      hits: Math.min(Math.round(note.hits), Math.round(note.answered)),
      ...readProbes(note.probes),
    }));
  }
  return profile;
}

/** Profilen som den lagras: med versionsraden, så att nästa läsning vet skalan. */
export function storedProfile(profile: Profile): Profile & { version: number } {
  return { version: PROFILE_VERSION, ...profile };
}

function readNotes(value: unknown): Note[] {
  // Personkorten är borttagna. Svar på dem i en sparad profil säger vem någon
  // är, inte vilket ordområde ett ja öppnar, och släpps.
  return Array.isArray(value)
    ? value.filter(isNote).filter((note) => (note as unknown as Record<string, unknown>)['kind'] !== 'person').map((note) => {
        const read: Note = { text: note.text.trim(), answer: note.answer };
        if (typeof note.opens === 'string' && note.opens.trim().length > 0) {
          read.opens = note.opens.trim();
        }
        if (isArea(note.area)) {
          read.area = note.area;
        }
        return read;
      })
    : [];
}

function readProbes(value: unknown): { probes?: ProbeNote[] } {
  if (!Array.isArray(value)) {
    return {};
  }
  const probes = value
    .filter((item): item is ProbeNote => {
      const raw = item as Record<string, unknown> | null;
      return typeof raw === 'object' && raw !== null && isNumber(raw['step']) && typeof raw['hit'] === 'boolean';
    })
    .map((item) => ({ step: clamp(Math.round(item.step), 0, TOP_LEVEL), hit: item.hit }));
  return probes.length > 0 ? { probes } : {};
}

function isRoundNote(value: unknown): value is RoundNote {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const raw = value as Record<string, unknown>;
  return (
    typeof raw['list'] === 'string' &&
    isNumber(raw['aim']) &&
    isNumber(raw['answered']) &&
    raw['answered'] >= 0 &&
    isNumber(raw['hits']) &&
    raw['hits'] >= 0
  );
}

function isNote(value: unknown): value is Note {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const raw = value as Record<string, unknown>;
  return (
    typeof raw['text'] === 'string' &&
    raw['text'].trim().length > 0 &&
    (raw['answer'] === 'yes' || raw['answer'] === 'no' || raw['answer'] === 'unsure')
  );
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}
