import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    title: 'PDF Study | Turn any PDF into a study session',
    loadComponent: () => import('./landing/landing').then((m) => m.Landing),
  },
  // Auth pages are not built yet; send unknown routes (including /login and /signup) home.
  { path: '**', redirectTo: '' },
];
