import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './auth/auth.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Lumina | Turn any PDF into a study session',
    loadComponent: () => import('./landing/landing').then((m) => m.Landing),
  },
  {
    path: 'signup',
    title: 'Create your account | Lumina',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/signup').then((m) => m.Signup),
  },
  {
    path: 'login',
    title: 'Sign in | Lumina',
    canActivate: [guestGuard],
    loadComponent: () => import('./auth/login').then((m) => m.Login),
  },
  {
    // Signed-in area: shared shell with the sidebar.
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./shared/app-shell/app-shell').then((m) => m.AppShell),
    children: [
      {
        path: 'dashboard',
        title: 'Dashboard | Lumina',
        loadComponent: () => import('./dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'documents',
        title: 'Documents | Lumina',
        loadComponent: () => import('./documents/documents').then((m) => m.Documents),
      },
      {
        path: 'documents/:id',
        title: 'Study | Lumina',
        loadComponent: () => import('./documents/document-page').then((m) => m.DocumentPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
