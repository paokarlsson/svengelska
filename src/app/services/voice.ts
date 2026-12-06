/**
 * Rösten: engelskan uppläst, för ljudlistorna.
 *
 * Två vägar, den bästa först. ElevenLabs läser orden med en riktig röst, och
 * varje ord läses in en gång — klippet sparas i webbläsaren och spelas
 * därifrån nästa gång. Går ElevenLabs inte att nå läser webbläsarens egen
 * röst, som finns nästan överallt men låter som den gör.
 *
 * Till ElevenLabs går anropen via appens server, som håller nyckeln och
 * sparar varje inläst ord åt alla (`backend.ts`). Appen har ingen egen nyckel.
 * Klipp som lästs in tidigare och ligger i webbläsaren kan skickas upp till
 * servern med `upload()`, så att de inte behöver läsas in igen.
 *
 * Uppspelningen går genom Web Audio och inte genom ett `<audio>`: en telefon
 * spelar bara ljud som en tumme satt igång, och ett `AudioContext` som väckts
 * av ett tryck förblir vaket. Ett nytt `Audio()` efter en nätverksväntan gör
 * det inte. Se `wake()`.
 */
import { Injectable } from '@angular/core';
import { BACKEND_URL, BUDGET_ERROR, VOICE_URL } from './backend';

export const VOICE_KEY = 'svengelska-voice';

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
/** Så många klipp som skickas upp till servern samtidigt. */
const UPLOADS = 4;

export interface VoiceOption {
  id: string;
  name: string;
}

interface VoiceSettings {
  /** Rösten första gången ett ord hörs. */
  voiceId: string;
  /** Rösten andra gången. Samma ord i en annan röst är repetition, inte eko. */
  voiceId2: string;
  modelId: string;
  /** Tecken som skickats för inläsning härifrån — det ElevenLabs tar betalt för. */
  characters: number;
}

const EMPTY: VoiceSettings = { voiceId: '', voiceId2: '', modelId: '', characters: 0 };

/** Hur det gick att skicka upp klippen: nya på servern, redan där, och de som inte kom fram. */
export interface UploadResult {
  sent: number;
  kept: number;
  failed: number;
}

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

  /**
   * Om ElevenLabs nås, via appens server. Ett fält, så att ett test kan pröva
   * appen som den är utan server.
   */
  viaBackend = BACKEND_URL !== '';

  /** Rösten i en av de två platserna. Den andra faller tillbaka på den första. */
  voiceFor(slot: VoiceSlot): string {
    const first = this.settings.voiceId || FALLBACK_VOICE;
    return slot === 0 ? first : this.settings.voiceId2 || first;
  }

  get characters(): number {
    return this.settings.characters;
  }

  get mode(): VoiceMode {
    if (this.viaBackend) {
      return 'eleven';
    }
    return typeof speechSynthesis !== 'undefined' ? 'browser' : 'none';
  }

  /**
   * Väljer röster första gången ljudet går via servern, före första ordet. Går
   * rösterna inte att läsa blir det reservrösten.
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

  /** Hämtar kontots röster. Tyst om de inte går att läsa. */
  async refresh(): Promise<void> {
    if (!this.viaBackend) {
      return;
    }
    try {
      const res = await this.send('/v1/voices');
      const json = (await res.json()) as { voices?: { voice_id: string; name?: string }[] };
      this.voices = (json.voices ?? []).map((v) => ({ id: v.voice_id, name: v.name ?? v.voice_id }));
    } catch (error) {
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

  /** Antal klipp som ligger sparade i webbläsaren. */
  async localClips(): Promise<number> {
    return (await this.keys()).length;
  }

  /**
   * Skickar klippen som ligger i webbläsaren till appens server, där de blir
   * en del av serverns lager: nästa gång någon ber om samma ord med samma röst
   * kommer det därifrån, utan att läsas in igen. Ett klipp som redan finns på
   * servern ersätts inte. Tar serverns tålamod slut (429) avbryts resten.
   */
  async upload(onProgress?: (done: number, total: number) => void): Promise<UploadResult> {
    const result: UploadResult = { sent: 0, kept: 0, failed: 0 };
    if (!this.viaBackend) {
      throw new VoiceError('Appens server är avstängd.');
    }
    const queue = await this.keys();
    const total = queue.length;
    let done = 0;
    let stopped = false;
    const worker = async () => {
      while (!stopped) {
        const key = queue.shift();
        if (key === undefined) {
          return;
        }
        const parts = clipParts(key);
        const bytes = parts ? (this.memory.get(key) ?? (await this.read(key))) : null;
        if (parts === null || bytes === null) {
          result.failed++;
        } else {
          try {
            const res = await fetch(
              `${VOICE_URL}/v1/clips/${encodeURIComponent(parts.voiceId)}` +
                `?model_id=${encodeURIComponent(parts.modelId)}&output_format=${FORMAT}`,
              {
                method: 'PUT',
                headers: { 'Content-Type': 'audio/mpeg', 'X-Clip-Text': encodeURIComponent(parts.text) },
                body: bytes,
              },
            );
            if (res.status === 201) {
              result.sent++;
            } else if (res.ok) {
              result.kept++;
            } else {
              result.failed++;
              stopped ||= res.status === 429;
            }
          } catch {
            result.failed++;
          }
        }
        onProgress?.(++done, total);
      }
    };
    await Promise.all(Array.from({ length: UPLOADS }, worker));
    result.failed += queue.length;
    return result;
  }

  /** Ett anrop till ElevenLabs via appens server, som lägger på sin nyckel. */
  private async send(path: string, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(VOICE_URL + path, init);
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
    if (res.status === 401) {
      throw new VoiceError(`Appens server fick inte läsa in ljudet.${said}`);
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

  /** Nycklarna till klippen i webbläsaren. */
  private async keys(): Promise<string[]> {
    const db = await this.database();
    if (db === null) {
      return [...this.memory.keys()];
    }
    return new Promise((resolve) => {
      try {
        const req = db.transaction(CLIPS, 'readonly').objectStore(CLIPS).getAllKeys();
        req.onsuccess = () => resolve(req.result.map(String));
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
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

/** Rösten, modellen och texten ur ett klipps nyckel: `<röst>/<modell>\n<text>`. */
export function clipParts(key: string): { voiceId: string; modelId: string; text: string } | null {
  const m = /^([A-Za-z0-9]+)\/([a-z0-9_.-]+)\n([\s\S]+)$/.exec(key);
  return m ? { voiceId: m[1], modelId: m[2], text: m[3] } : null;
}

/**
 * Inställningarna ur webbläsaren. En egen ElevenLabs-nyckel från förr, när
 * appen hade sådana, skrivs bort här: den används inte längre.
 */
function readSettings(): VoiceSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(VOICE_KEY) ?? '{}') as Partial<VoiceSettings> & {
      apiKey?: unknown;
    };
    if ('apiKey' in parsed) {
      delete parsed.apiKey;
      localStorage.setItem(VOICE_KEY, JSON.stringify(parsed));
    }
    return {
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
