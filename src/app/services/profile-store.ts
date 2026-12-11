/**
 * Profilen, och var den ligger.
 *
 * Under en egen nyckel och inte i framstegsdokumentet, av samma skäl som
 * listorna: profilen är vem någon är och framstegen vad hen kan. «Börja om»
 * under Inställningar tar båda, men var för sig.
 *
 * Profilen lämnar webbläsaren på ett ställe — som några rader i frågan till
 * modellen när en lista ska skrivas. Där står ett åldersspann och inte en
 * ålder, intressen och inte ett namn.
 *
 * Efter startrundan växer den av sig själv: varje varv lämnar en rad om hur de
 * nya orden gick. Det är vad som gör att nivån *spåras* och inte bara mäts en
 * gång. Den som
 * aldrig gjort startrundan har ingen profil, och då antecknas inget.
 */
import { Injectable } from '@angular/core';
import { Profile, ROUNDS_KEPT, RoundNote, readProfile, storedProfile } from '../intro/profile';
import { RoundSummary } from '../training/session';

export const PROFILE_KEY = 'svengelska-profile';

@Injectable({ providedIn: 'root' })
export class ProfileStore {
  /** `undefined` innan lagret lästs, `null` när ingen profil finns. */
  private cached: Profile | null | undefined;

  /** Profilen, eller `null` för den som aldrig gjort startrundan. */
  get profile(): Profile | null {
    if (this.cached === undefined) {
      this.cached = this.read();
    }
    return this.cached;
  }

  get hasProfile(): boolean {
    return this.profile !== null;
  }

  save(profile: Profile): void {
    this.cached = profile;
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(storedProfile(profile)));
    } catch {
      // Privat läge: profilen gäller då sidan ut.
    }
  }

  /**
   * Ett varv som spelats klart: hur de nya orden gick.
   *
   * `aim` är nivån listan skrevs för, eller `null` om den är okänd — då säger
   * varvet inget om nivån, och inget antecknas.
   */
  noteRound(list: string, aim: number | null, summary: RoundSummary, probed: readonly string[] = []): void {
    const profile = this.profile;
    if (profile === null || aim === null || (summary.fresh.answered === 0 && summary.probes.length === 0)) {
      return;
    }
    const note: RoundNote = { list, aim, answered: summary.fresh.answered, hits: summary.fresh.hits };
    if (summary.probes.length > 0) {
      note.probes = [...summary.probes];
    }
    const asked = [...(profile.probed ?? []), ...probed.filter((en) => !(profile.probed ?? []).includes(en))];
    this.save({
      ...profile,
      rounds: [...(profile.rounds ?? []), note].slice(-ROUNDS_KEPT),
      ...(asked.length > 0 ? { probed: asked } : {}),
    });
  }

  clear(): void {
    this.cached = null;
    try {
      localStorage.removeItem(PROFILE_KEY);
    } catch {
      // Inget att ta bort där inget gick att spara.
    }
  }

  private read(): Profile | null {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      return raw === null ? null : readProfile(JSON.parse(raw));
    } catch {
      return null;
    }
  }
}
