import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    title: 'Lumina | Turn any PDF into a study session',
    loadComponent: () => import('./landing/landing').then((m) => m.Landing),
  },
  {
    path: 'signup',
    title: 'Create your account | Lumina',
    loadComponent: () => import('./auth/signup').then((m) => m.Signup),
  },
  {
    path: 'login',
    title: 'Sign in | Lumina',
    loadComponent: () => import('./auth/login').then((m) => m.Login),
  },
  // Unknown routes go home until the rest of the app exists.
  { path: '**', redirectTo: '' },
];
