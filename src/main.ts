import { isDevMode } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';

bootstrapApplication(AppComponent, appConfig)
  .catch((err) => console.error(err));

// Service workern gör appen installerbar och låter den starta utan nät (se src/sw.js).
// Bara i produktionsbygget: under ng serve skulle cachen bara stå i vägen.
if (!isDevMode() && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js'));
}
