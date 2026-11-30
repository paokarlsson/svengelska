/**
 * Minnesknepen: var de skrivs, var de ligger, och när ett visas.
 *
 * Reglerna står i `words/memory-hook.ts`. Här är det praktiska:
 *
 * - **Skrivs i förväg.** När ett ord blir envist — se `isStubborn()` — skriver
 *   Claude en krok i bakgrunden. Ingen väntar på den.
 * - **Visas vid nästa miss.** Missar ordet igen och kroken finns, visas den en
 *   gång, direkt efter missen. Ett ord som slutat vara envist får ingen krok,
 *   även om en ligger sparad.
 * - **En gång per varv.** Samma krok två gånger i samma varv är en upprepning,
 *   inte en krok.
 *
 * Kroken lagras under ordets nyckel, åt det håll det missades. Utan nyckel
 * skrivs inga krokar, och då händer här ingenting.
 *
 * Varje krok som visas loggas med hur många gånger den visats, så att det går
 * att se om ett ord som fått en krok sitter bättre efteråt.
 */
import { Injectable, inject } from '@angular/core';
import { Statement } from '../words/distractors';
import { MemoryHook, describeMistake, hookFromReply, hookRequestText, isStubborn } from '../words/memory-hook';
import { wordKey } from '../words/word-catalog';
import { Outcome } from '../training/word-state';
import { Ai } from './ai';
import { ApiKeyStore } from './api-key-store';
import { ProfileStore } from './profile-store';
import { Tracker } from './tracker';

export const HOOKS_KEY = 'svengelska-hooks';

/** Så många krokar som sparas. De äldsta faller bort. */
export const HOOKS_KEPT = 200;

/** En sparad krok: meningen, när den skrevs och hur många gånger den visats. */
export interface StoredHook extends MemoryHook {
  at: number;
  shown: number;
}

/** En krok som ska visas, med ordet den hör till. */
export interface DueHook extends MemoryHook {
  key: string;
}

@Injectable({ providedIn: 'root' })
export class HookStore {
  private readonly keys = inject(ApiKeyStore);
  private readonly ai = inject(Ai);
  private readonly profiles = inject(ProfileStore);
  private readonly tracker = inject(Tracker);

  /** `undefined` innan lagret lästs. */
  private cached: Record<string, StoredHook> | undefined;
  /** Ord vars krok håller på att skrivas. */
  private readonly writing = new Set<string>();
  /** Ord vars krok redan visats i det här varvet. */
  private shownThisRound = new Set<string>();

  /** Frågan till Claude. Ett fält, så att ett test kan peka om det. */
  ask: (apiKey: string, request: string) => Promise<unknown> = (apiKey, request) =>
    this.ai.ask(apiKey, request, 'hook');

  /** Ett nytt varv: varje krok får visas en gång till. */
  newRound(): void {
    this.shownThisRound = new Set();
  }

  /**
   * Efter ett besvarat kort: kroken som ska visas nu, eller `null`.
   *
   * `recent` är ordets senaste utfall *efter* det här svaret. Är ordet envist
   * och saknar krok, börjar en skrivas — den visas vid nästa miss.
   */
  after(statement: Statement, outcome: Outcome, recent: readonly Outcome[]): DueHook | null {
    if (outcome !== 'miss' && outcome !== 'unsure') {
      return null;
    }
    if (!isStubborn(recent)) {
      return null;
    }
    const key = wordKey(statement.pair, statement.direction);
    const hook = this.hooks()[key];
    if (hook === undefined) {
      this.write(key, statement, outcome);
      return null;
    }
    if (this.shownThisRound.has(key)) {
      return null;
    }
    this.shownThisRound.add(key);
    const shown = hook.shown + 1;
    this.store({ ...this.hooks(), [key]: { ...hook, shown } });
    this.tracker.log('hook.shown', { key, shown });
    return { key, en: hook.en, sv: hook.sv };
  }

  /** Glömmer alla krokar. För den som börjar om: de skrevs för någon annan. */
  clear(): void {
    this.cached = {};
    this.writing.clear();
    this.shownThisRound.clear();
    try {
      localStorage.removeItem(HOOKS_KEY);
    } catch {
      // Inget att ta bort där inget gick att spara.
    }
  }

  private write(key: string, statement: Statement, outcome: Outcome): void {
    const apiKey = this.keys.key;
    if (apiKey === null || this.writing.has(key)) {
      return;
    }
    this.writing.add(key);
    const began = Date.now();
    const request = hookRequestText(statement.pair, describeMistake(statement, outcome), this.profiles.profile);
    this.ask(apiKey, request)
      .then((reply) => {
        const hook = hookFromReply(reply, statement.pair);
        this.tracker.log('hook.got', { key, ms: Date.now() - began, hook });
        if (hook !== null) {
          this.store(trimmed({ ...this.hooks(), [key]: { ...hook, at: Date.now(), shown: 0 } }));
        }
      })
      .catch(() => {
        this.tracker.log('hook.failed', { key, ms: Date.now() - began });
      })
      .finally(() => {
        this.writing.delete(key);
      });
  }

  private hooks(): Record<string, StoredHook> {
    if (this.cached === undefined) {
      this.cached = readHooks(this.read());
    }
    return this.cached;
  }

  private store(hooks: Record<string, StoredHook>): void {
    this.cached = hooks;
    try {
      localStorage.setItem(HOOKS_KEY, JSON.stringify(hooks));
    } catch {
      // Går det inte att spara lever kroken ut sidan, och det räcker.
    }
  }

  private read(): unknown {
    try {
      const raw = localStorage.getItem(HOOKS_KEY);
      return raw === null ? null : JSON.parse(raw);
    } catch {
      return null;
    }
  }
}

/** Krokarna ur något som kanske är krokar. Det som inte känns igen faller bort. */
export function readHooks(value: unknown): Record<string, StoredHook> {
  const hooks: Record<string, StoredHook> = {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return hooks;
  }
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw['en'] === 'string' && typeof raw['sv'] === 'string') {
      hooks[key] = {
        en: raw['en'],
        sv: raw['sv'],
        at: typeof raw['at'] === 'number' ? raw['at'] : 0,
        shown: typeof raw['shown'] === 'number' ? Math.max(0, Math.round(raw['shown'])) : 0,
      };
    }
  }
  return hooks;
}

/** De `HOOKS_KEPT` senast skrivna. */
function trimmed(hooks: Record<string, StoredHook>): Record<string, StoredHook> {
  const entries = Object.entries(hooks);
  if (entries.length <= HOOKS_KEPT) {
    return hooks;
  }
  return Object.fromEntries(entries.sort((a, b) => b[1].at - a[1].at).slice(0, HOOKS_KEPT));
}
