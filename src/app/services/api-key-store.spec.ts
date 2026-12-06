import { API_KEY_KEY, ApiKeyStore } from './api-key-store';
import { BACKEND_URL, VIA_BACKEND } from './backend';

describe('ApiKeyStore', () => {
  beforeEach(() => localStorage.clear());

  it('går via appens server när den finns', () => {
    const store = new ApiKeyStore();
    expect(store.viaBackend).toBe(BACKEND_URL !== '');
    store.viaBackend = true;
    expect(store.key).toBe(VIA_BACKEND);
    expect(store.hasKey).toBe(true);
  });

  it('kan inte anropa Claude när servern är avstängd', () => {
    const store = Object.assign(new ApiKeyStore(), { viaBackend: false });
    expect(store.key).toBeNull();
    expect(store.hasKey).toBe(false);
  });

  // Appen tog förr egna nycklar. En sådan används inte, och ska inte ligga kvar.
  it('tar bort en egen nyckel som ligger kvar sedan förr', () => {
    localStorage.setItem(API_KEY_KEY, 'sk-ant-hemlig-1234');
    const store = Object.assign(new ApiKeyStore(), { viaBackend: true });
    expect(localStorage.getItem(API_KEY_KEY)).toBeNull();
    expect(store.key).toBe(VIA_BACKEND);
  });
});
