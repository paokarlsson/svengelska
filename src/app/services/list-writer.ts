/**
 * Appen skriver en lista: ett önskemål in, ett block glosor ut.
 *
 * Vad som frågas efter och vad som godtas ligger i `words/generated-list.ts`,
 * där det går att pröva utan en modell. Själva anropet ligger i
 * `claude-call.ts`, som laddas först här — det är det enda stället i appen som
 * talar med Anthropic, och det enda där nyckeln lämnar webbläsaren.
 */
import { Injectable, inject } from '@angular/core';
import { saysSomething } from '../intro/profile';
import { skillOf } from '../intro/skill';
import { blockFromReply, listRequestText } from '../words/generated-list';
import { DIRECTIONS, WordBlock } from '../words/word-catalog';
import { describePractice } from '../words/practice-summary';
import { BANK, Bank, pickList } from '../offline/offline-bank';
import { TrainingEngine } from '../training/training-engine';
import { CHANNELS, Channel } from './progress-store';
import { WordLibrary } from '../words/word-library';
import { Ai } from './ai';
import { ApiKeyStore } from './api-key-store';
import { ListWriteError } from './list-write-error';
import { ProfileStore } from './profile-store';

@Injectable({ providedIn: 'root' })
export class ListWriter {
  private readonly keys = inject(ApiKeyStore);
  private readonly ai = inject(Ai);
  private readonly library = inject(WordLibrary);
  private readonly profiles = inject(ProfileStore);
  private readonly engine = inject(TrainingEngine);

  /**
   * Frågan till Claude: nyckel och önskemål in, det tolkade svaret ut.
   *
   * Ett fält för att ett test ska kunna peka om det, av samma skäl som
   * `useRepository()` i motorn. Importen är dynamisk med flit — se
   * `claude-call.ts`.
   */
  ask: (apiKey: string, request: string) => Promise<unknown> = (apiKey, request) =>
    this.ai.ask(apiKey, request, 'list');

  /** Banken med det Claude skrivit tidigare. Ett fält, så att ett test kan byta den. */
  bank: Bank = BANK;

  /** Varifrån den senaste listan kom: skriven nu, eller ur banken. */
  lastSource: 'ai' | 'bank' = 'ai';

  /** Om det går att få en lista utan nyckel: banken har något, och det finns att välja efter. */
  get offline(): boolean {
    return this.bank.lists.length > 0;
  }

  /**
   * En lista ur banken, för den som inte har någon nyckel.
   *
   * Utan önskemål väljer banken efter profilen. Med ett önskemål tas bara en
   * lista vars namn har något med det att göra — en lista om något annat än
   * det som önskades vore värre än att säga att det inte går.
   */
  private fromBank(wish: string): WordBlock {
    const picked = pickList(this.bank, this.profiles.profile, {
      names: this.library.ownNames,
      words: this.library.words,
    }, wish);
    if (picked === null) {
      throw new ListWriteError('no-key');
    }
    const block = blockFromReply({ name: picked.name, words: picked.words }, this.library.takenIds);
    if (block === null) {
      throw new ListWriteError('no-key');
    }
    this.lastSource = 'bank';
    return picked.level === null ? block : { ...block, level: picked.level };
  }

  /** Frågan som den skickas, för loggen. */
  request(wish: string): string {
    return listRequestText(wish, {
      known: this.library.words,
      discarded: this.library.discarded,
      profile: this.profiles.profile,
      lists: this.library.ownNames,
      practice: this.practice(),
    });
  }

  /** Hur övningen gått, åt båda hållen för varje glosa appen har. */
  private practice(): string | null {
    const words = this.library.words.flatMap((pair) =>
      DIRECTIONS.map((direction) => ({ pair, direction, stat: this.engine.statFor({ pair, direction }) })),
    );
    const floors = Object.fromEntries(
      CHANNELS.map((channel) => [channel, this.engine.baselineFor(channel)]),
    ) as Record<Channel, number>;
    return describePractice(words, floors);
  }

  /**
   * Skriver en lista. Sparar ingenting — den som bad om listan ska få se den
   * innan den hamnar bland de andra.
   *
   * Önskemålet får vara tomt för den som gjort startrundan: då väljer modellen
   * temat efter profilen. Utan både önskemål och profil finns inget att gå på,
   * och då är det bättre att säga det än att fråga efter «något».
   */
  async write(wish: string): Promise<WordBlock> {
    const key = this.keys.key;
    if (key === null) {
      return this.fromBank(wish);
    }
    this.lastSource = 'ai';
    const profile = this.profiles.profile;
    if (wish.trim().length === 0 && (profile === null || !saysSomething(profile))) {
      throw new ListWriteError('no-wish');
    }

    const reply = await this.ask(key, this.request(wish));
    const block = blockFromReply(reply, this.library.takenIds);
    if (block === null) {
      throw new ListWriteError('unreadable');
    }
    // Nivån listan skrevs för följer med, så att första varvet på den kan
    // säga om den låg rätt. Se `intro/skill.ts`.
    const aim = profile === null ? null : skillOf(profile);
    return aim === null ? block : { ...block, level: aim };
  }
}
