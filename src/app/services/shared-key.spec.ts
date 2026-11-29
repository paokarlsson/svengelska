import { describe, expect, it } from 'vitest';
import { decodeKey, encodeKey, takeSharedKey } from './shared-key';

const BASE = 'https://example.github.io/svengelska/';

describe('takeSharedKey', () => {
  it('läser nyckeln efter #, och tar bort den ur adressen', () => {
    expect(takeSharedKey(`${BASE}#key=sk-ant-abc_123`)).toEqual({ key: 'sk-ant-abc_123', cleaned: BASE });
  });

  it('läser nyckeln som parameter, och tar bort den ur adressen', () => {
    expect(takeSharedKey(`${BASE}?key=sk-ant-abc`)).toEqual({ key: 'sk-ant-abc', cleaned: BASE });
  });

  it('lämnar andra parametrar orörda', () => {
    const { key, cleaned } = takeSharedKey(`${BASE}?lista=rymden&key=sk-ant-abc#flik=2&key=sk-ant-def`);
    expect(key).toBe('sk-ant-def');
    expect(cleaned).toBe(`${BASE}?lista=rymden#flik=2`);
    expect(cleaned).not.toContain('sk-ant');
  });

  it('gör ingenting med en adress utan nyckel', () => {
    expect(takeSharedKey(`${BASE}?lista=rymden`)).toEqual({ key: null, cleaned: `${BASE}?lista=rymden` });
    expect(takeSharedKey(BASE)).toEqual({ key: null, cleaned: BASE });
  });

  it('räknar en tom nyckel som ingen, men tar ändå bort den', () => {
    expect(takeSharedKey(`${BASE}?key=`)).toEqual({ key: null, cleaned: BASE });
  });
});

describe('base64-kodad nyckel', () => {
  const KEY = 'sk-ant-api03-Ab_cd-EF12~?';

  it('avkodar vanlig base64, med och utan =', () => {
    const b64 = btoa(KEY);
    expect(decodeKey(b64)).toBe(KEY);
    expect(decodeKey(b64.replace(/=+$/, ''))).toBe(KEY);
  });

  it('avkodar base64url', () => {
    expect(decodeKey(encodeKey(KEY))).toBe(KEY);
    expect(encodeKey(KEY)).not.toMatch(/[+/=]/);
  });

  it('läser en kodad nyckel ur länken, även när + blivit mellanslag', () => {
    const key = 'sk-ant->>>?';
    const b64 = btoa(key);
    expect(b64).toContain('+');
    expect(takeSharedKey(`${BASE}#key=${b64}`)).toEqual({ key, cleaned: BASE });
    expect(takeSharedKey(`${BASE}?key=${b64}`).key).toBe(key);
  });

  it('tål en radbrytning från base64-kommandot', () => {
    expect(decodeKey(`${btoa(KEY)}\n`.trim())).toBe(KEY);
  });

  it('lämnar klartext och sådant som inte blir en nyckel orört', () => {
    expect(decodeKey('sk-ant-abc')).toBe('sk-ant-abc');
    expect(decodeKey(btoa('hej'))).toBe(btoa('hej'));
    expect(decodeKey('inte base64!')).toBe('inte base64!');
  });
});
