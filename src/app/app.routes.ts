import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/home/home').then((module) => module.Home),
    title: 'InfoGym'
  },
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login').then((module) => module.LoginPage),
    title: 'Entrar · InfoGym'
  },
  {
    path: 'workout',
    loadComponent: () =>
      import('./pages/workout/workout').then((module) => module.WorkoutPage),
    title: 'Treino · InfoGym'
  },
  {
    path: 'history',
    loadComponent: () =>
      import('./pages/history/history').then((module) => module.HistoryPage),
    title: 'Histórico · InfoGym'
  },
  {
    path: 'library',
    loadComponent: () =>
      import('./pages/library/library').then((module) => module.LibraryPage),
    title: 'Exercícios · InfoGym'
  },
  {
    path: 'settings',
    loadComponent: () =>
      import('./pages/settings/settings').then((module) => module.SettingsPage),
    title: 'Conta · InfoGym'
  },
  { path: '**', redirectTo: '' }
];
