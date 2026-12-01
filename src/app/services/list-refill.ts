/**
 * Listor på rätt nivå i stället för de inbyggda som döljs.
 *
 * Med en nyckel döljer startsidan byggets lågstadielistor för den som klarat
 * betydligt svårare ord — se `outgrown()` i `intro/skill.ts`. Här skrivs nya i
 * deras ställe: en i taget, i bakgrunden, tills det finns `LISTS_AT_LEVEL`
 * egna listor. Temat väljer Claude ur profilen, som när någon trycker på
 * «Välj åt mig», och redan tagna teman och ord undviks.
 *
 * En tjänst och inte startsidan, för att påfyllningen ska fortsätta medan
 * någon övar: startsidan finns inte då, och en lista som blir klar ska ändå
 * hamna i bunten.
 *
 * Går ett anrop fel slutar påfyllningen tills sidan laddas om. En felaktig
 * nyckel eller ett slut på krediter ska inte ge ett nytt anrop varje gång
 * startsidan visas.
 */
import { Injectable, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { LISTS_AT_LEVEL, outgrown } from '../intro/skill';
import { WordBlock } from '../words/word-catalog';
import { WordLibrary } from '../words/word-library';
import { ApiKeyStore } from './api-key-store';
import { ListWriter } from './list-writer';
import { ProfileStore } from './profile-store';
import { Tracker } from './tracker';

@Injectable({ providedIn: 'root' })
export class ListRefill {
  private readonly keys = inject(ApiKeyStore);
  private readonly library = inject(WordLibrary);
  private readonly profiles = inject(ProfileStore);
  private readonly writer = inject(ListWriter);
  private readonly tracker = inject(Tracker);

  private filling = false;
  private stopped = false;

  /** Om en lista skrivs just nu. */
  get busy(): boolean {
    return this.filling;
  }

  /** En ny lista har kommit till. Startsidan lyssnar och lägger fram den. */
  readonly added = new Subject<WordBlock>();

  /** Byggets listor som döljs just nu. */
  hidden(): WordBlock[] {
    const profile = this.profiles.profile;
    const hasKey = this.keys.hasKey;
    return this.library.blocks.filter((block) =>
      outgrown(profile, this.library.aimOf(block), !this.library.isOwn(block.id), hasKey),
    );
  }

  /** Listorna som visas: alla utom de dolda. */
  shown(): WordBlock[] {
    const hidden = new Set(this.hidden().map((block) => block.id));
    return this.library.blocks.filter((block) => !hidden.has(block.id));
  }

  /** Hur många listor som fattas för att de dolda ska vara ersatta. */
  missing(): number {
    const hidden = this.hidden().length;
    if (hidden === 0) {
      return 0;
    }
    const own = this.library.blocks.filter((block) => this.library.isOwn(block.id)).length;
    return Math.max(0, Math.min(hidden, LISTS_AT_LEVEL) - own);
  }

  /**
   * Skriver nästa lista om någon fattas. Gör ingenting om en redan skrivs,
   * om påfyllningen stoppats, eller om `busy` säger att någon annan skriver.
   */
  topUp(busy = false): void {
    if (busy || this.filling || this.stopped || this.missing() === 0) {
      return;
    }
    this.filling = true;
    const began = Date.now();
    this.tracker.log('list.fill', { missing: this.missing(), hidden: this.hidden().map((block) => block.id) });
    this.writer
      .write('')
      .then((block) => {
        this.library.add(block);
        this.tracker.log('list.filled', { ms: Date.now() - began, id: block.id, name: block.name, level: block.level ?? null });
        this.filling = false;
        this.added.next(block);
        this.topUp();
      })
      .catch(() => {
        this.stopped = true;
        this.filling = false;
        this.tracker.log('list.fill.failed', { ms: Date.now() - began });
      });
  }

  /** För den som börjar om: nästa profil får försöka från början. */
  reset(): void {
    this.stopped = false;
  }
}
