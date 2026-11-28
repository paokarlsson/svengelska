import { describe, expect, it } from 'vitest';
import { takeSharedKey } from './shared-key';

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
