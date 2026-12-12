/**
 * Startrundan på skärmen: tolv teman att välja bland, sedan åtta svep.
 *
 * Vyn äger ingenting utom kortet som ligger framme och vilka teman som är
 * intryckta. Vilka kort som kommer och vad ett svar betyder avgör `IntroRun`;
 * var profilen hamnar avgör `ProfileStore`. Det är samma uppdelning som mellan
 * `session-view` och `TrainingSession`, och av samma skäl.
 *
 * Temana är knappar och inte kort, med flit: tio ja/nej-kort om teman var
 * precis den sortens frågor som gjorde den gamla startrundan lång. Ett val
 * bland tio är ett tryck per tema och ett på «Vidare».
 */
import { ChangeDetectionStrategy, Component, EventEmitter, OnInit, Output, inject } from '@angular/core';
import { Category, IntroCard, IntroRun, labelsOf } from '../intro/intro-run';
import { Profile } from '../intro/profile';
import { sayLevel } from '../intro/skill';
import { ProfileStore } from '../services/profile-store';
import { Tracker } from '../services/tracker';
import { ChoiceCard, SwipeAnswer, SwipeCard, SwipeViewComponent } from '../swipe-view/swipe-view.component';
import { Response } from '../training/word-state';

/** Så många teman slutkortet visar innan resten blir ett tal. */
const SHOWN_INTERESTS = 5;

@Component({
  selector: 'app-intro-view',
  templateUrl: 'intro-view.component.html',
  styleUrl: 'intro-view.component.scss',
  imports: [SwipeViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntroViewComponent implements OnInit {
  /** Rundan är klar och profilen sparad. */
  @Output() readonly finished = new EventEmitter<void>();
  /** Rundan lämnades. Ingenting sparades. */
  @Output() readonly skipped = new EventEmitter<void>();

  private readonly profiles = inject(ProfileStore);
  private readonly tracker = inject(Tracker);

  private readonly run = new IntroRun();
  current: IntroCard | null = null;

  /** Temana som är intryckta. */
  readonly picked = new Set<string>();

  /**
   * Kortet som skickas till svepvyn.
   *
   * Byggs en gång per kort och inte i en getter, av samma skäl som i
   * `session-view`: ett nytt objekt vid varje ändringsdetektering räknas som
   * ett nytt `@Input` och nollställer kortet under fingret.
   */
  card: SwipeCard | null = null;
  /** Vad rundan kom fram till. `null` medan den pågår. */
  result: Profile | null = null;
  /**
   * Slutkortet. Ett håll, och det går vidare.
   *
   * Att göra om finns under Inställningar, där det inte går att råka göra.
   */
  readonly ending: ChoiceCard = {
    kind: 'choice',
    label: 'Då vet jag lite mer',
    affirm: 'Vidare',
    deny: null,
    unsure: null,
  };
  /** Hållet slutkortet sveptes åt. Verkställs när kortet lämnat bordet. */
  private swiped: Response | null = null;

  /**
   * Välkomstkortet, före allt annat: vad appen är och hur man svarar. Ett
   * kort att svepa och inte en sida att läsa, så att första gesten man gör
   * är den man ska göra resten av tiden.
   */
  welcome = true;
  readonly welcomeCard: ChoiceCard = {
    kind: 'choice',
    label: 'Välkommen till Svengelska',
    affirm: 'Kom igång',
    deny: null,
    unsure: 'Hoppa över',
  };
  private welcomeSwiped: Response | null = null;

  onWelcomeSwipe(answer: SwipeAnswer): void {
    this.welcomeSwiped = answer.response;
  }

  onWelcomeLanded(): void {
    const swiped = this.welcomeSwiped;
    this.welcomeSwiped = null;
    if (swiped === 'affirm') {
      this.begin();
    } else if (swiped === 'unsure') {
      this.tracker.log('intro.welcome', { as: 'skip' });
      this.skipped.emit();
    }
  }

  /** Förbi välkomstkortet, till temana. */
  begin(): void {
    this.tracker.log('intro.welcome', { as: 'start' });
    this.welcome = false;
  }

  ngOnInit(): void {
    this.advance();
  }

  get title(): string {
    if (this.welcome) {
      return 'Välkommen';
    }
    if (this.current === null) {
      return 'Klart';
    }
    return this.current.kind === 'pick' ? 'Det du vill öva på' : 'Sant eller falskt';
  }

  /** Temana att välja bland. Tomt när de är valda. */
  get options(): readonly Category[] {
    return this.current?.kind === 'pick' ? this.current.options : [];
  }

  /** Om startens test pågår. Då går det att hoppa över det. */
  get testing(): boolean {
    return !this.welcome && this.current?.kind === 'probe';
  }

  /** Mätarens fyllnad i procent. */
  get progress(): number {
    return Math.round(this.run.progress * 100);
  }

  /** Temana på slutkortet, högst fem. */
  get shownInterests(): string[] {
    return labelsOf(this.result?.interests ?? []).slice(0, SHOWN_INTERESTS);
  }

  get hiddenInterests(): number {
    return Math.max(0, (this.result?.interests.length ?? 0) - SHOWN_INTERESTS);
  }

  /** Nivån i ord. Se `sayLevel()`. */
  get levelText(): string | null {
    const level = this.result?.level ?? null;
    return level === null ? null : sayLevel(level);
  }

  toggle(id: string): void {
    if (this.picked.has(id)) {
      this.picked.delete(id);
    } else {
      this.picked.add(id);
    }
  }

  /** Temana är valda. Inga teman är också ett val: då väljer man lista själv. */
  choose(): void {
    this.run.choose([...this.picked]);
    this.tracker.log('intro.pick', { picked: [...this.picked] });
    this.advance();
  }

  onAnswer(answer: SwipeAnswer): void {
    this.run.answer(answer.response);
  }

  onCompleted(): void {
    this.advance();
  }

  onEndSwipe(answer: SwipeAnswer): void {
    this.swiped = answer.response;
  }

  onEndLanded(): void {
    const swiped = this.swiped;
    this.swiped = null;
    if (swiped === 'affirm') {
      this.finish();
    }
  }

  /** Går vidare. Profilen är redan sparad — se `advance()`. */
  finish(): void {
    this.finished.emit();
  }

  private advance(): void {
    this.current = this.run.next();
    if (this.current === null) {
      this.card = null;
      // Varvens anteckningar om nivån följer inte med när startrundan görs om:
      // ett nytt test är en ny utgångspunkt.
      this.result = this.run.profile();
      // Sparas här, i samma stund sista kortet är besvarat, och inte när
      // slutkortet svepts. Det som svarats är svarat.
      this.profiles.save(this.result);
      this.tracker.log('intro.end', { ...this.result, cards: this.run.answered, path: this.run.path });
      return;
    }
    this.card = this.current.kind === 'probe' ? { kind: 'trueFalse', statement: this.current.statement } : null;
  }
}
