import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { App } from './app';
import { Component, signal } from '@angular/core';
import { InstallGuideService } from './core/install-guide.service';
import { WorkoutStore } from './core/workout-store.service';
import { SyncService } from './core/sync.service';
import { UpdateGuard } from './core/update-guard.service';

@Component({ template: '' })
class NavigationTestPage {}

describe('App', () => {
  let versionUpdates: Subject<VersionEvent>;
  let updates: { isEnabled: boolean; versionUpdates: Subject<VersionEvent>; checkForUpdate: jasmine.Spy };
  let installGuide: { installedMode: ReturnType<typeof signal<boolean>>; dismissed: ReturnType<typeof signal<boolean>>; dismiss: jasmine.Spy };

  beforeEach(async () => {
    versionUpdates = new Subject<VersionEvent>();
    sessionStorage.removeItem('bora-frango-updated');
    updates = { isEnabled: true, versionUpdates, checkForUpdate: jasmine.createSpy().and.resolveTo(false) };
    installGuide = {
      installedMode: signal(false),
      dismissed: signal(false),
      dismiss: jasmine.createSpy('dismiss')
    };
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]), { provide: SwUpdate, useValue: updates },
        { provide: InstallGuideService, useValue: installGuide }
      ]
    }).compileComponents();
  });

  it('renders the application shell', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('.brand')?.textContent).toContain('BORA FRANGO!');
    expect(compiled.querySelector('.brand')?.getAttribute('href')).toBe('/');
    expect(compiled.querySelector('.streak')?.getAttribute('aria-label')).toBe('Sequência semanal: 0 semanas');
    expect(compiled.querySelectorAll('.bottom-nav a').length).toBe(4);
    expect(compiled.querySelector('.bottom-nav a[href="/"]')?.textContent).toContain('Início');
    expect(compiled.querySelector('.bottom-nav a[href="/settings"]')).toBeNull();
    expect(compiled.querySelector('.bottom-nav a[href="/library"]')?.textContent).toContain('Catálogos');
    expect(compiled.querySelector('.bottom-nav a[href="/social"]')).toBeNull();
  });

  it('shows only the first name, avatar and settings shortcut in the header', () => {
    const sync = TestBed.inject(SyncService);
    spyOn(TestBed.inject(WorkoutStore), 'initialize').and.resolveTo();
    spyOn(sync, 'initialize').and.resolveTo();
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.login-link')?.getAttribute('href')).toBe('/login');

    sync.userName.set('  Ana   Silva  ');
    fixture.detectChanges();
    const profile = fixture.nativeElement.querySelector('.profile-link') as HTMLElement;
    expect(profile.getAttribute('href')).toBe('/settings');
    expect(profile.getAttribute('aria-label')).toBe('Abrir conta e configurações: Ana');
    expect(profile.getAttribute('title')).toBe('Ana');
    expect(profile.querySelector('.profile-avatar')?.textContent).toContain('A');
    expect(profile.querySelector('.profile-name')?.textContent).toBe('Ana');
    expect(profile.querySelector('svg')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.login-link')).toBeNull();
    sync.userName.set('Bia');
    fixture.detectChanges();
    expect(profile.querySelector('.profile-name')?.textContent).toBe('Bia');
    expect(profile.querySelector('.profile-avatar')?.textContent).toBe('B');
  });

  it('only highlights Home on the home route', async () => {
    spyOn(TestBed.inject(WorkoutStore), 'initialize').and.resolveTo();
    spyOn(TestBed.inject(SyncService), 'initialize').and.resolveTo();
    const router = TestBed.inject(Router);
    router.resetConfig([
      { path: '', component: NavigationTestPage },
      { path: 'workout', component: NavigationTestPage }
    ]);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const home = fixture.nativeElement.querySelector('.bottom-nav a[href="/"]') as HTMLAnchorElement;
    await router.navigateByUrl('/');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(home.classList).toContain('active');
    await router.navigateByUrl('/workout');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(home.classList).not.toContain('active');
    expect(fixture.nativeElement.querySelector('.workout-nav').classList).toContain('active');
  });

  it('shows startup status without showing premature content', async () => {
    const store = TestBed.inject(WorkoutStore);
    const sync = TestBed.inject(SyncService);
    let finish!: () => void;
    spyOn(store, 'initialize').and.callFake(() => new Promise<void>(resolve => { finish = resolve; }));
    spyOn(sync, 'initialize').and.resolveTo();
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Preparando seus treinos e catálogos');
    expect(fixture.nativeElement.querySelector('router-outlet')).toBeNull();
    sync.online.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.sync-badge').getAttribute('aria-label')).toContain('Offline');
    expect(fixture.nativeElement.querySelector('.connection-notice')).toBeNull();
    store.ready.set(true);
    sync.online.set(true);
    sync.initializing.set(false);
    sync.state.set('syncing');
    sync.configured = true;
    sync.userName.set('Teste');
    finish();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.connection-notice')).toBeNull();
    expect(fixture.nativeElement.querySelector('.sync-badge').classList).toContain('pending');
    expect(fixture.nativeElement.querySelector('.sync-badge').getAttribute('aria-label')).toContain('Sincronização');
    expect(fixture.nativeElement.querySelector('router-outlet')).not.toBeNull();
  });

  it('shows an accessible Wi-Fi state without claiming unsynced data is synced', () => {
    const sync = TestBed.inject(SyncService);
    spyOn(TestBed.inject(WorkoutStore), 'initialize').and.resolveTo();
    spyOn(sync, 'initialize').and.resolveTo();
    const fixture = TestBed.createComponent(App);
    sync.online.set(true);
    sync.initializing.set(true);
    fixture.detectChanges();
    const badge = fixture.nativeElement.querySelector('.sync-badge') as HTMLElement;
    expect(badge.classList).toContain('pending');
    expect(badge.getAttribute('aria-label')).toContain('Conectando');
    expect(badge.textContent?.trim()).toBe('');
    expect(badge.getAttribute('href')).toBe('/settings');

    sync.initializing.set(false);
    sync.state.set('local');
    fixture.detectChanges();
    expect(badge.classList).toContain('disconnected');
    expect(badge.getAttribute('aria-label')).toContain('indisponível');
    expect(badge.querySelectorAll('path').length).toBe(2);

    sync.configured = true;
    sync.userName.set('Teste');
    sync.state.set('error');
    fixture.detectChanges();
    expect(badge.classList).toContain('disconnected');
    expect(badge.getAttribute('aria-label')).toContain('Erro');

    sync.state.set('syncing');
    fixture.detectChanges();
    expect(badge.classList).toContain('pending');
    expect(badge.querySelectorAll('path').length).toBe(1);

    sync.state.set('synced');
    sync.queuedCount.set(2);
    fixture.detectChanges();
    expect(badge.classList).toContain('pending');
    expect(badge.getAttribute('aria-label')).toContain('pendente');

    sync.queuedCount.set(0);
    fixture.detectChanges();
    expect(badge.classList).not.toContain('pending');
    expect(badge.classList).not.toContain('disconnected');
    expect(badge.getAttribute('aria-label')).toBe('Sincronizado.');

    sync.online.set(false);
    fixture.detectChanges();
    expect(badge.classList).toContain('disconnected');
    expect(badge.getAttribute('aria-label')).toContain('Offline');
    expect(badge.querySelectorAll('path').length).toBe(2);
  });

  it('checks on startup and return, and reloads a ready version when safe', async () => {
    const store = TestBed.inject(WorkoutStore);
    spyOn(store, 'initialize').and.resolveTo();
    spyOn(TestBed.inject(SyncService), 'initialize').and.resolveTo();
    store.ready.set(true);
    spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    const fixture = TestBed.createComponent(App);
    const reload = spyOn(fixture.componentInstance, 'reload');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    await fixture.whenStable();
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(2);
    versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'new' } });
    fixture.detectChanges();
    expect(reload).not.toHaveBeenCalled();
    versionUpdates.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old' },
      latestVersion: { hash: 'new' }
    });
    fixture.detectChanges();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('bora-frango-updated')).toBe('1');
    fixture.destroy();
    expect(versionUpdates.observed).toBeFalse();
  });

  it('waits for the active workout and editor to close before reloading', async () => {
    const store = TestBed.inject(WorkoutStore);
    spyOn(store, 'initialize').and.resolveTo();
    spyOn(TestBed.inject(SyncService), 'initialize').and.resolveTo();
    spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    store.ready.set(true);
    store.workouts.set([{
      id: 'active', gymId: '', kind: 'strength', status: 'active', startedAt: '', updatedAt: '',
      exercises: [], note: '', imageIds: []
    }]);
    const editing = signal(true);
    TestBed.runInInjectionContext(() => TestBed.inject(UpdateGuard).register(() => editing()));
    const fixture = TestBed.createComponent(App);
    const reload = spyOn(fixture.componentInstance, 'reload');
    fixture.detectChanges();
    await fixture.whenStable();
    versionUpdates.next({ type: 'VERSION_READY', currentVersion: { hash: 'old' }, latestVersion: { hash: 'new' } });
    fixture.detectChanges();
    expect(reload).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.update-notice')?.textContent).toContain('treino ou editor');
    store.workouts.set([]);
    fixture.detectChanges();
    expect(reload).not.toHaveBeenCalled();
    editing.set(false);
    fixture.detectChanges();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('waits until the app is visible to apply an update', async () => {
    const store = TestBed.inject(WorkoutStore);
    spyOn(store, 'initialize').and.resolveTo();
    spyOn(TestBed.inject(SyncService), 'initialize').and.resolveTo();
    store.ready.set(true);
    let visibility: DocumentVisibilityState = 'hidden';
    spyOnProperty(document, 'visibilityState', 'get').and.callFake(() => visibility);
    const fixture = TestBed.createComponent(App);
    const reload = spyOn(fixture.componentInstance, 'reload');
    fixture.detectChanges();
    await fixture.whenStable();
    versionUpdates.next({ type: 'VERSION_READY', currentVersion: { hash: 'old' }, latestVersion: { hash: 'new' } });
    fixture.detectChanges();
    expect(reload).not.toHaveBeenCalled();
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reports blocked update confirmation storage and retries without losing the ready update', async () => {
    const store = TestBed.inject(WorkoutStore);
    spyOn(store, 'initialize').and.resolveTo();
    spyOn(TestBed.inject(SyncService), 'initialize').and.resolveTo();
    spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    spyOn(console, 'error');
    store.ready.set(true);
    const fixture = TestBed.createComponent(App);
    const reload = spyOn(fixture.componentInstance, 'reload');
    fixture.detectChanges();
    await fixture.whenStable();
    const save = spyOn(Storage.prototype, 'setItem').and.throwError('Storage unavailable');
    versionUpdates.next({ type: 'VERSION_READY', currentVersion: { hash: 'old' }, latestVersion: { hash: 'new' } });
    fixture.detectChanges();
    expect(reload).not.toHaveBeenCalled();
    expect(fixture.componentInstance.updateError()).toContain('Não foi possível preparar');
    save.and.callThrough();
    fixture.componentInstance.retryUpdate();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('shows the update confirmation for five seconds after reloading', fakeAsync(() => {
    spyOn(TestBed.inject(WorkoutStore), 'initialize').and.resolveTo();
    spyOn(TestBed.inject(SyncService), 'initialize').and.resolveTo();
    sessionStorage.setItem('bora-frango-updated', '1');
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.update-notice')?.textContent).toContain('atualizado');
    expect(sessionStorage.getItem('bora-frango-updated')).toBeNull();
    tick(4999);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.update-notice')).not.toBeNull();
    tick(1);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.update-notice')).toBeNull();
    fixture.destroy();
  }));

  it('reports update-check failures and permits retrying', async () => {
    spyOn(TestBed.inject(WorkoutStore), 'initialize').and.resolveTo();
    spyOn(TestBed.inject(SyncService), 'initialize').and.resolveTo();
    spyOn(console, 'error');
    updates.checkForUpdate.and.rejectWith(new Error('offline'));
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível verificar');
    updates.checkForUpdate.and.resolveTo(false);
    fixture.nativeElement.querySelector('[role="alert"] button').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.updateError()).toBe('');
  });

  it('does not show an update prompt when the service worker is disabled', () => {
    updates.isEnabled = false;
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    versionUpdates.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old' },
      latestVersion: { hash: 'new' }
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.update-notice')).toBeNull();
  });

  it('shows the installation guide only in browser mode until dismissed', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.install-notice')).not.toBeNull();
    const links = fixture.nativeElement.querySelectorAll('.install-actions a') as NodeListOf<HTMLAnchorElement>;
    expect(links.length).toBe(2);
    expect(links[0].getAttribute('href')).toContain('#install-ios');
    expect(links[1].getAttribute('href')).toContain('#install-android');
    fixture.nativeElement.querySelector('.install-notice button').click();
    expect(installGuide.dismiss).toHaveBeenCalled();

    installGuide.dismissed.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.install-notice')).toBeNull();
    installGuide.dismissed.set(false);
    installGuide.installedMode.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.install-notice')).toBeNull();
  });
});
