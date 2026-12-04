import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'tabs',
    loadComponent: () => import('./tabs/tabs.page').then((m) => m.TabsPage),
    children: [
      {
        path: 'play',
        loadComponent: () => import('./play/play.page').then((m) => m.PlayPage),
      },
      {
        path: 'account',
        loadComponent: () => import('./account/account-panel.component').then((m) => m.AccountPanelComponent),
      },
      { path: '', pathMatch: 'full', redirectTo: 'play' },
    ],
  },
  { path: '', pathMatch: 'full', redirectTo: 'tabs/play' },
  { path: '**', redirectTo: 'tabs/play' },
];
