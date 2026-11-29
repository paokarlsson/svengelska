import { isDevMode } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { API_KEY_KEY, cleanKey } from './app/services/api-key-store';
import { sharedKey, takeSharedKey } from './app/services/shared-key';

// En nyckel som kom med länken tas om hand före allt annat — innan appen
// startar, loggen börjar och något anrop görs — och försvinner ur adressen.
// Se `services/shared-key.ts`.
const { key, cleaned } = takeSharedKey(location.href);
if (key !== null || cleaned !== location.href) {
  history.replaceState(history.state, '', cleaned);
}
const stored = key === null ? null : cleanKey(key);
if (stored !== null) {
  try {
    localStorage.setItem(API_KEY_KEY, stored);
  } catch {
    // Privat läge utan lagring: nyckeln går då inte att spara, och appen
    // fungerar som utan nyckel.
  }
  sharedKey.arrived = true;
}

bootstrapApplication(AppComponent, appConfig)
  .catch((err) => console.error(err));

// Service workern gör appen installerbar och låter den starta utan nät (se src/sw.js).
// Bara i produktionsbygget: under ng serve skulle cachen bara stå i vägen.
if (!isDevMode() && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js'));
}
