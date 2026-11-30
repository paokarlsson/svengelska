/**
 * Områdena avbrotten fördelas över, så att det som frågas sprids över hela
 * livet och inte stannar vid det första som fick ett ja. Se `breaks.ts`.
 *
 * En egen fil för att både `breaks.ts` och `profile.ts` behöver dem, och
 * `breaks.ts` redan läser `profile.ts`.
 *
 * ANTAGANDE: urvalet är satt på känsla.
 */
export const AREAS = [
  { id: 'outdoors', name: 'ute och natur' },
  { id: 'sport', name: 'sport och rörelse' },
  { id: 'music', name: 'musik och scen' },
  { id: 'making', name: 'skapa, bygga och laga' },
  { id: 'animals', name: 'djur' },
  { id: 'food', name: 'mat' },
  { id: 'games', name: 'spel och lek' },
  { id: 'friends', name: 'vänner och att umgås' },
  { id: 'dreams', name: 'drömmar och fantasi' },
  { id: 'travel', name: 'resor och platser' },
  { id: 'tech', name: 'teknik och hur saker fungerar' },
  { id: 'home', name: 'hemma och vardag' },
] as const;
export type AreaId = (typeof AREAS)[number]['id'];
const AREA_IDS: readonly string[] = AREAS.map((area) => area.id);

/** Om något är ett område. För det som kommer från Claude eller lagringen. */
export function isArea(value: unknown): value is AreaId {
  return typeof value === 'string' && AREA_IDS.includes(value);
}

