/**
 * Vägen till Claude: appens server.
 *
 * Appen har ingen egen nyckel. Anropen går till servern (`backend.ts`), som
 * håller nyckeln och en dagsbudget som delas av alla. `key` är märket som
 * `claude-call.ts` känner igen som «via servern».
 *
 * Förr gick det att lägga in en egen Anthropic-nyckel. En sådan som ligger
 * kvar i webbläsaren tas bort första gången lagret används.
 */
import { Injectable } from '@angular/core';
import { BACKEND_URL, VIA_BACKEND } from './backend';

/** Där en egen nyckel låg förr. Läses bara för att tas bort. */
export const API_KEY_KEY = 'svengelska-anthropic-key';

@Injectable({ providedIn: 'root' })
export class ApiKeyStore {
  /**
   * Om appens server finns att gå via. Ett fält, så att ett test kan pröva
   * appen som den är utan server.
   */
  viaBackend = BACKEND_URL !== '';

  constructor() {
    try {
      localStorage.removeItem(API_KEY_KEY);
    } catch {
      // Inget att ta bort där inget gick att spara.
    }
  }

  /** Det ett anrop till Claude görs med, eller `null` när servern är avstängd. */
  get key(): string | null {
    return this.viaBackend ? VIA_BACKEND : null;
  }

  /** Om appen kan skriva med Claude. */
  get hasKey(): boolean {
    return this.key !== null;
  }
}
