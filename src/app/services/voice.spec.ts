import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDGET_ERROR, VOICE_URL } from './backend';
import { Voice, VoiceError } from './voice';

/** Vart rösten vänder sig: appens server utan egen nyckel, ElevenLabs med en. */
describe('Voice', () => {
  let calls: { url: string; key: string | null }[];
  let answer: () => Response;

  beforeEach(() => {
    localStorage.clear();
    calls = [];
    answer = () => Response.json({ voices: [{ voice_id: 'b1', name: 'Brady J' }, { voice_id: 's1', name: 'Sia' }] });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      calls.push({ url, key: (init.headers as Record<string, string> | undefined)?.['xi-api-key'] ?? null });
      return answer();
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('läser med ElevenLabs via appens server när ingen egen nyckel finns', async () => {
    const voice = new Voice();
    expect(voice.hasKey).toBe(false);
    expect(voice.viaBackend).toBe(true);
    expect(voice.mode).toBe('eleven');

    await voice.refresh();
    // Samma sökväg som hos ElevenLabs, men hos servern, och utan någon nyckel härifrån.
    expect(calls).toEqual([{ url: `${VOICE_URL}/v1/voices`, key: null }]);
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

  it('går direkt till ElevenLabs med en egen nyckel', async () => {
    const voice = new Voice();
    await voice.saveKey('sk_egen');
    expect(voice.viaBackend).toBe(false);
    expect(calls).toEqual([{ url: 'https://api.elevenlabs.io/v1/voices', key: 'sk_egen' }]);
  });

  it('säger som det är när serverns dagsbudget är slut', async () => {
    const voice = new Voice();
    answer = () => Response.json({ detail: { status: BUDGET_ERROR, message: 'used up' } }, { status: 429 });
    // `refresh` är tyst om fel; inläsningen av ett ord är den som säger ifrån.
    const send = (voice as unknown as { send(path: string, key: string): Promise<Response> }).send.bind(voice);
    await expect(send('/v1/text-to-speech/b1', '')).rejects.toThrow(VoiceError);
    await expect(send('/v1/text-to-speech/b1', '')).rejects.toThrow(/dagsbudget/);
  });
});
