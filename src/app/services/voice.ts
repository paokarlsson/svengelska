/**
 * Rösten: engelskan uppläst, för ljudlistorna.
 *
 * Två vägar, den bästa först. ElevenLabs läser orden med en riktig röst, och
 * varje ord läses in en gång — klippet sparas i webbläsaren och spelas
 * därifrån nästa gång. Går ElevenLabs inte att nå läser webbläsarens egen
 * röst, som finns nästan överallt men låter som den gör.
 *
 * Till ElevenLabs går det också två vägar. Utan egen nyckel går anropen via
 * appens server, som håller nyckeln och sparar varje inläst ord åt alla
 * (`backend.ts`). Med en egen nyckel går de direkt till ElevenLabs.
 *
 * Den egna nyckeln ligger som Anthropic-nyckeln: under en egen post i
 * `localStorage`, utanför framstegsdokumentet, och följer aldrig med en export.
 * Den lämnar webbläsaren på ett enda ställe — anropen till ElevenLabs här nedan.
 *
 * Uppspelningen går genom Web Audio och inte genom ett `<audio>`: en telefon
 * spelar bara ljud som en tumme satt igång, och ett `AudioContext` som väckts
 * av ett tryck förblir vaket. Ett nytt `Audio()` efter en nätverksväntan gör
 * det inte. Se `wake()`.
 */
import { Injectable } from '@angular/core';
import { cleanKey } from './api-key-store';
import { BACKEND_URL, BUDGET_ERROR, VOICE_URL } from './backend';

export const VOICE_KEY = 'svengelska-voice';

const API = 'https://api.elevenlabs.io';
/** MP3 i 64 kbit/s. Ett ord är några kilobyte. */
const FORMAT = 'mp3_44100_64';
/** Läser engelska bra, och är ElevenLabs eget förstahandsval. */
export const DEFAULT_MODEL = 'eleven_multilingual_v2';
/**
 * Rösten när kontots lista inte går att läsa. George, en av ElevenLabs
 * förinställda röster, som alla konton har.
 */
export const FALLBACK_VOICE = 'JBFqnCBsd6RMkjVDRZzb';
/**
 * Rösterna som väljs om de finns på kontot: Brady J läser ordet första
 * gången, Sia andra. ElevenLabs listar bara röster som lagts till under «My
 * Voices», så en röst ur biblioteket behöver läggas till där först.
 */
export const PREFERRED: readonly [RegExp, RegExp] = [/\bbrady\b/i, /\bsia\b/i];
/** Reserven när de förvalda saknas: tydliga, brittiska. */
const SPARE = [/\balice\b/i, /\bgeorge\b/i, /\blily\b/i, /\bsarah\b/i];

/** Vilken av de två rösterna: den första gången ett ord hörs, eller andra. */
export type VoiceSlot = 0 | 1;

const DB_NAME = 'svengelska-voice';
const CLIPS = 'clips';
/** Så många ord som läses in samtidigt i förväg. */
const PARALLEL = 2;

export interface VoiceOption {
  id: string;
  name: string;
}

interface VoiceSettings {
  apiKey: string;
  /** Rösten första gången ett ord hörs. */
  voiceId: string;
  /** Rösten andra gången. Samma ord i en annan röst är repetition, inte eko. */
  voiceId2: string;
  modelId: string;
  /** Tecken som skickats för inläsning härifrån — det ElevenLabs tar betalt för. */
  characters: number;
}

const EMPTY: VoiceSettings = { apiKey: '', voiceId: '', voiceId2: '', modelId: '', characters: 0 };

/** Vem som läser: ElevenLabs, webbläsaren, eller ingen alls. */
export type VoiceMode = 'eleven' | 'browser' | 'none';

/** Ett fel med en förklaring som går att visa. */
export class VoiceError extends Error {}

/**
 * Texten ett klipp slås upp på. Samma ord ska ge samma klipp var det än står,
 * så kanterna och raderna jämnas ut — men inte versalerna: `I` och `i` är
 * olika saker att läsa upp.
 */
export function clipText(text: string): string {
  return text.normalize('NFC').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
}

@Injectable({ providedIn: 'root' })
export class Voice {
  private settings: VoiceSettings = readSettings();
  private db: Promise<IDBDatabase | null> | null = null;
  /** Klipp som hämtats under besöket, också när IndexedDB saknas. */
  private readonly memory = new Map<string, ArrayBuffer>();
  private readonly inflight = new Map<string, Promise<ArrayBuffer>>();
  private context: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  /** Räknas upp vid varje ny uppspelning, så att en avbruten inte fortsätter. */
  private turn = 0;

  /** Rösterna på kontot, när de hämtats med `refresh()`. */
  voices: VoiceOption[] = [];
  /** Senaste felet från ElevenLabs, för den som undrar varför det låter annorlunda. */
  lastError: string | null = null;
  /** Valet av röster via servern, medan det pågår och när det är gjort. */
  private settled: Promise<void> | null = null;

  /** Om en egen nyckel är inlagd. */
  get hasKey(): boolean {
    return this.settings.apiKey !== '';
  }

  /** Om ElevenLabs nås via appens server: ingen egen nyckel, och servern finns. */
  get viaBackend(): boolean {
    return !this.hasKey && BACKEND_URL !== '';
  }

  /** Nyckelns sista tecken, så att det syns vilken som ligger inne. */
  get hint(): string | null {
    return this.hasKey ? `…${this.settings.apiKey.slice(-4)}` : null;
  }

  /** Rösten i en av de två platserna. Den andra faller tillbaka på den första. */
  voiceFor(slot: VoiceSlot): string {
    const first = this.settings.voiceId || FALLBACK_VOICE;
    return slot === 0 ? first : this.settings.voiceId2 || first;
  }

  get characters(): number {
    return this.settings.characters;
  }

  get mode(): VoiceMode {
    if (this.hasKey || this.viaBackend) {
      return 'eleven';
    }
    return typeof speechSynthesis !== 'undefined' ? 'browser' : 'none';
  }

  /**
   * Sparar nyckeln och väljer en röst. Nyckeln sparas också om rösterna inte
   * går att läsa — en nyckel som bara får läsa in tal duger, med reservrösten.
   * Underkänner ElevenLabs nyckeln sparas den inte.
   */
  async saveKey(value: string): Promise<void> {
    const key = cleanKey(value);
    if (key === null) {
      throw new VoiceError('Klistra in en nyckel först.');
    }
    await this.refresh(key);
    this.update({
      apiKey: key,
      modelId: this.settings.modelId || DEFAULT_MODEL,
      voiceId: this.settings.voiceId || this.pick(0, ''),
    });
    if (!this.settings.voiceId2) {
      this.update({ voiceId2: this.pick(1, this.settings.voiceId) });
    }
  }

  clearKey(): void {
    this.voices = [];
    this.update({ apiKey: '' });
  }

  /**
   * Väljer röster första gången ljudet går via servern. Med egen nyckel görs
   * valet när nyckeln sparas; här finns inget sådant tillfälle, så det görs
   * före första ordet. Går rösterna inte att läsa blir det reservrösten.
   */
  private settle(): Promise<void> {
    if (!this.viaBackend || this.settings.voiceId) {
      return Promise.resolve();
    }
    this.settled ??= this.refresh().then(
      () => {
        if (this.voices.length === 0) {
          return;
        }
        const first = this.pick(0, '');
        this.update({
          voiceId: first,
          voiceId2: this.settings.voiceId2 || this.pick(1, first),
          modelId: this.settings.modelId || DEFAULT_MODEL,
        });
      },
      () => undefined,
    );
    return this.settled;
  }

  setVoice(slot: VoiceSlot, id: string): void {
    this.update(slot === 0 ? { voiceId: id } : { voiceId2: id });
  }

  /** Hämtar kontots röster. Tyst om nyckeln inte får läsa dem. */
  async refresh(apiKey = this.settings.apiKey): Promise<void> {
    if (!apiKey && !this.viaBackend) {
      return;
    }
    try {
      const res = await this.send('/v1/voices', apiKey);
      const json = (await res.json()) as { voices?: { voice_id: string; name?: string }[] };
      this.voices = (json.voices ?? []).map((v) => ({ id: v.voice_id, name: v.name ?? v.voice_id }));
    } catch (error) {
      if (error instanceof VoiceError && /godkände inte/.test(error.message)) {
        throw error;
      }
      this.voices = [];
    }
  }

  /**
   * Väcker ljudet. Ska anropas direkt i ett tryck — efter en väntan är det
   * för sent på en telefon.
   */
  wake(): void {
    try {
      if (this.context === null && typeof AudioContext !== 'undefined') {
        this.context = new AudioContext();
      }
      void this.context?.resume();
    } catch {
      this.context = null;
    }
    if (this.mode === 'browser') {
      // En tom fras, i trycket, låser upp talet på iOS.
      speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    }
  }

  /** Om ljudet behöver ett tryck innan det kan spela. */
  get asleep(): boolean {
    return this.mode === 'eleven' && this.context?.state !== 'running';
  }

  /**
   * Läser upp ett engelskt ord och väntar tills det är sagt. Går ElevenLabs
   * inte att nå läser webbläsaren i stället, och felet sparas i `lastError`.
   */
  async say(text: string, slot: VoiceSlot = 0): Promise<void> {
    this.stop();
    const turn = this.turn;
    const normal = clipText(text);
    if (normal === '') {
      return;
    }
    if (this.mode === 'eleven') {
      try {
        await this.settle();
        const bytes = await this.clip(normal, this.voiceFor(slot));
        if (turn !== this.turn) {
          return;
        }
        this.lastError = null;
        await this.playBytes(bytes, turn);
        return;
      } catch (error) {
        this.lastError = error instanceof VoiceError ? error.message : 'Ljudet gick inte att spela.';
        if (turn !== this.turn) {
          return;
        }
      }
    }
    await this.speakInBrowser(normal, turn);
  }

  /** Läser in orden i förväg, så att de inte behöver vänta på nätet en i taget. */
  async prefetch(texts: readonly string[], slot: VoiceSlot = 0): Promise<void> {
    if (this.mode !== 'eleven') {
      return;
    }
    const queue = [...new Set(texts.map(clipText))].filter((t) => t !== '');
    await this.settle();
    const worker = async () => {
      for (let text = queue.shift(); text !== undefined; text = queue.shift()) {
        try {
          await this.clip(text, this.voiceFor(slot));
        } catch {
          return;
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
  }

  stop(): void {
    this.turn++;
    try {
      this.source?.stop();
    } catch {
      // Redan slut.
    }
    this.source = null;
    if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.cancel();
    }
  }

  /** Klippet för ett ord: ur webbläsaren, eller nyinläst och sparat. */
  private async clip(text: string, voiceId: string): Promise<ArrayBuffer> {
    const key = `${voiceId}/${this.settings.modelId || DEFAULT_MODEL}\n${text}`;
    const known = this.memory.get(key) ?? (await this.read(key));
    if (known) {
      this.memory.set(key, known);
      return known;
    }
    let pending = this.inflight.get(key);
    if (!pending) {
      pending = this.fetchClip(text, voiceId)
        .then((bytes) => {
          this.memory.set(key, bytes);
          void this.write(key, bytes);
          return bytes;
        })
        .finally(() => this.inflight.delete(key));
      this.inflight.set(key, pending);
    }
    return pending;
  }

  private async fetchClip(text: string, voiceId: string): Promise<ArrayBuffer> {
    const modelId = this.settings.modelId || DEFAULT_MODEL;
    const body: Record<string, unknown> = { text, model_id: modelId };
    // Ett ensamt «a» eller «die» ska läsas på engelska. Multilingual v2 tar
    // inte emot fältet; de nyare modellerna gör det.
    if (!modelId.includes('multilingual_v2')) {
      body['language_code'] = 'en';
    }
    const res = await this.send(
      `/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${FORMAT}`,
      this.settings.apiKey,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    );
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength === 0) {
      throw new VoiceError('ElevenLabs svarade utan ljud.');
    }
    this.update({ characters: this.settings.characters + text.length });
    return bytes;
  }

  private async playBytes(bytes: ArrayBuffer, turn: number): Promise<void> {
    if (this.context === null) {
      this.wake();
    }
    const context = this.context;
    if (context === null) {
      throw new VoiceError('Webbläsaren kan inte spela ljud.');
    }
    // decodeAudioData tar över bufferten, så den får en kopia.
    const buffer = await context.decodeAudioData(bytes.slice(0));
    if (turn !== this.turn) {
      return;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    this.source = source;
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
      source.start();
      // Ett sovande ljud tar aldrig slut. Släpp efter klippets längd ändå.
      setTimeout(resolve, buffer.duration * 1000 + 1500);
    });
  }

  private speakInBrowser(text: string, turn: number): Promise<void> {
    if (typeof speechSynthesis === 'undefined' || turn !== this.turn) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-GB';
      const voice = englishVoice();
      if (voice) {
        utterance.voice = voice;
      }
      utterance.rate = 0.9;
      const done = () => resolve();
      utterance.onend = utterance.onerror = done;
      speechSynthesis.speak(utterance);
      // Talet tystnar ibland utan att säga till. Gå vidare ändå.
      setTimeout(done, 4000 + text.length * 120);
    });
  }

  /**
   * Rösten till en plats: den förvalda om den finns på kontot, annars en av
   * reserverna som inte redan är tagen, annars vilken som helst.
   */
  private pick(slot: VoiceSlot, taken: string): string {
    const free = this.voices.filter((v) => v.id !== taken);
    const named = (wanted: RegExp) => free.find((v) => wanted.test(v.name));
    for (const wanted of [PREFERRED[slot], ...SPARE]) {
      const found = named(wanted);
      if (found) {
        return found.id;
      }
    }
    return free[0]?.id ?? taken;
  }

  /**
   * Ett anrop till ElevenLabs. Med en nyckel går det direkt dit; utan går det
   * via appens server, som har samma sökvägar och lägger på sin nyckel.
   */
  private async send(path: string, apiKey: string, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = apiKey
        ? await fetch(API + path, {
            ...init,
            headers: { ...(init.headers as Record<string, string>), 'xi-api-key': apiKey },
          })
        : await fetch(VOICE_URL + path, init);
    } catch {
      throw new VoiceError('Kom inte fram till ElevenLabs. Kontrollera uppkopplingen.');
    }
    if (res.ok) {
      return res;
    }
    let detail = '';
    let status = '';
    try {
      const json = (await res.json()) as { detail?: { status?: string; message?: string } | string };
      detail = typeof json.detail === 'string' ? json.detail : (json.detail?.message ?? '');
      status = typeof json.detail === 'string' ? '' : (json.detail?.status ?? '');
    } catch {
      // Inget läsbart svar.
    }
    if (status === BUDGET_ERROR) {
      throw new VoiceError('Appens dagsbudget för ljud är slut. Webbläsarens röst läser till midnatt (UTC).');
    }
    const said = detail ? ` ElevenLabs säger: «${detail}»` : '';
    if (res.status === 401 && !/permission/i.test(detail)) {
      throw new VoiceError(`ElevenLabs godkände inte nyckeln.${said}`);
    }
    if (res.status === 429) {
      throw new VoiceError('ElevenLabs säger stopp: för många anrop eller slut på krediter.');
    }
    throw new VoiceError(`ElevenLabs svarade med ett fel (${res.status}).${said}`);
  }

  private update(patch: Partial<VoiceSettings>): void {
    this.settings = { ...this.settings, ...patch };
    try {
      localStorage.setItem(VOICE_KEY, JSON.stringify(this.settings));
    } catch {
      // Privat läge: gäller sidan ut.
    }
  }

  private database(): Promise<IDBDatabase | null> {
    if (this.db === null) {
      this.db = new Promise((resolve) => {
        if (typeof indexedDB === 'undefined') {
          resolve(null);
          return;
        }
        try {
          const open = indexedDB.open(DB_NAME, 1);
          open.onupgradeneeded = () => open.result.createObjectStore(CLIPS);
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.db;
  }

  private async read(key: string): Promise<ArrayBuffer | null> {
    const db = await this.database();
    if (db === null) {
      return null;
    }
    return new Promise((resolve) => {
      try {
        const req = db.transaction(CLIPS, 'readonly').objectStore(CLIPS).get(key);
        req.onsuccess = () => resolve((req.result as ArrayBuffer | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async write(key: string, bytes: ArrayBuffer): Promise<void> {
    const db = await this.database();
    try {
      db?.transaction(CLIPS, 'readwrite').objectStore(CLIPS).put(bytes, key);
    } catch {
      // Får det inte plats spelas det ändå, och hämtas igen nästa gång.
    }
  }
}

function readSettings(): VoiceSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(VOICE_KEY) ?? '{}') as Partial<VoiceSettings>;
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      voiceId: typeof parsed.voiceId === 'string' ? parsed.voiceId : '',
      voiceId2: typeof parsed.voiceId2 === 'string' ? parsed.voiceId2 : '',
      modelId: typeof parsed.modelId === 'string' ? parsed.modelId : '',
      characters: Number(parsed.characters) || 0,
    };
  } catch {
    return { ...EMPTY };
  }
}

/** Webbläsarens bästa engelska röst: brittisk först, sedan vilken engelsk som helst. */
function englishVoice(): SpeechSynthesisVoice | null {
  const voices = speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang === 'en-GB' && v.localService) ??
    voices.find((v) => v.lang === 'en-GB') ??
    voices.find((v) => v.lang.startsWith('en')) ??
    null
  );
}
