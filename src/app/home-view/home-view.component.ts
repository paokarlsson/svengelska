/**
 * Startsidan: listorna som en bunt kort.
 *
 * Ett tryck på kortet kör listan. Vänster och höger bläddrar, åt var sitt håll.
 * Ner låter appen skriva en ny. Raden under kortet säger samma sak och går att
 * trycka på.
 *
 * Så var det inte från början. Först hette höger «kör» och vänster «nästa
 * lista», eftersom höger är «ja» på ett gloskort. Loggen från första besöket
 * visade vad det kostade: vänster är «nästa» för den som bläddrar, och höger är
 * då «tillbaka» — så den som ville tillbaka till sin lista startade ett varv i
 * fel lista, och den som ville starta tryckte på kortet, fyra gånger, utan att
 * något hände. Ett kort man bläddrar bland ska bläddras åt båda hållen, och ett
 * kort man vill in i trycker man på.
 *
 * Två saker går inte att svepa, och de ligger därför under kortet i stället
 * för på det: fältet där man skriver ett önskemål, och inställningarna. Ett textfält är ingen gest.
 *
 * Listan är källan till *nya* ord och ingen avgränsning av övningen:
 * repetitionen tar allt som setts, oavsett vilken lista det står i. Vilka ord
 * varvet innehåller är planens sak och ingen människas.
 *
 * Listorna kommer från två håll. Några följde med bygget; resten skriver appen
 * själv med Claude, efter ett önskemål eller efter det startrundan sa. Det går
 * via appens server, som håller nyckeln (`services/backend.ts`). Ingen behöver
 * lägga in någon nyckel.
 */
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { ApiKeyStore } from '../services/api-key-store';
import { buildExport, exportText } from '../services/data-export';
import { ListWriteError, WriteFailure } from '../services/list-write-error';
import { ListWriter } from '../services/list-writer';
import { ProfileStore } from '../services/profile-store';
import { BreakDeck } from '../services/break-deck';
import { HookStore } from '../services/hook-store';
import { ListRefill } from '../services/list-refill';
import { Subscription } from 'rxjs';
import { tooEasy } from '../intro/skill';
import { LogStats, Tracker } from '../services/tracker';
import { MAX_NEW_PER_DAY } from '../services/progress-store';
import {
  ChoiceCard,
  SwipeAnswer,
  SwipeViewComponent,
} from '../swipe-view/swipe-view.component';
import { TrainingEngine } from '../training/training-engine';
import { Response, masteryIn } from '../training/word-state';
import { DeckEntry, SeenOf, withListening } from '../words/listening';
import { Voice, VoiceError, VoiceSlot } from '../services/voice';
import { WordBlock, WordPair } from '../words/word-catalog';
import { WordLibrary } from '../words/word-library';

/** En lista som den ser ut på startsidan. */
interface BlockCard {
  block: WordBlock;
  mastered: number;
  /** Ord som svarats rätt åt båda hållen minst en gång. Sitter-orden ingår. */
  practiced: number;
  started: boolean;
  /** Om listan kommit till här. Bara sådana går att ta bort. */
  own: boolean;
}

/** Så långt sidan ska vara rullad för att ett drag nedåt ska räknas som rullning. */
const SCROLLED_PX = 40;

/**
 * Vad den som väntade på en lista får veta när det inte blev någon.
 *
 * Varje rad säger vad som går att göra åt saken. Ett fel som bara säger att
 * något gick fel lämnar ett barn och en förälder med en knapp som inte funkar.
 */
const FAILURE_TEXT: Record<WriteFailure, string> = {
  'no-key': 'Appens server är avstängd, så nya listor går inte att skriva just nu.',
  'no-wish': 'Skriv vad du vill öva på.',
  'bad-key': 'Anthropic släppte inte in appens server. Försök igen senare.',
  busy: 'Anthropic är upptaget just nu. Försök igen om en stund.',
  spent:
    'Appens dagsbudget för Claude är slut. Den öppnar igen vid midnatt (UTC).',
  offline: 'Det gick inte att nå Anthropic. Kontrollera uppkopplingen.',
  refused: 'Det önskemålet gick inte att göra en lista av. Pröva ett annat.',
  unreadable: 'Svaret gick inte att göra en lista av. Försök igen.',
  failed: 'Det gick inte att skriva listan.',
};

@Component({
  selector: 'app-home-view',
  templateUrl: 'home-view.component.html',
  styleUrl: 'home-view.component.scss',
  imports: [SwipeViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeViewComponent implements OnInit, OnDestroy {
  /**
   * Om «Ny lista» ska stå utfälld från början.
   *
   * Sant för den som just gjort startrundan: appen vet nu vad hen tycker om,
   * och nästa steg är att göra något av det.
   */
  @Input() offerList = false;

  @Output() readonly chosen = new EventEmitter<WordBlock>();
  /** Spela en ljudlista. */
  @Output() readonly listened = new EventEmitter<readonly WordPair[]>();
  @Output() readonly mapped = new EventEmitter<WordBlock>();
  /** Gör startrundan — första gången, eller om igen. */
  @Output() readonly intro = new EventEmitter<void>();
  /** Allt är nollställt. Appen börjar om med startrundan. */
  @Output() readonly restarted = new EventEmitter<void>();

  private readonly engine = inject(TrainingEngine);
  private readonly library = inject(WordLibrary);
  private readonly keys = inject(ApiKeyStore);
  private readonly writer = inject(ListWriter);
  private readonly profiles = inject(ProfileStore);
  private readonly tracker = inject(Tracker);
  private readonly changes = inject(ChangeDetectorRef);
  private readonly breaks = inject(BreakDeck);
  private readonly hooks = inject(HookStore);
  private readonly refill = inject(ListRefill);
  private refilled: Subscription | null = null;
  private refillFailures: Subscription | null = null;
  private readonly voice = inject(Voice);

  askingReset = false;
  /** Om inställningspanelen är öppen. */
  settingsOpen = false;
  /** Om panelen för en ny lista är öppen. */
  makerOpen = false;
  /** Sant medan appen väntar på en lista. */
  writing = false;
  /** Varför det inte blev någon lista, eller `null`. */
  writeError: string | null = null;
  /** Sant när sidan lämnats. Då startar en färdig lista inget varv. */
  private gone = false;

  readonly maxNewPerDay = MAX_NEW_PER_DAY;

  /**
   * Exporten, när den inte gick att kopiera.
   *
   * Urklipp kräver en säker sida och ett ja från webbläsaren, och får appen
   * inget av dem ska texten ändå gå att komma åt: då visas den i ett fält att
   * markera för hand.
   */
  exported: string | null = null;
  /** Vad som senast hamnade i urklipp, för beskedet bredvid knappen. */
  copied: 'data' | 'log' | null = null;
  /**
   * Loggens storlek, som den var när inställningarna öppnades.
   *
   * Ett fält och ingen getter: att räkna den är att serialisera hela loggen,
   * och det ska inte ske vid varje ändringsdetektering.
   */
  logStats: LogStats = { sessions: 0, events: 0, chars: 0 };

  /** Listan användaren bläddrat fram till, om någon. */
  private pickedId: string | null = null;

  /**
   * Bunten: listorna, med en ljudlista efter var fjärde. Se `words/listening.ts`.
   *
   * Ett fält och ingen getter, av samma skäl som `deck`: ljudlistans ord ska
   * inte bytas under fingret. Räknas om i `deal()`.
   */
  entries: DeckEntry[] = [];

  /**
   * Kortet som ligger framme.
   *
   * Ett fält och ingen getter: ett nytt objekt vid varje ändringsdetektering
   * räknas som ett nytt kort och nollställer det under fingret. Ett nytt läggs
   * fram med `deal()`, och bara då.
   */
  deck: ChoiceCard = this.cardFor(null);
  /** Hållet kortet sveptes åt. Verkställs när kortet lämnat bordet. */
  private swiped: Response | null = null;

  /**
   * Panelen för en ny lista, när den finns.
   *
   * En sättare och inte ett fält: panelen ritas först efter att `makerOpen`
   * blivit sann, och det är i den stunden den ska rullas fram.
   */
  @ViewChild('maker') set makerPanel(panel: ElementRef<HTMLElement> | undefined) {
    if (panel !== undefined && this.revealMaker) {
      this.revealMaker = false;
      // Panelen ligger under kortet, och på en telefon är det under kanten.
      // Loggen visade «Ny lista» svepas två gånger i rad av någon som inte såg
      // att den första redan hade öppnat den.
      panel.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
  private revealMaker = false;

  ngOnInit(): void {
    this.makerOpen = this.offerList;
    this.revealMaker = this.offerList;
    this.deal();
    // Startrundan är klar och servern finns: då är det startrundans svar som
    // väljer de första orden, utan att någon behöver trycka på något.
    // Utan server väljer banken i stället, om den har något.
    if (this.offerList && this.hasProfile && (this.hasKey || this.offline)) {
      void this.surprise();
    }
    // En lista som skrivits i bakgrunden läggs fram när den kommer, och
    // fattas det listor på rätt nivå börjar nästa skrivas nu.
    this.refilled = this.refill.added.subscribe(() => {
      if (!this.gone) {
        this.deal();
        this.changes.markForCheck();
      }
    });
    this.refillFailures = this.refill.failures.subscribe(() => {
      if (!this.gone) {
        this.changes.markForCheck();
      }
    });
    this.refill.topUp(this.writing);
  }

  /** Om det inte gick att skriva listor i bakgrunden. */
  get refillFailed(): boolean {
    return this.refill.failed && this.refill.missing() > 0;
  }

  retryRefill(): void {
    this.tracker.log('list.fill.retry', {});
    this.refill.retry();
  }

  /** Om listor på rätt nivå skrivs i bakgrunden just nu. */
  get refilling(): boolean {
    return this.refill.busy;
  }

  ngOnDestroy(): void {
    this.gone = true;
    this.refilled?.unsubscribe();
    this.refillFailures?.unsubscribe();
  }

  /** Öppnar panelen för en ny lista och rullar fram den. */
  private openMaker(): void {
    if (this.makerOpen) {
      // Redan öppen: sättaren körs inte igen, så rulla dit för hand.
      document.querySelector('.maker')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    this.revealMaker = true;
    this.makerOpen = true;
  }

  /** Lägger fram kortet för listan som är aktuell nu. */
  private deal(): void {
    const seenOf: SeenOf = (word) => {
      const stat = this.engine.statFor(word);
      return { attempts: stat.attempts, mastery: masteryIn(stat), lastSeen: stat.lastSeen };
    };
    this.entries = withListening(
      this.blocks,
      (block) => this.library.playable(block),
      this.library.words,
      seenOf,
    );
    this.deck = this.cardFor(this.entry);
  }

  private cardFor(entry: DeckEntry | null): ChoiceCard {
    // Med en enda lista finns inget att bläddra till.
    const several = this.entries.length > 1;
    return {
      kind: 'choice',
      label:
        entry === null
          ? 'Ingen lista'
          : entry.kind === 'listen'
            ? `Ljudlista med ${entry.words.length} ord. Tryck för att lyssna.`
            : `Listan ${entry.block.name}. Tryck för att köra.`,
      // Höger är framåt, som i varvet där höger är «sant»: ett drag åt höger
      // tar fram nästa lista, åt vänster den förra.
      affirm: several ? 'Nästa' : null,
      deny: several ? 'Förra' : null,
      unsure: 'Ny lista',
      paging: true,
    };
  }

  onSwipe(answer: SwipeAnswer): void {
    this.swiped = answer.response;
  }

  /**
   * Kortet har lämnat bordet: nu händer det hållet betydde.
   *
   * Här och inte i `onSwipe()`, så att kortet hinner fara iväg innan sidan
   * byts under det.
   */
  onLanded(): void {
    const swiped = this.swiped;
    this.swiped = null;
    if (swiped === 'affirm') {
      this.browse(1);
    } else if (swiped === 'deny') {
      this.browse(-1);
    } else if (swiped === 'unsure') {
      this.pulledDown();
    }
  }

  /**
   * Kortet drogs nedåt.
   *
   * Det betyder «ny lista» — utom när sidan är rullad. Kortet tar hela fingret
   * för att kunna svepas, så sidan går inte att rulla med fingret på det, och
   * ett drag nedåt är då den som försöker rulla tillbaka upp. Loggen visade
   * just det: ett snabbt drag efter att inställningarna lästs, som öppnade en
   * panel ingen bett om. Är sidan rullad får draget därför det det ville.
   */
  private pulledDown(): void {
    if (window.scrollY > SCROLLED_PX) {
      this.tracker.log('scrollup', { from: Math.round(window.scrollY) });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      this.openMaker();
    }
    this.deal();
  }

  /** Bläddrar ett steg i bunten, runt åt båda hållen. */
  private browse(step: 1 | -1): void {
    const entries = this.entries;
    const at = entries.findIndex((entry) => entry.id === this.entry?.id);
    this.pickedId = entries[(at + step + entries.length) % entries.length]?.id ?? null;
    this.deal();
  }

  /** Var i bunten kortet ligger, räknat från ett. */
  get position(): number {
    return this.entries.findIndex((entry) => entry.id === this.entry?.id) + 1;
  }

  get count(): number {
    return this.entries.length;
  }

  /** De egna listorna, för den som vill ta bort en. */
  get ownLists(): readonly WordBlock[] {
    return this.library.blocks.filter((block) => this.library.isOwn(block.id));
  }

  /**
   * Listan sidan öppnar i: den man övade sist.
   *
   * Finns den inte — första besöket, eller en lista som tagits bort — blir det
   * den sista, alltså den som senast kom till.
   */
  get list(): WordBlock | null {
    const entry = this.entry;
    return entry?.kind === 'list' ? entry.block : null;
  }

  /**
   * Kortet som ligger framme: det man bläddrat till, annars listan man övade
   * sist, annars den senaste.
   */
  get entry(): DeckEntry | null {
    const byId = (id: string | null) => this.entries.find((entry) => entry.id === id) ?? null;
    return (
      byId(this.pickedId) ??
      byId(this.engine.activeBlockId) ??
      // Annars den första listan som inte påbörjats, så att den som är ny
      // börjar på «Lista 1» och inte på den sista. Är alla påbörjade, den senaste.
      this.entries.find((entry) => entry.kind === 'list' && !this.isStarted(entry.block)) ??
      [...this.entries].reverse().find((entry) => entry.kind === 'list') ??
      null
    );
  }

  /** Ljudlistan som ligger framme, eller `null`. */
  get listening(): readonly WordPair[] | null {
    const entry = this.entry;
    return entry?.kind === 'listen' ? entry.words : null;
  }

  /** Listorna med sitt läge. Räknas om vid varje ändringsdetektering. */
  get cards(): BlockCard[] {
    return this.blocks.map((block) => ({
      block,
      own: this.library.isOwn(block.id),
      mastered: this.engine.masteredCount(block.words),
      practiced: this.practicedCount(block),
      started: this.isStarted(block),
    }));
  }

  /** Om något ord i listan har övats, åt något håll. */
  private isStarted(block: WordBlock): boolean {
    return block.words.some((pair) =>
      (['en', 'sv'] as const).some((direction) => this.engine.stateFor({ pair, direction }) !== 'UNSEEN'),
    );
  }

  /** Ord i listan som besvarats rätt minst en gång åt båda hållen, men inte sitter än. */
  private practicedCount(block: WordBlock): number {
    return block.words.filter((pair) =>
      (['en', 'sv'] as const).every((direction) => this.engine.statFor({ pair, direction }).correct > 0),
    ).length;
  }

  get card(): BlockCard | null {
    const list = this.list;
    return list === null ? null : (this.cards.find((item) => item.block.id === list.id) ?? null);
  }

  /** Om dagsbudgeten gäller. Av tills vidare; då syns den inte heller. */
  get limited(): boolean {
    return this.engine.limitNewWords;
  }

  get newWordsPerDay(): number {
    return this.engine.settings.newWordsPerDay;
  }

  /** Hur många nya ord dagen har kvar. Härlett, aldrig bokfört. */
  get newWordsLeft(): number {
    return this.engine.newWordsLeft(this.library.words);
  }

  get hasPractice(): boolean {
    return this.engine.hasPractice;
  }

  get hasBlocks(): boolean {
    return this.blocks.length > 0;
  }

  /**
   * Listorna i bunten: alla utom de inbyggda som är för lätta när det finns en
   * nyckel som kan skriva bättre. Se `services/list-refill.ts`.
   */
  get blocks(): readonly WordBlock[] {
    return this.refill.shown();
  }

  percentPracticed(card: BlockCard): number {
    return Math.round((card.practiced / card.block.words.length) * 100);
  }

  percent(card: BlockCard): number {
    return Math.round((card.mastered / card.block.words.length) * 100);
  }

  setNewWordsPerDay(value: string): void {
    this.engine.setNewWordsPerDay(Number.parseInt(value, 10));
    this.tracker.log('setting', { newWordsPerDay: this.newWordsPerDay });
  }

  toggleSettings(): void {
    this.settingsOpen = !this.settingsOpen;
    if (this.settingsOpen) {
      // Kontots röster, så att det går att byta. Tyst om de inte går att läsa.
      if (this.voice.mode === 'eleven' && this.voice.voices.length === 0) {
        void this.voice.refresh().then(() => this.changes.markForCheck(), () => undefined);
      }
      this.logStats = this.tracker.stats();
      void this.countClips();
    }
  }

  /** Ljudklipp som ligger i webbläsaren, när inställningarna öppnades. `null` innan de räknats. */
  localClips: number | null = null;
  /** Hur uppskickningen går: medan den pågår, och vad den gav. */
  uploadStatus: string | null = null;
  uploading = false;

  private async countClips(): Promise<void> {
    this.localClips = await this.voice.localClips();
    this.changes.markForCheck();
  }

  /**
   * Skickar ljudklippen i webbläsaren till appens server, så att de ligger där
   * åt alla och inte behöver läsas in igen. Det som redan finns där rörs inte.
   */
  async uploadClips(): Promise<void> {
    if (this.uploading) {
      return;
    }
    this.uploading = true;
    this.uploadStatus = 'Skickar …';
    this.tracker.log('tap', { on: 'upload-clips' });
    try {
      const result = await this.voice.upload((done, total) => {
        this.uploadStatus = `Skickar … ${done} av ${total}`;
        this.changes.markForCheck();
      });
      this.tracker.log('upload', { ...result });
      this.uploadStatus =
        `Klart: ${result.sent} nya på servern, ${result.kept} fanns redan där.` +
        (result.failed > 0 ? ` ${result.failed} kom inte fram — försök igen senare.` : '');
    } catch (error) {
      this.uploadStatus = error instanceof VoiceError ? error.message : 'Det gick inte att skicka ljudet.';
    } finally {
      this.uploading = false;
      this.changes.markForCheck();
    }
  }

  thousands(count: number): string {
    return count.toLocaleString('sv-SE');
  }

  /** Om loggen är på. Se `tracker.ts` för vad den sparar och inte sparar. */
  get tracking(): boolean {
    return this.tracker.enabled;
  }

  setTracking(on: boolean): void {
    this.tracker.enabled = on;
    this.logStats = this.tracker.stats();
  }

  /** Loggens storlek i kilobyte, avrundat uppåt så att «0 kB» betyder tom. */
  get logKb(): number {
    return Math.ceil(this.logStats.chars / 1000);
  }

  /** Kopierar hela loggen. Den kan vara stor — filen är ofta ett bättre val. */
  async copyLog(): Promise<void> {
    await this.copy(JSON.stringify(this.tracker.export()), 'log');
  }

  /**
   * Sparar data och logg i en fil.
   *
   * En fil och inte två: den som ska analysera behöver båda, och loggens
   * händelser pekar på ord vars läge står i datat. En fil går också att bifoga
   * där en inklistrad text hade varit för lång.
   */
  saveFile(): void {
    const now = Date.now();
    const content = JSON.stringify({
      data: buildExport(this.exportSources(now)),
      log: this.tracker.export(now),
    });
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `svengelska-${new Date(now).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
    this.tracker.log('export', { what: 'file', chars: content.length });
  }

  clearLog(): void {
    this.tracker.clear();
    this.logStats = this.tracker.stats();
  }

  start(): void {
    const words = this.listening;
    if (words !== null) {
      // Ljudet väcks i trycket: efter sidbytet är det för sent på en telefon.
      this.voice.wake();
      this.tracker.log('tap', { on: 'listen', words: words.length });
      this.listened.emit(words);
      return;
    }
    const list = this.list;
    if (list !== null) {
      this.chosen.emit(list);
    }
  }

  /** Om appen kan skriva med Claude, via sin server. */
  get hasKey(): boolean {
    return this.keys.hasKey;
  }

  /** Om ljudlistorna läses av ElevenLabs via appens server. */
  get voiceViaBackend(): boolean {
    return this.voice.viaBackend;
  }

  get voices() {
    return this.voice.voices;
  }

  /** Rösterna i ljudlistorna: första gången ordet hörs, och andra. */
  get voiceIds(): [string, string] {
    return [this.voice.voiceFor(0), this.voice.voiceFor(1)];
  }

  voiceError: string | null = null;

  setVoice(slot: VoiceSlot, id: string): void {
    this.voice.setVoice(slot, id);
    this.tracker.log('setting', { voice: 'choice', slot });
    this.tryVoice(slot);
  }

  /** Läser upp ett ord, så att det går att höra hur det låter. */
  tryVoice(slot: VoiceSlot = 0): void {
    this.voice.wake();
    void this.voice.say('Good morning', slot).then(() => {
      this.voiceError = this.voice.lastError;
      this.changes.markForCheck();
    });
  }

  /** Om det går att få en lista utan nyckel, ur banken. */
  get offline(): boolean {
    return this.writer.offline;
  }

  /**
   * Om listan på bordet ligger långt under nivån startrundan och varven visat.
   * Då säger startsidan det, och erbjuder en väg till en lista som passar.
   */
  get tooEasy(): boolean {
    const list = this.list;
    return !this.writing && list !== null && tooEasy(this.profiles.profile, this.library.aimOf(list));
  }

  /** Om startrundan är gjord. Då kan appen välja tema själv. */
  get hasProfile(): boolean {
    return this.profiles.hasProfile;
  }

  /** Låter appen välja temat, efter det startrundan sa. */
  surprise(): Promise<void> {
    return this.write('');
  }

  /**
   * Ber appen skriva en lista, sparar den och kör den.
   *
   * Orden visas inte först. Så var det förut — ett utkast att läsa och behålla
   * — men valet av ord är appens sak och ska ligga under ytan, precis som
   * repetitionsplanen. Den som vill se dem efteråt har kartan.
   *
   * Listan sparas även om sidan lämnats medan den skrevs. Loggen visade en
   * lista som kom fram arton sekunder efter att panelen stängts, mitt i ett
   * varv, och försvann: anropet var betalt och ingen fick se resultatet. Nu
   * hamnar den först i bunten, och är sidan kvar sätter den igång direkt.
   *
   * Ett tomt önskemål är tillåtet: för den som gjort startrundan betyder det
   * «välj åt mig», och för den som inte gjort det säger motorn ifrån.
   */
  async write(wish: string): Promise<void> {
    if (this.writing) {
      return;
    }
    this.writing = true;
    this.writeError = null;
    // Panelen stängs: väntan syns på bordet, där kortet brukar ligga, och
    // panelens knappar har inget att göra förrän listan finns.
    this.makerOpen = false;
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
    const began = Date.now();
    // Önskemålet loggas — det är vad någon bad om, och det behövs för att
    // förstå vad som kom tillbaka. Nyckeln står i ett annat fält och loggas aldrig.
    this.tracker.log('list.ask', {
      wish: wish.trim().slice(0, 400),
      auto: wish.trim() === '',
      // Hela frågan och hela svaret står i `ai.ask` och `ai.got`.
    });
    try {
      const block = await this.writer.write(wish);
      this.tracker.log('list.got', {
        ms: Date.now() - began,
        // `ai` om Claude skrev den nu, `bank` om den togs ur det Claude skrivit förut.
        source: this.writer.lastSource,
        level: block.level ?? null,
        name: block.name,
        words: block.words.map((pair) => `${pair.en}=${pair.sv}`),
      });
      this.library.add(block);
      this.tracker.log('list.keep', { id: block.id, started: !this.gone });
      if (this.gone) {
        // Nästa besök på startsidan öppnar på den nya listan.
        this.engine.setActiveBlock(block.id);
      } else {
        this.pickedId = block.id;
        this.makerOpen = false;
        this.deal();
        this.chosen.emit(block);
      }
    } catch (error) {
      this.writeError = failureText(error);
      // Felet står i panelen, så den öppnas igen.
      this.makerOpen = true;
      this.tracker.log('list.failed', {
        ms: Date.now() - began,
        why: error instanceof ListWriteError ? error.reason : 'failed',
      });
    } finally {
      this.writing = false;
      this.refill.topUp();
      // Ett `await` ligger emellan, så Angular har redan kört sin kontroll.
      this.changes.markForCheck();
    }
  }

  /** Tar bort en egen lista. Framstegen ligger kvar — de följer ordet. */
  remove(block: WordBlock): void {
    this.library.remove(block.id);
    if (this.pickedId === block.id) {
      this.pickedId = null;
    }
    this.deal();
  }

  /**
   * Kopierar allt appen vet — utom nyckeln — som en text att klistra in för
   * analys. Vad som följer med avgör `data-export.ts`.
   */
  async exportData(): Promise<void> {
    await this.copy(exportText(this.exportSources(Date.now())), 'data');
  }

  private exportSources(now: number) {
    return {
      document: this.engine.snapshot,
      profile: this.profiles.profile,
      blocks: this.library.blocks,
      isOwn: (id: string) => this.library.isOwn(id),
      now,
    };
  }

  /** Lägger texten i urklipp, eller i ett fält att markera om det inte går. */
  private async copy(text: string, what: 'data' | 'log'): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copied = what;
      this.exported = null;
    } catch {
      this.copied = null;
      this.exported = text;
    }
    this.tracker.log('export', { what, chars: text.length });
    this.changes.markForCheck();
  }

  /**
   * Börjar om från början: framstegen, profilen och de egna listorna.
   *
   * Nyckeln får ligga kvar — den är inte en del av vad appen vet om någon,
   * utan vad som låter den skriva listor, och att klistra in den igen är det
   * jobbigaste steget av alla. Loggen får också ligga kvar: den är till för
   * den som utvecklar appen, och omstarten är något den ska kunna se.
   *
   * Här fanns förut bara «Nollställ framstegen». Loggen visade den följas av
   * «Gör om startfrågorna», medan profilen, listan om mjöl och deg och
   * följdfrågornas svar låg kvar från förra gången.
   */
  async reset(): Promise<void> {
    this.tracker.log('reset', {});
    await this.engine.reset();
    this.profiles.clear();
    this.library.clearOwn();
    this.library.clearDiscarded();
    this.breaks.forget();
    this.hooks.clear();
    this.refill.reset();
    this.pickedId = null;
    this.askingReset = false;
    this.restarted.emit();
    // Ett `await` ligger emellan, så Angular har redan kört sin kontroll.
    this.changes.markForCheck();
  }
}

function failureText(error: unknown): string {
  if (!(error instanceof ListWriteError)) {
    return FAILURE_TEXT.failed;
  }
  const text = FAILURE_TEXT[error.reason];
  // Anthropics eget besked säger ofta precis vad som är fel — slut på krediter,
  // en modell kontot saknar — och det är bra att kunna läsa.
  return error.detail === null ? text : `${text} Anthropic svarade: ${error.detail}`;
}
