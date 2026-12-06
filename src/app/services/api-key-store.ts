/**
 * Anthropic-nyckeln, och ingenting annat.
 *
 * Appen har en server som håller en nyckel åt alla (`backend.ts`), så ingen
 * behöver en egen. Den som ändå lägger in en får sina anrop skickade direkt
 * till Anthropic med den — det är vägen förbi serverns dagsbudget, och vägen
 * som gäller om servern stängs av.
 *
 * Den egna nyckeln bor under en egen nyckel i `localStorage` och inte i
 * framstegsdokumentet, av två skäl: «Börja om» ska inte kasta den, och ett
 * framstegsdokument som någon gång exporteras eller delas ska inte bära en
 * hemlighet med sig.
 *
 * Den lämnar webbläsaren på ett enda ställe — anropet i `claude-call.ts`, som
 * går till Anthropic och ingen annanstans.
 */
import { Injectable } from '@angular/core';
import { BACKEND_URL, VIA_BACKEND } from './backend';

export const API_KEY_KEY = 'svengelska-anthropic-key';

/**
 * Nyckeln som den ska lagras, eller `null` om det inte fanns någon.
 *
 * En inklistrad nyckel har ofta ett radbrott eller ett blanksteg med sig, och
 * ett sådant tecken ger ett avvisat anrop som ser ut som en felaktig nyckel.
 * Formen i övrigt prövas inte här: det är Anthropic som vet vad en giltig
 * nyckel är, och en gissning om prefixet blir fel den dag formatet ändras.
 */
export function cleanKey(value: string): string | null {
  const cleaned = value.replace(/\s+/g, '');
  return cleaned.length > 0 ? cleaned : null;
}

@Injectable({ providedIn: 'root' })
export class ApiKeyStore {
  /** `undefined` innan lagret lästs. Mallarna frågar vid varje kontroll. */
  private cached: string | null | undefined;

  /**
   * Om appens server finns att gå via. Ett fält, så att ett test kan pröva
   * appen som den är utan server.
   */
  viaBackend = BACKEND_URL !== '';

  /** Den egna nyckeln, eller `null` om ingen är inlagd. */
  get own(): string | null {
    if (this.cached === undefined) {
      this.cached = this.read();
    }
    return this.cached;
  }

  get hasOwn(): boolean {
    return this.own !== null;
  }

  /**
   * Det ett anrop till Claude görs med: den egna nyckeln, annars märket för
   * «via servern», annars `null` — då går det inte att anropa alls.
   */
  get key(): string | null {
    return this.own ?? (this.viaBackend ? VIA_BACKEND : null);
  }

  /** Om appen kan skriva med Claude, med egen nyckel eller via servern. */
  get hasKey(): boolean {
    return this.key !== null;
  }

  /** De sista tecknen, så att det går att se *vilken* nyckel som ligger inne. */
  get hint(): string | null {
    const key = this.own;
    return key === null ? null : `…${key.slice(-4)}`;
  }

  /** Sparar nyckeln. `false` om det som klistrades in var tomt. */
  save(value: string): boolean {
    const key = cleanKey(value);
    if (key === null) {
      return false;
    }
    this.cached = key;
    try {
      localStorage.setItem(API_KEY_KEY, key);
    } catch {
      // Privat läge: nyckeln gäller då sidan ut och är borta vid nästa besök.
    }
    return true;
  }

  clear(): void {
    this.cached = null;
    try {
      localStorage.removeItem(API_KEY_KEY);
    } catch {
      // Inget att ta bort där inget gick att spara.
    }
  }

  private read(): string | null {
    try {
      return cleanKey(localStorage.getItem(API_KEY_KEY) ?? '');
    } catch {
      return null;
    }
  }
}
