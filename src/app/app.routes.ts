import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/home/home').then((module) => module.Home),
    title: 'Bora Frango!'
  },
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login').then((module) => module.LoginPage),
    title: 'Entrar · Bora Frango!'
  },
  {
    path: 'workout',
    loadComponent: () =>
      import('./pages/workout/workout').then((module) => module.WorkoutPage),
    title: 'Treino · Bora Frango!'
  },
  {
    path: 'history',
    loadComponent: () =>
      import('./pages/history/history').then((module) => module.HistoryPage),
    title: 'Histórico · Bora Frango!'
  },
  {
    path: 'library',
    loadComponent: () =>
      import('./pages/catalogs/catalogs').then((module) => module.CatalogsPage),
    title: 'Catálogos · Bora Frango!'
  },
  {
    path: 'library/:catalogId',
    loadComponent: () =>
      import('./pages/library/library').then((module) => module.LibraryPage),
    title: 'Exercícios · Bora Frango!'
  },
  { path: 'social', redirectTo: 'library', pathMatch: 'full' },
  { path: 'social/:profileId', redirectTo: 'library', pathMatch: 'full' },
  {
    path: 'shared/:shareId',
    loadComponent: () => import('./pages/shared-catalog/shared-catalog').then((module) => module.SharedCatalogPage),
    title: 'Catálogo compartilhado · Bora Frango!'
  },
  {
    path: 'shared-workout/:shareId',
    loadComponent: () => import('./pages/shared-workout/shared-workout').then(module => module.SharedWorkoutPage),
    title: 'Treino compartilhado · Bora Frango!'
  },
  {
    path: 'settings',
    loadComponent: () =>
      import('./pages/settings/settings').then((module) => module.SettingsPage),
    title: 'Conta · Bora Frango!'
  },
  { path: '**', redirectTo: '' }
];
