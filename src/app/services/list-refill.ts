/**
 * Det ska alltid finnas listor att börja på.
 *
 * Med en nyckel ser appen till att det finns minst `UNTRIED_LISTS` oprövade
 * listor på lagom nivå — listor där inget ord setts än, och som varken är för
 * lätta eller för svåra (`lagom()` i `intro/skill.ts`). När någon börjar på en
 * blir den prövad, och en ny skrivs i bakgrunden medan hen övar. Temat väljer
 * Claude ur profilen, som när någon trycker på «Välj åt mig», och redan tagna
 * teman och ord undviks.
 *
 * Byggets listor som ligger långt under nivån döljs samtidigt (`outgrown()`):
 * med en nyckel finns något bättre att visa.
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
import { saysSomething } from '../intro/profile';
import { lagom, outgrown } from '../intro/skill';
import { TrainingEngine } from '../training/training-engine';
import { isNew } from '../training/round';
import { WordBlock } from '../words/word-catalog';
import { WordLibrary } from '../words/word-library';
import { ApiKeyStore } from './api-key-store';
import { ListWriter } from './list-writer';
import { ProfileStore } from './profile-store';
import { Tracker } from './tracker';

/**
 * Så många oprövade listor på lagom nivå som ska finnas. Tre räcker att välja
 * bland, och varje varv flyttar nivån — en lista skriven efter några varv
 * träffar bättre än en skriven i förväg. ANTAGANDE: satt på känsla.
 */
export const UNTRIED_LISTS = 3;

@Injectable({ providedIn: 'root' })
export class ListRefill {
  private readonly keys = inject(ApiKeyStore);
  private readonly library = inject(WordLibrary);
  private readonly profiles = inject(ProfileStore);
  private readonly writer = inject(ListWriter);
  private readonly tracker = inject(Tracker);
  private readonly engine = inject(TrainingEngine);

  private filling = false;
  private stopped = false;

  /** Om en lista skrivs just nu. */
  get busy(): boolean {
    return this.filling;
  }

  /**
   * Om senaste försöket misslyckades och påfyllningen står still. Startsidan
   * säger det då, i stället för att vänta tyst på en lista som aldrig kommer.
   */
  get failed(): boolean {
    return this.stopped;
  }

  /** Försöker igen efter ett misslyckande. */
  retry(): void {
    this.stopped = false;
    this.topUp();
  }

  /** En ny lista har kommit till. Startsidan lyssnar och lägger fram den. */
  readonly added = new Subject<WordBlock>();

  /**
   * Påfyllningen misslyckades. Startsidan ritas bara om när något händer, och
   * utan den här signalen stod «Jag skriver listor …» kvar för alltid.
   */
  readonly failures = new Subject<void>();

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

  /** De listor som räknas som oprövade och lagom: inget ord sett, nivån passar. */
  untried(): WordBlock[] {
    const profile = this.profiles.profile;
    const statOf = this.engine.statFor.bind(this.engine);
    return this.shown().filter(
      (block) =>
        lagom(profile, this.library.aimOf(block)) &&
        this.library.playable(block).length > 0 &&
        this.library.playable(block).every((pair) => isNew(pair, statOf)),
    );
  }

  /**
   * Hur många listor som fattas. Noll utan nyckel, och för den som inte gjort
   * startrundan — utan profil har Claude inget att välja tema efter.
   */
  missing(): number {
    const profile = this.profiles.profile;
    if (!this.keys.hasKey || profile === null || !saysSomething(profile)) {
      return 0;
    }
    return Math.max(0, UNTRIED_LISTS - this.untried().length);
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
    this.tracker.log('list.fill', { missing: this.missing(), untried: this.untried().map((block) => block.id) });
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
        this.failures.next();
      });
  }

  /** För den som börjar om: nästa profil får försöka från början. */
  reset(): void {
    this.stopped = false;
  }
}
