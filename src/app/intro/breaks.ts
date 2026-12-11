/**
 * Avbrotten: något helt annat, mitt bland orden.
 *
 * Ett påstående som inte har med engelska att göra — «Jag har sett ett
 * norrsken», «Jag har somnat på ett tåg» — lagt mellan glosorna. Det står
 * inte «avbrott» på kortet: för den som sveper är det bara nästa kort, och
 * det ska kännas som en fråga och inte som en reklampaus.
 *
 * Knasigt får det vara, men aldrig meningslöst. Varje avbrott finns för att ett
 * ja *öppnar* något: en värld av ord som eleven har nytta av och kommer ihåg
 * för att den är hens egen. «Jag har klappat en ko» öppnar bondgården, «Jag har
 * lagat något med tejp» verktygslådan. Det står på varje frö (`opens`), följer
 * med svaret in i profilen, och är vad modellen får läsa när den väljer tema
 * för nästa lista.
 *
 * Det bryter också av. Tjugo sant/falskt-kort i rad är ett prov; ett kort som
 * inte går att svara fel på, och som man ler åt, gör det till något annat.
 *
 * Avbrotten kommer härifrån till att börja med: en hög med frön, några med en
 * följdfråga som visas om svaret var ja. Med en nyckel skriver Claude nya, och
 * bygger då vidare på det som redan svarats — se `services/break-deck.ts`.
 *
 * Varje avbrott är ett *upplevelsekort* — något man gjort, kan eller råkat ut
 * för. Här fanns förut också *personkort* om vem man är («Jag gör gärna saker
 * med händerna»), och i startrundan påståenden om hur man vill öva. Båda är
 * borttagna: de gav mest brus.
 *
 * **Vilket område som kommer härnäst avgörs här, i kod, och inte av Claude.**
 * Varje avbrott hör till ett område i `AREAS`, och nästa avbrott tas ur
 * området som frågats minst — så att hela livet täcks och inte bara det första
 * som fick ett ja. Claude skriver korten, men vilket område ett skrivet kort
 * ska ha bestäms av `breakPlan()`.
 *
 * Allt här är rent.
 */
import { Response } from '../training/word-state';
import { AREAS, AreaId, isArea } from './areas';
import { AgeBand, Note } from './profile';

export { AREAS, isArea } from './areas';
export type { AreaId } from './areas';

/**
 * Ett avbrott: påståendet, och vad ett ja öppnar.
 *
 * `area` saknas på avbrott ur banken, som skrevs innan områdena fanns. De väljs
 * ändå, men som ett eget område utan namn.
 */
export interface Break {
  text: string;
  /** Ordområdet ett ja öppnar. */
  opens: string;
  area?: AreaId;
}

/**
 * Ett frö: ett avbrott, och vad som frågas nästa gång om svaret var ja.
 *
 * Följdfrågan öppnar samma område som fröet, en bit djupare. Den visas inte
 * direkt efter fröet utan vid nästa avbrott — i startrundan några kort senare,
 * i varven ett helt varv senare — och måste därför gå att förstå ensam. Här
 * stod först «Jag skulle vilja träffa det» efter «Jag tror att det finns liv på
 * andra planeter», och loggen visade tio sekunders tvekan och ett «hoppa över».
 */
export interface Seed extends Break {
  then?: string;
  /** Åldrarna fröet passar. Saknas = alla. */
  ages?: readonly AgeBand[];
}

/**
 * Fröna.
 *
 * Skrivna så att de går att svara på utan att tänka efter, inte pekar ut någon
 * och inte rör hälsa, tro, pengar eller hur familjen har det. Ett frö utan ett
 * område det öppnar hör inte hit, hur roligt det än är: «Jag kan vissla med
 * fingrarna» stod här först, och ett ja till det säger inget om vilka ord
 * någon vill kunna.
 *
 * ANTAGANDE: urvalet är satt på känsla.
 */
export const SEEDS: readonly Seed[] = [
  {
    text: 'Jag har sett ett norrsken',
    opens: 'vinter, natthimmel och kyla',
    area: 'outdoors',
    then: 'Jag har stått ute mitt i natten för att se norrsken',
  },
  { text: 'Jag har skrikit mig hes på en match', opens: 'sport, publik och tävling', area: 'sport' },
  { text: 'Jag tycker att ananas hör hemma på pizza', opens: 'mat, smaker och att äta ute', area: 'food' },
  {
    text: 'Jag har somnat på ett tåg eller en buss',
    opens: 'resor och kollektivtrafik',
    area: 'travel',
    then: 'Jag har missat min hållplats för att jag somnat',
  },
  {
    text: 'Jag samlar på något',
    opens: 'samlingar och hobbyer',
    area: 'making',
    then: 'Jag har fler än hundra saker i en samling',
  },
  {
    text: 'Jag har byggt en koja',
    opens: 'skogen, verktyg och att bygga',
    area: 'making',
    then: 'Jag har sovit en natt i en koja jag byggt',
  },
  {
    text: 'Jag tror att det finns liv på andra planeter',
    opens: 'rymden och science fiction',
    area: 'dreams',
    then: 'Jag skulle vilja träffa någon från en annan planet',
  },
  {
    text: 'Jag skulle hellre kunna flyga än vara osynlig',
    opens: 'superkrafter, fantasy och hjältar',
    area: 'dreams',
  },
  { text: 'Jag har klappat en ko', opens: 'bondgården och djuren där', area: 'animals' },
  {
    text: 'Jag har ätit något utan att veta vad det var',
    opens: 'mat från andra länder',
    area: 'food',
    then: 'Jag har ätit något okänt som smakade bättre än jag trodde',
  },
  { text: 'Jag har tappat en mobil i vattnet', opens: 'mobiler, teknik och saker som går sönder', area: 'tech' },
  {
    text: 'Jag har lagat något trasigt med tejp',
    opens: 'verktyg och att laga saker',
    area: 'making',
    then: 'Jag har en tejpad sak hemma som fortfarande håller',
  },
  {
    text: 'Jag har sjungit karaoke',
    opens: 'musik, sång och scen',
    area: 'music',
    then: 'Jag har sjungit karaoke helt frivilligt',
  },
  { text: 'Jag kan ett kortkonstnummer', opens: 'trolleri, kortspel och spel', area: 'games' },
  { text: 'Jag har badat utomhus när det var is på sjön', opens: 'väder, vatten och vinterbad', area: 'outdoors' },
  { text: 'Jag vaknar oftast före väckarklockan', opens: 'morgnar, sömn och vardagsrutiner', area: 'home' },
  {
    text: 'Jag har gått vilse i en stad',
    opens: 'städer och att hitta vägen',
    area: 'travel',
    then: 'Jag har hittat rätt i en okänd stad utan karta',
  },
  { text: 'Jag har en låt som jag aldrig tröttnar på', opens: 'musik och känslor', area: 'music' },
  { text: 'Jag har vunnit något på lotteri eller tävling', opens: 'tävlingar, tur och spel', area: 'games' },
  { text: 'Jag har sett en älg på riktigt', opens: 'skogens djur', area: 'animals' },
  {
    text: 'Jag har gjort en snögubbe större än mig själv',
    opens: 'snö och vinterlek',
    area: 'outdoors',
    ages: ['child', 'teen'],
  },
  {
    text: 'Jag har bott i ett tält en hel vecka',
    opens: 'camping och friluftsliv',
    area: 'outdoors',
    ages: ['teen', 'adult'],
  },
  { text: 'Jag har bytt däck på en bil', opens: 'bilar och verkstaden', area: 'tech', ages: ['adult'] },
];

/**
 * Nästa avbrott ur fröna, eller `null` när alla som passar är frågade.
 *
 * Ett ja till ett frö med en följdfråga ger följdfrågan nästa gång — det är så
 * ett avbrott byggs vidare på utan en modell. Annars väljer `pick()` bland dem
 * som inte frågats.
 */
export function nextBreak(
  asked: readonly Note[],
  age: AgeBand | null,
  random: () => number = Math.random,
  /** Fler att välja bland: avbrott ur banken, se `offline/offline-bank.ts`. */
  more: readonly Break[] = [],
): Break | null {
  const then = followUpOf(asked);
  if (then !== null) {
    return then;
  }
  const done = new Set(asked.map((note) => note.text));
  const open = [
    ...SEEDS.filter((seed) => age === null || seed.ages === undefined || seed.ages.includes(age)).map(asBreak),
    ...more,
  ].filter((item) => !done.has(item.text));
  return pick(open, asked, random);
}

/**
 * Ett av `open`, valt så att hela livet täcks och ett ja grävs i.
 *
 * Området som frågats minst, och inom det ett slumpat kort. Att gräva
 * djupare i ett ja sköts av följdfrågorna (`followUpOf()`).
 *
 * Avbrott utan område — ur banken, skrivna innan områdena fanns — delar på ett
 * eget område, så att de också får sin tur.
 */
export function pick(open: readonly Break[], asked: readonly Note[], random: () => number = Math.random): Break | null {
  if (open.length === 0) {
    return null;
  }
  const weight = areaWeights(asked);
  const weightOf = (item: Break): number => weight.get(item.area ?? NO_AREA) ?? 0;
  const least = Math.min(...open.map(weightOf));
  const area = open.filter((item) => weightOf(item) === least);
  return area[Math.floor(random() * area.length)];
}

/** Nyckeln avbrott utan område räknas under. */
const NO_AREA = '';

/**
 * Hur mycket varje område har frågats: ett per svar. «Hoppa över» räknas som frågat — det var en fråga som inte
 * träffade, och den ska inte komma igen först av alla.
 */
export function areaWeights(asked: readonly Note[]): Map<string, number> {
  const weight = new Map<string, number>();
  for (const note of asked) {
    const key = note.area ?? NO_AREA;
    weight.set(key, (weight.get(key) ?? 0) + 1);
  }
  return weight;
}

/**
 * Vad Claude ska skriva härnäst: området för vart och ett av
 * `BREAKS_PER_REQUEST` avbrott.
 *
 * Samma regler som `pick()`, men på områden i stället för färdiga kort. Det
 * första grävs i området eleven senast sa ja till, om något; resten tas ur de
 * områden som frågats minst.
 */
export function breakPlan(asked: readonly Note[], random: () => number = Math.random): BreakSlot[] {
  const weight = areaWeights(asked);
  const slots: BreakSlot[] = [];
  // Bara ett färskt ja grävs i. Ett gammalt har redan fått sitt.
  const latestYes = asked
    .slice(-BREAKS_PER_REQUEST)
    .reverse()
    .find((note) => note.answer === 'yes' && note.area !== undefined);
  if (latestYes?.area !== undefined) {
    slots.push({ area: latestYes.area });
    weight.set(latestYes.area, (weight.get(latestYes.area) ?? 0) + 1);
  }
  // Slumpad ordning först, så att lika vägda områden inte alltid kommer i
  // samma ordning; sedan stabil sortering på vikt.
  const order = AREAS.map((area) => ({ id: area.id, tie: random() }))
    .sort((a, b) => a.tie - b.tie)
    .sort((a, b) => (weight.get(a.id) ?? 0) - (weight.get(b.id) ?? 0));
  for (const { id } of order) {
    if (slots.length >= BREAKS_PER_REQUEST) {
      break;
    }
    if (slots.some((slot) => slot.area === id)) {
      continue;
    }
    slots.push({ area: id });
  }
  return slots;
}

/** Ett avbrott Claude ska skriva: i vilket område. */
export interface BreakSlot {
  area: AreaId;
}

/** Följdfrågan till det senaste avbrottet, om det var ett ja till ett frö som har en. */
export function followUpOf(asked: readonly Note[]): Break | null {
  const last = asked.at(-1);
  if (last === undefined || last.answer !== 'yes') {
    return null;
  }
  const seed = SEEDS.find((item) => item.text === last.text);
  const then = seed?.then;
  if (seed === undefined || then === undefined || asked.some((note) => note.text === then)) {
    return null;
  }
  return withArea({ text: then, opens: seed.opens }, seed.area);
}

/** Svaret på ett avbrott som det sparas: med området, så att modellen vet varför det frågades. */
export function breakNote(item: Break, response: Response): Note {
  const answer = response === 'affirm' ? 'yes' : response === 'deny' ? 'no' : 'unsure';
  const note: Note = { text: item.text, answer, opens: item.opens };
  if (item.area !== undefined) {
    note.area = item.area;
  }
  return note;
}

function asBreak(seed: Seed): Break {
  return withArea({ text: seed.text, opens: seed.opens }, seed.area);
}

function withArea(item: Break, area: AreaId | undefined): Break {
  if (area !== undefined) {
    item.area = area;
  }
  return item;
}

/** Så många avbrott Claude skriver åt gången. Ett per varv; tre räcker en stund. */
export const BREAKS_PER_REQUEST = 3;

export const BREAK_SCHEMA = {
  type: 'object',
  properties: {
    breaks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          area: {
            type: 'string',
            enum: AREAS.map((area) => area.id),
            description: 'Området ur planen som avbrottet hör till.',
          },
          text: {
            type: 'string',
            description: 'Ett påstående om eleven i jagform, på svenska, högst tolv ord.',
          },
          opens: {
            type: 'string',
            description: 'Ordområdet «sant» öppnar, några ord: «bondgården och djuren där».',
          },
        },
        required: ['area', 'text', 'opens'],
        additionalProperties: false,
      },
      description: `${BREAKS_PER_REQUEST} avbrott, i planens ordning.`,
    },
  },
  required: ['breaks'],
  additionalProperties: false,
} as const;

export const BREAK_INSTRUCTIONS = `Du skriver avbrott till en app där en svensk elev övar engelska glosor. Eleven sveper kort: höger för sant, vänster för falskt, nedåt för att hoppa över. Alla kort i appen är påståenden som är sanna eller falska — aldrig frågor. Mitt bland glosorna lägger appen ibland ett kort som inte har med engelska att göra — ett påstående om eleven, i jagform, som man ler åt och svarar på utan att tänka efter. Kortet presenteras inte som något särskilt; för eleven är det bara nästa kort.

Svaren används till att välja teman för nya glosor. Varje avbrott är något eleven gjort, kan eller råkat ut för: «Jag har klappat en ko», «Jag har lagat något med tejp». Knasigt är bra, men «sant» måste öppna en värld av ord eleven har nytta av: «Jag kan vissla med fingrarna» öppnar ingenting. I opens skriver du vilket ordområde «sant» öppnar. Skriv inga påståenden om vem eleven är eller hur hen är som person — bara om saker hen gjort eller varit med om.

Appen bestämmer området — det står i planen i frågan. Skriv ett avbrott per rad i planen, i samma ordning, och håll dig till området. Står det att ett område grävs i, gå ett steg djupare i det eleven svarat sant på, åt ett oväntat håll: «sant» på «Jag har sett ett norrsken» kan bli «Jag har stått ute mitt i natten och frusit».

Varje påstående visas ensamt, ofta ett helt varv efter det det bygger på, och måste gå att förstå utan det. Skriv «Jag skulle vilja träffa en utomjording», inte «Jag skulle vilja träffa det».

Skriv som en människa pratar: korta påståenden på svenska, högst tolv ord, utan frågetecken. Anpassa dem till åldern. Fråga inte om något eleven redan svarat på. Fråga aldrig efter namn, var eleven bor eller går i skolan, eller något annat som pekar ut en person, och inte om hälsa, kropp, tro, politik, pengar eller hur familjen har det.`;

/** Planen som den står i frågan till Claude. */
export function describePlan(plan: readonly BreakSlot[], asked: readonly Note[]): string {
  const dig = asked
    .slice(-BREAKS_PER_REQUEST)
    .reverse()
    .find((note) => note.answer === 'yes' && note.area !== undefined);
  return plan
    .map((slot, index) => {
      const name = AREAS.find((area) => area.id === slot.area)?.name ?? slot.area;
      const deeper =
        index === 0 && dig !== undefined && dig.area === slot.area ? ` — grävs i: eleven sa sant på «${dig.text}»` : '';
      return `${index + 1}. ${slot.area} (${name})${deeper}`;
    })
    .join('\n');
}

/**
 * Avbrotten ur ett svar. Det som saknar text eller område faller bort: ett
 * avbrott utan något det öppnar är just det som inte ska visas. Ett område
 * appen inte känner till blir inget område, men avbrottet står kvar.
 */
export function breaksFromReply(reply: unknown, asked: readonly Note[]): Break[] {
  if (typeof reply !== 'object' || reply === null || Array.isArray(reply)) {
    return [];
  }
  const raw = (reply as Record<string, unknown>)['breaks'];
  if (!Array.isArray(raw)) {
    return [];
  }
  const done = new Set(asked.map((note) => note.text.toLowerCase()));
  const kept: Break[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const text = typeof record['text'] === 'string' ? record['text'].trim().replace(/[.!]+$/, '') : '';
    // En fråga är inget påstående. Kortet ska vara sant eller falskt.
    if (text.includes('?')) {
      continue;
    }
    const opens = typeof record['opens'] === 'string' ? record['opens'].trim() : '';
    if (text.length > 0 && text.length <= 120 && opens.length > 0 && !done.has(text.toLowerCase())) {
      done.add(text.toLowerCase());
      kept.push(withArea({ text, opens: opens.slice(0, 120) }, isArea(record['area']) ? record['area'] : undefined));
    }
  }
  return kept;
}
