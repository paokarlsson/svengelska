import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDGET_ERROR, VOICE_URL } from './backend';
import { VOICE_KEY, Voice, VoiceError, clipParts } from './voice';

/** Rösten går via appens server; ingen nyckel finns i appen. */
describe('Voice', () => {
  let calls: { url: string; key: string | null; init?: RequestInit }[];
  let answer: () => Response;

  beforeEach(() => {
    localStorage.clear();
    calls = [];
    answer = () => Response.json({ voices: [{ voice_id: 'b1', name: 'Brady J' }, { voice_id: 's1', name: 'Sia' }] });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      calls.push({ url, key: (init.headers as Record<string, string> | undefined)?.['xi-api-key'] ?? null, init });
      return answer();
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('läser med ElevenLabs via appens server', async () => {
    const voice = new Voice();
    expect(voice.viaBackend).toBe(true);
    expect(voice.mode).toBe('eleven');

    await voice.refresh();
    // Samma sökväg som hos ElevenLabs, men hos servern, och utan någon nyckel härifrån.
    expect(calls.map(({ url, key }) => ({ url, key }))).toEqual([{ url: `${VOICE_URL}/v1/voices`, key: null }]);
    expect(VOICE_URL).toMatch(/^https:\/\/[^/]+\/tts\/svengelska$/);
    expect(voice.voices.map((v) => v.name)).toEqual(['Brady J', 'Sia']);
  });

  it('väljer Brady J och Sia första gången ljudet går via servern', async () => {
    const voice = new Voice();
    await voice.prefetch([]);
    expect([voice.voiceFor(0), voice.voiceFor(1)]).toEqual(['b1', 's1']);
    // Valet görs en gång, och minns till nästa besök.
    await voice.prefetch([]);
    expect(calls).toHaveLength(1);
    expect(new Voice().voiceFor(1)).toBe('s1');
  });

  it('läser webbläsarens röst när servern är avstängd', async () => {
    const voice = Object.assign(new Voice(), { viaBackend: false });
    expect(voice.mode).not.toBe('eleven');
    await voice.refresh();
    expect(calls).toHaveLength(0);
  });

  // Appen tog förr en egen ElevenLabs-nyckel. Den används inte, och skrivs bort.
  it('glömmer en egen nyckel från förr men behåller rösterna', () => {
    localStorage.setItem(VOICE_KEY, JSON.stringify({ apiKey: 'sk_egen', voiceId: 'b1', voiceId2: 's1' }));
    const voice = new Voice();
    expect(localStorage.getItem(VOICE_KEY)).not.toContain('sk_egen');
    expect(voice.voiceFor(1)).toBe('s1');
  });

  it('skickar klippen i webbläsaren till servern, med röst, modell och text', async () => {
    const voice = new Voice();
    const memory = (voice as unknown as { memory: Map<string, ArrayBuffer> }).memory;
    memory.set('b1/eleven_multilingual_v2\ngood morning', new Uint8Array([0x49, 0x44, 0x33]).buffer);
    memory.set('s1/eleven_multilingual_v2\nhorse', new Uint8Array([0xff, 0xfb]).buffer);
    memory.set('trasig nyckel', new Uint8Array([1]).buffer);
    const statuses = [201, 200];
    answer = () => Response.json({}, { status: statuses.shift() ?? 500 });
    expect(await voice.localClips()).toBe(3);

    const progress: number[] = [];
    const result = await voice.upload((done) => progress.push(done));

    expect(result).toEqual({ sent: 1, kept: 1, failed: 1 });
    expect(progress.sort()).toEqual([1, 2, 3]);
    const first = calls.find((c) => c.url.includes('/b1?'));
    expect(first?.url).toBe(`${VOICE_URL}/v1/clips/b1?model_id=eleven_multilingual_v2&output_format=mp3_44100_64`);
    expect(first?.init?.method).toBe('PUT');
    expect((first?.init?.headers as Record<string, string>)['X-Clip-Text']).toBe('good%20morning');
    expect(first?.key).toBeNull();
  });

  it('slutar skicka när servern säger stopp', async () => {
    const voice = new Voice();
    const memory = (voice as unknown as { memory: Map<string, ArrayBuffer> }).memory;
    for (let i = 0; i < 20; i++) {
      memory.set(`b1/m\nord ${i}`, new Uint8Array([0xff, 0xfb]).buffer);
    }
    answer = () => Response.json({}, { status: 429 });
    const result = await voice.upload();
    expect(result.sent + result.kept).toBe(0);
    expect(result.failed).toBe(20);
    expect(calls.length).toBeLessThan(20);
  });

  it('läser röst, modell och text ur ett klipps nyckel', () => {
    expect(clipParts('b1/eleven_v3\nI saw a ghost')).toEqual({ voiceId: 'b1', modelId: 'eleven_v3', text: 'I saw a ghost' });
    expect(clipParts('../x\nhej')).toBeNull();
    expect(clipParts('b1/m')).toBeNull();
  });

  it('säger som det är när serverns dagsbudget är slut', async () => {
    const voice = new Voice();
    answer = () => Response.json({ detail: { status: BUDGET_ERROR, message: 'used up' } }, { status: 429 });
    // `refresh` är tyst om fel; inläsningen av ett ord är den som säger ifrån.
    const send = (voice as unknown as { send(path: string): Promise<Response> }).send.bind(voice);
    await expect(send('/v1/text-to-speech/b1')).rejects.toThrow(VoiceError);
    await expect(send('/v1/text-to-speech/b1')).rejects.toThrow(/dagsbudget/);
  });
});
