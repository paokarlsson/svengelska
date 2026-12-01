/**
 * En ljudlista: ett engelskt ord hörs, och en stund senare syns det svenska.
 *
 * Orden kommer två gånger — alla en gång, och sedan alla igen i en annan
 * ordning. Se `words/listening.ts` för urvalet och ordningen.
 *
 * Ingenting här mäts. Kortet har inget svar och ingen klocka, och motorn får
 * aldrig höra av det: att lyssna är repetition och inte ett prov. Det enda som
 * sparas är loggen, så att det syns att ljudlistorna används.
 *
 * Trycket gör det man väntar på: medan ordet hörs visar det svaret direkt,
 * och när svaret syns går det vidare. Höger svep går också vidare. Resten sköter
 * sig självt, i en takt som ger tid att tänka.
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
import { ChoiceCard, SwipeAnswer, SwipeViewComponent } from '../swipe-view/swipe-view.component';
import { Response } from '../training/word-state';
import { listenOrder } from '../words/listening';
import { WordPair } from '../words/word-catalog';

/** Tid att tänka efter att ordet hörts, innan svaret syns. */
export const THINK_MS = 2600;
/** Hur länge svaret står kvar innan nästa ord. */
export const SHOW_MS = 2400;

type Phase = 'asleep' | 'listen' | 'shown' | 'done';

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
  phase: Phase = 'listen';
  paused = false;
  /** Sant medan ordet läses upp. */
  speaking = false;
  card: ChoiceCard = itemCard();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Räknas upp vid varje steg, så att en gammal väntan inte flyttar fram. */
  private step = 0;
  private swiped: Response | null = null;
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
      this.card = startCard();
    } else {
      this.play();
    }
  }

  ngOnDestroy(): void {
    this.clear();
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

  get voiceNote(): string | null {
    if (this.voice.lastError !== null) {
      return `${this.voice.lastError} Webbläsarens röst läser i stället.`;
    }
    return this.voice.mode === 'none' ? 'Den här webbläsaren kan inte läsa upp ord.' : null;
  }

  /** Läser upp ordet som står på tur och väntar sedan på svaret. */
  private async play(): Promise<void> {
    const word = this.current;
    if (word === null) {
      this.finish();
      return;
    }
    this.clear();
    const step = ++this.step;
    this.phase = 'listen';
    this.speaking = true;
    this.changes.markForCheck();
    await this.voice.say(word.en, this.again ? 1 : 0);
    if (step !== this.step) {
      return;
    }
    this.speaking = false;
    this.changes.markForCheck();
    if (!this.paused) {
      this.timer = setTimeout(() => this.reveal(), THINK_MS);
    }
  }

  reveal(): void {
    if (this.phase !== 'listen') {
      return;
    }
    this.clear();
    const step = ++this.step;
    this.phase = 'shown';
    this.changes.markForCheck();
    if (!this.paused) {
      this.timer = setTimeout(() => {
        if (step === this.step) {
          this.next();
        }
      }, SHOW_MS);
    }
  }

  next(): void {
    this.clear();
    this.voice.stop();
    this.at++;
    if (this.at >= this.total) {
      this.finish();
      return;
    }
    this.card = itemCard();
    void this.play();
  }

  /** Ett tryck på kortet: väck ljudet, visa svaret, eller gå vidare. */
  onTap(): void {
    if (this.phase === 'asleep') {
      this.voice.wake();
      this.card = itemCard();
      void this.play();
    } else if (this.phase === 'listen') {
      this.reveal();
    } else if (this.phase === 'shown') {
      this.next();
    } else {
      this.leave();
    }
  }

  onSwipe(answer: SwipeAnswer): void {
    this.swiped = answer.response;
  }

  /** Kortet har lämnat bordet: nu händer det svepet betydde. */
  onLanded(): void {
    const swiped = this.swiped;
    this.swiped = null;
    if (this.phase === 'done') {
      if (swiped === 'affirm') {
        this.leave();
      } else if (swiped === 'deny') {
        this.restart();
      }
    } else if (swiped === 'affirm') {
      this.next();
    }
  }

  /** Spelar ordet igen. Väntan börjar om efteråt. */
  replay(): void {
    if (this.phase === 'asleep' || this.phase === 'done') {
      this.onTap();
      return;
    }
    this.voice.wake();
    this.tracker.log('listen.replay', { word: this.current?.en ?? null });
    const shown = this.phase === 'shown';
    void this.play().then(() => {
      if (shown && this.phase === 'listen') {
        this.reveal();
      }
    });
  }

  togglePause(): void {
    this.paused = !this.paused;
    if (this.paused) {
      this.clear();
    } else if (this.phase === 'listen' && !this.speaking) {
      this.timer = setTimeout(() => this.reveal(), THINK_MS / 2);
    } else if (this.phase === 'shown') {
      this.timer = setTimeout(() => this.next(), SHOW_MS / 2);
    }
  }

  restart(): void {
    this.tracker.log('listen.again', {});
    this.order = listenOrder(this.words);
    this.at = 0;
    this.began = Date.now();
    this.card = itemCard();
    void this.play();
  }

  leave(): void {
    if (this.phase !== 'done') {
      this.tracker.log('listen.leave', { at: this.at, of: this.total, ms: Date.now() - this.began });
    }
    this.exited.emit();
  }

  private finish(): void {
    this.clear();
    this.phase = 'done';
    this.card = doneCard();
    this.tracker.log('listen.done', { of: this.total, ms: Date.now() - this.began });
    this.changes.markForCheck();
  }

  private clear(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

function itemCard(): ChoiceCard {
  return { kind: 'choice', label: 'Lyssna på ordet. Tryck för att se det på svenska.', affirm: 'Nästa', deny: null, unsure: null };
}

function startCard(): ChoiceCard {
  return { kind: 'choice', label: 'Tryck för att börja lyssna.', affirm: null, deny: null, unsure: null };
}

function doneCard(): ChoiceCard {
  return { kind: 'choice', label: 'Ljudlistan är klar.', affirm: 'Hem', deny: 'Igen', unsure: null, face: 'mint' };
}
