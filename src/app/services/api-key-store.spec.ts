import { beforeEach, describe, expect, it } from 'vitest';
import { API_KEY_KEY, ApiKeyStore, cleanKey } from './api-key-store';
import { VIA_BACKEND } from './backend';
import { PROGRESS_KEY } from './progress-store';

describe('cleanKey', () => {
  it('tar bort det en inklistring drar med sig', () => {
    expect(cleanKey('  sk-ant-abc\n')).toBe('sk-ant-abc');
    expect(cleanKey('sk-ant-\nabc')).toBe('sk-ant-abc');
  });

  it('ger null när ingenting klistrades in', () => {
    expect(cleanKey('')).toBeNull();
    expect(cleanKey(' \n\t')).toBeNull();
  });
});

describe('ApiKeyStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  /** Appen som den är utan server: då finns bara den egna nyckeln. */
  const alone = (): ApiKeyStore => Object.assign(new ApiKeyStore(), { viaBackend: false });

  it('har ingen nyckel från början', () => {
    const store = alone();
    expect(store.hasKey).toBe(false);
    expect(store.key).toBeNull();
    expect(store.hint).toBeNull();
  });

  describe('med appens server', () => {
    it('kan skriva utan egen nyckel, via servern', () => {
      const store = new ApiKeyStore();
      expect(store.viaBackend).toBe(true);
      expect(store.hasKey).toBe(true);
      expect(store.key).toBe(VIA_BACKEND);
      // Men någon egen nyckel finns inte, och inget att visa slutet av.
      expect(store.hasOwn).toBe(false);
      expect(store.own).toBeNull();
      expect(store.hint).toBeNull();
    });

    it('låter en egen nyckel gå före, och går tillbaka till servern när den tas bort', () => {
      const store = new ApiKeyStore();
      store.save('sk-ant-hemlig-1234');
      expect(store.key).toBe('sk-ant-hemlig-1234');
      expect(store.hasOwn).toBe(true);
      expect(store.hint).toBe('…1234');

      store.clear();
      expect(store.key).toBe(VIA_BACKEND);
      expect(store.hasOwn).toBe(false);
    });

    it('sparar aldrig märket för servern som en nyckel', () => {
      void new ApiKeyStore().key;
      expect(localStorage.getItem(API_KEY_KEY)).toBeNull();
    });
  });

  it('minns nyckeln till nästa besök', () => {
    expect(new ApiKeyStore().save(' sk-ant-hemlig-1234 ')).toBe(true);
    expect(new ApiKeyStore().key).toBe('sk-ant-hemlig-1234');
  });

  it('sparar inte en tom nyckel', () => {
    const store = alone();
    expect(store.save('   ')).toBe(false);
    expect(store.hasKey).toBe(false);
  });

  it('visar bara slutet av nyckeln', () => {
    const store = new ApiKeyStore();
    store.save('sk-ant-hemlig-1234');
    expect(store.hint).toBe('…1234');
    expect(store.hint).not.toContain('hemlig');
  });

  it('glömmer nyckeln när den tas bort', () => {
    const store = alone();
    store.save('sk-ant-hemlig-1234');
    store.clear();

    expect(store.hasKey).toBe(false);
    expect(alone().hasKey).toBe(false);
  });

  // Ett framstegsdokument som exporteras eller delas ska inte bära en hemlighet.
  it('ligger aldrig i framstegsdokumentet', () => {
    new ApiKeyStore().save('sk-ant-hemlig-1234');
    expect(API_KEY_KEY).not.toBe(PROGRESS_KEY);
    expect(localStorage.getItem(PROGRESS_KEY) ?? '').not.toContain('sk-ant-hemlig-1234');
  });
});
