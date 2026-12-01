/**
 * En ljudlista: ett engelskt ord hörs, ett svenskt syns, och den som lyssnar
 * avgör om det svenska stämmer — sant, falskt eller vet ej, med samma tre svep
 * som ett varv.
 *
 * Hälften av korten är sanna, som i varvet. Felsvaren tas på samma sätt:
 * glosans egna i första hand, annars ljudlistans andra ord. Se `distractors.ts`.
 *
 * Orden kommer två gånger — alla en gång, och sedan alla igen i en annan
 * ordning, med ett nytt påstående. Se `words/listening.ts`.
 *
 * Svaren mäts inte. Att höra ett ord är en annan kanal än att läsa det, med en
 * annan tid, och motorns baslinjer är satta på läsning; en hörd dom i samma
 * fönster vore just den sortens brus grenen finns för att hålla borta. Svaren
 * räknas bara här, till slutkortet, och står i loggen.
 */
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  inject,
} from '@angular/core';
import { Tracker } from '../services/tracker';
import { Voice } from '../services/voice';
import {
  ChoiceCard,
  SwipeAnswer,
  SwipeCard,
  SwipeViewComponent,
} from '../swipe-view/swipe-view.component';
import { Response } from '../training/word-state';
import { statementFor } from '../words/distractors';
import { listenOrder } from '../words/listening';
import { WordPair } from '../words/word-catalog';

/** Så länge ett svar får dröja innan rösten läser ordet en gång till. Aldrig mer än en. */
const REPEAT_AFTER_MS = 6000;

type Phase = 'asleep' | 'playing' | 'done';

/** Hur ljudlistan gått, till slutkortet. */
export interface ListenTally {
  right: number;
  wrong: number;
  unsure: number;
}

@Component({
  selector: 'app-listen-view',
  templateUrl: 'listen-view.component.html',
  styleUrl: 'listen-view.component.scss',
  imports: [SwipeViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ListenViewComponent implements OnInit, OnDestroy {
  @Input({ required: true }) words!: readonly WordPair[];
  @Output() readonly exited = new EventEmitter<void>();

  private readonly voice = inject(Voice);
  private readonly tracker = inject(Tracker);
  private readonly changes = inject(ChangeDetectorRef);

  order: WordPair[] = [];
  at = 0;
  phase: Phase = 'playing';
  /** Sant medan ordet läses upp. */
  speaking = false;
  card: SwipeCard = startCard();
  tally: ListenTally = { right: 0, wrong: 0, unsure: 0 };
  /** Ord som blev fel eller «vet ej», en gång var. */
  missed: WordPair[] = [];

  private swiped: Response | null = null;
  private shownAt = 0;
  private repeat: ReturnType<typeof setTimeout> | null = null;
  private began = Date.now();

  ngOnInit(): void {
    this.order = listenOrder(this.words);
    const texts = this.words.map((pair) => pair.en);
    // Första rösten först: det är den som hörs först.
    void this.voice.prefetch(texts, 0).then(() => this.voice.prefetch(texts, 1));
    this.tracker.log('listen.start', {
      words: this.words.map((pair) => `${pair.en}=${pair.sv}`),
      voice: this.voice.mode,
    });
    if (this.voice.asleep) {
      this.phase = 'asleep';
    } else {
      this.deal();
    }
  }

  ngOnDestroy(): void {
    this.clearRepeat();
    this.voice.stop();
  }

  get current(): WordPair | null {
    return this.order[this.at] ?? null;
  }

  get total(): number {
    return this.order.length;
  }

  /** Andra varvet, då orden kommer tillbaka. */
  get again(): boolean {
    return this.at >= this.words.length;
  }

  get slots(): number[] {
    return Array.from({ length: this.total }, (_, i) => i);
  }

  get missedText(): string {
    return this.missed.map((pair) => `${pair.en} = ${pair.sv}`).join(', ');
  }

  get voiceNote(): string | null {
    if (this.voice.lastError !== null) {
      return `${this.voice.lastError} Webbläsarens röst läser i stället.`;
    }
    return this.voice.mode === 'none' ? 'Den här webbläsaren kan inte läsa upp ord.' : null;
  }

  /** Lägger fram kortet för ordet som står på tur, och läser upp det. */
  private deal(): void {
    const word = this.current;
    if (word === null) {
      this.finish();
      return;
    }
    this.phase = 'playing';
    this.card = {
      kind: 'trueFalse',
      statement: statementFor(word, 'en', this.words),
      heard: true,
    };
    this.shownAt = Date.now();
    void this.say(true);
  }

  /** Läser upp ordet. Dröjer svaret läses det en gång till. */
  private async say(first: boolean): Promise<void> {
    const word = this.current;
    if (word === null) {
      return;
    }
    this.clearRepeat();
    this.speaking = true;
    this.changes.markForCheck();
    const card = this.card;
    await this.voice.say(word.en, this.again ? 1 : 0);
    if (card !== this.card) {
      return;
    }
    this.speaking = false;
    this.changes.markForCheck();
    if (first) {
      this.repeat = setTimeout(() => {
        if (card === this.card) {
          void this.say(false);
        }
      }, REPEAT_AFTER_MS);
    }
  }

  /** Ett tryck: väcker ljudet första gången, spelar ordet igen sedan. */
  onTap(): void {
    if (this.phase === 'asleep') {
      this.voice.wake();
      this.deal();
    } else if (this.phase === 'done') {
      this.leave();
    } else {
      this.replay();
    }
  }

  replay(): void {
    this.voice.wake();
    this.tracker.log('listen.replay', { word: this.current?.en ?? null });
    void this.say(false);
  }

  onAnswer(answer: SwipeAnswer): void {
    if (this.phase !== 'playing' || this.card.kind !== 'trueFalse') {
      this.swiped = answer.response;
      return;
    }
    this.clearRepeat();
    this.voice.stop();
    const statement = this.card.statement;
    const right =
      answer.response === 'unsure' ? null : (answer.response === 'affirm') === statement.truthy;
    if (right === true) {
      this.tally.right++;
    } else {
      if (right === false) {
        this.tally.wrong++;
      } else {
        this.tally.unsure++;
      }
      if (!this.missed.includes(statement.pair)) {
        this.missed.push(statement.pair);
      }
    }
    this.tracker.log('listen.answer', {
      en: statement.asked,
      shown: statement.shown,
      truthy: statement.truthy,
      as: answer.response,
      right,
      ms: Date.now() - this.shownAt,
      again: this.again,
    });
  }

  /** Kortet har lämnat bordet: nästa ord, eller det slutkortet bad om. */
  onLanded(): void {
    if (this.phase === 'done') {
      const swiped = this.swiped;
      this.swiped = null;
      if (swiped === 'affirm') {
        this.leave();
      } else if (swiped === 'deny') {
        this.restart();
      }
      return;
    }
    this.at++;
    this.deal();
    this.changes.markForCheck();
  }

  restart(): void {
    this.tracker.log('listen.again', {});
    this.order = listenOrder(this.words);
    this.at = 0;
    this.tally = { right: 0, wrong: 0, unsure: 0 };
    this.missed = [];
    this.began = Date.now();
    this.deal();
  }

  leave(): void {
    if (this.phase !== 'done') {
      this.tracker.log('listen.leave', { at: this.at, of: this.total, ms: Date.now() - this.began });
    }
    this.exited.emit();
  }

  private finish(): void {
    this.clearRepeat();
    this.phase = 'done';
    this.card = doneCard();
    this.tracker.log('listen.done', { of: this.total, ...this.tally, ms: Date.now() - this.began });
    this.changes.markForCheck();
  }

  private clearRepeat(): void {
    if (this.repeat !== null) {
      clearTimeout(this.repeat);
      this.repeat = null;
    }
  }
}

function startCard(): ChoiceCard {
  return { kind: 'choice', label: 'Tryck för att börja lyssna.', affirm: null, deny: null, unsure: null };
}

function doneCard(): ChoiceCard {
  return { kind: 'choice', label: 'Ljudlistan är klar.', affirm: 'Hem', deny: 'Igen', unsure: null, face: 'mint' };
}
