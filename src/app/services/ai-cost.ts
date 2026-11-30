/**
 * Vad Claude har kostat: priserna, räkningen per anrop, och räknaren som summerar.
 *
 * Varje svar från Anthropic säger hur många tokens det kostade — in, ut, och
 * det som skrevs till eller lästes ur cachen. Tänkandet räknas som ut-tokens
 * och står redan med i `output_tokens`. Gånger listpriset blir det en summa i
 * dollar, och det är den som visas under Inställningar.
 *
 * Det är en uppskattning, och den säger det. Priserna här är Anthropics
 * listpriser när de skrevs in och kan ändras; ett anrop som lämnas av en
 * modell och tas över av en annan räknas på den som svarade sist; och det som
 * gäller är fakturan i Anthropics konsol. Men den säger vad en lista kostar,
 * och det är frågan den som lagt in sin egen nyckel vill ha svar på.
 *
 * Räknaren ligger under en egen nyckel, som nyckeln själv: den handlar om
 * vad nyckeln kostat, inte om vem som övar, och «Börja om» rör den inte.
 */
import { Injectable } from '@angular/core';
import type { TaskName } from './claude-call';

/** Dollar per miljon tokens. */
export interface Price {
  input: number;
  output: number;
  /** Att skriva till cachen. 1,25 gånger in-priset för fem minuters cache. */
  cacheWrite: number;
  /** Att läsa ur cachen. */
  cacheRead: number;
}

/**
 * Listpriserna, per modell. Bara de som appen använder eller kan falla
 * tillbaka till när en modell avböjer.
 *
 * ANTAGANDE: hämtade ur Anthropics prislista 2026-11. Ändras de är det här
 * tabellen som ska rättas.
 */
export const PRICES: Record<string, Price> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-opus-4-8': { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
};

/** Modellen appen frågar. Dess pris används för en modell tabellen inte känner. */
export const DEFAULT_MODEL = 'claude-opus-5-5';

/** Det ur svarets `usage` som kostar något. Det som saknas räknas som noll. */
export interface Usage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** Ett anrops kostnad, och om priset var känt för modellen som svarade. */
export interface Cost {
  usd: number;
  known: boolean;
}

/** Priset för en modell. Ett namn med datum eller tillägg känns igen på början. */
export function priceFor(model: string): Price | null {
  const match = Object.keys(PRICES)
    .sort((a, b) => b.length - a.length)
    .find((name) => model === name || model.startsWith(`${name}-`) || model.startsWith(`${name}@`));
  return match === undefined ? null : PRICES[match];
}

/** Vad ett anrop kostade, i dollar. */
export function costOf(model: string, usage: Usage): Cost {
  const price = priceFor(model);
  const used = price ?? PRICES[DEFAULT_MODEL];
  const usd =
    (count(usage.input_tokens) * used.input +
      count(usage.output_tokens) * used.output +
      count(usage.cache_creation_input_tokens) * used.cacheWrite +
      count(usage.cache_read_input_tokens) * used.cacheRead) /
    1_000_000;
  return { usd, known: price !== null };
}

function count(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** En del av räknaren: anrop, tokens och dollar. */
export interface Tally {
  calls: number;
  input: number;
  output: number;
  cached: number;
  usd: number;
}

export interface Ledger extends Tally {
  /** Sedan när räknaren räknat, i millisekunder. */
  since: number;
  /** Per uppdrag: listor, startrundan, följdfrågor, avbrott, minnesknep. */
  tasks: Partial<Record<TaskName, Tally>>;
  /** Anrop vars modell inte fanns i pristabellen, och därför räknades på standardpriset. */
  guessed: number;
}

export const COST_KEY = 'svengelska-ai-cost';

export function emptyTally(): Tally {
  return { calls: 0, input: 0, output: 0, cached: 0, usd: 0 };
}

export function emptyLedger(now: number = Date.now()): Ledger {
  return { ...emptyTally(), since: now, tasks: {}, guessed: 0 };
}

/** Räknaren efter ett anrop till. */
export function addCall(ledger: Ledger, task: TaskName, model: string, usage: Usage): Ledger {
  const cost = costOf(model, usage);
  const add = (tally: Tally): Tally => ({
    calls: tally.calls + 1,
    input: tally.input + count(usage.input_tokens),
    output: tally.output + count(usage.output_tokens),
    cached: tally.cached + count(usage.cache_creation_input_tokens) + count(usage.cache_read_input_tokens),
    usd: tally.usd + cost.usd,
  });
  const { tasks, since, guessed, ...total } = ledger;
  return {
    ...add(total),
    since,
    guessed: guessed + (cost.known ? 0 : 1),
    tasks: { ...tasks, [task]: add(tasks[task] ?? emptyTally()) },
  };
}

/** En räknare ur något som kanske är en räknare. Det som inte känns igen blir noll. */
export function readLedger(value: unknown): Ledger | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const since = typeof raw['since'] === 'number' ? raw['since'] : Date.now();
  const ledger: Ledger = { ...readTally(raw), since, tasks: {}, guessed: whole(raw['guessed']) };
  const tasks = raw['tasks'];
  if (typeof tasks === 'object' && tasks !== null) {
    for (const name of ['list', 'followup', 'intro', 'break', 'hook'] as const) {
      const tally = (tasks as Record<string, unknown>)[name];
      if (typeof tally === 'object' && tally !== null) {
        ledger.tasks[name] = readTally(tally as Record<string, unknown>);
      }
    }
  }
  return ledger;
}

function readTally(raw: Record<string, unknown>): Tally {
  return {
    calls: whole(raw['calls']),
    input: whole(raw['input']),
    output: whole(raw['output']),
    cached: whole(raw['cached']),
    usd: typeof raw['usd'] === 'number' && Number.isFinite(raw['usd']) && raw['usd'] > 0 ? raw['usd'] : 0,
  };
}

function whole(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** Räknaren, och var den ligger. */
@Injectable({ providedIn: 'root' })
export class CostLedger {
  private cached: Ledger | null = null;

  get ledger(): Ledger {
    if (this.cached === null) {
      this.cached = this.read() ?? emptyLedger();
    }
    return this.cached;
  }

  /** Lägger till ett anrop. Ger vad just det kostade. */
  add(task: TaskName, model: string, usage: Usage): Cost {
    this.cached = addCall(this.ledger, task, model, usage);
    this.write();
    return costOf(model, usage);
  }

  /** Börjar räkna från noll. */
  reset(): void {
    this.cached = emptyLedger();
    this.write();
  }

  private read(): Ledger | null {
    try {
      const raw = localStorage.getItem(COST_KEY);
      return raw === null ? null : readLedger(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  private write(): void {
    try {
      localStorage.setItem(COST_KEY, JSON.stringify(this.cached));
    } catch {
      // Privat läge: räknaren gäller då sidan ut.
    }
  }
}
