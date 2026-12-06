import { isDevMode } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { takeSharedKey } from './app/services/shared-key';

// En nyckel i länken (från när appen tog egna nycklar) tas bort ur adressen
// före allt annat. Den används inte. Se `services/shared-key.ts`.
const { cleaned } = takeSharedKey(location.href);
if (cleaned !== location.href) {
  history.replaceState(history.state, '', cleaned);
}

bootstrapApplication(AppComponent, appConfig)
  .catch((err) => console.error(err));

// Service workern gör appen installerbar och låter den starta utan nät (se src/sw.js).
// Bara i produktionsbygget: under ng serve skulle cachen bara stå i vägen.
if (!isDevMode() && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js'));
}
