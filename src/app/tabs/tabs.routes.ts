import { Routes } from '@angular/router';
import { TabsPage } from './tabs.page';

export const routes: Routes = [
  {
    path: 'tabs',
    component: TabsPage,
    children: [
      {
        path: 'play',
        loadComponent: () =>
          import('../play/play.page').then((m) => m.PlayPage),
      },
      {
        path: 'tab1',
        redirectTo: 'play',
        pathMatch: 'full',
      },
      {
        path: 'shop',
        loadComponent: () =>
          import('../tab2/tab2.page').then((m) => m.Tab2Page),
      },
      {
        path: 'tab2',
        redirectTo: 'shop',
        pathMatch: 'full',
      },
      {
        path: 'progress',
        loadComponent: () =>
          import('../tab3/tab3.page').then((m) => m.Tab3Page),
      },
      {
        path: 'tab3',
        redirectTo: 'progress',
        pathMatch: 'full',
      },
      {
        path: '',
        redirectTo: 'play',
        pathMatch: 'full',
      },
    ],
  },
  {
    path: '',
    redirectTo: '/tabs/play',
    pathMatch: 'full',
  },
];
