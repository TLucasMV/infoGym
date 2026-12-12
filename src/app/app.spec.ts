import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { App } from './app';
import { signal } from '@angular/core';
import { InstallGuideService } from './core/install-guide.service';
import { WorkoutStore } from './core/workout-store.service';
import { SyncService } from './core/sync.service';

describe('App', () => {
  let versionUpdates: Subject<VersionEvent>;
  let updates: { isEnabled: boolean; versionUpdates: Subject<VersionEvent> };
  let installGuide: { installedMode: ReturnType<typeof signal<boolean>>; dismissed: ReturnType<typeof signal<boolean>>; dismiss: jasmine.Spy };

  beforeEach(async () => {
    versionUpdates = new Subject<VersionEvent>();
    updates = { isEnabled: true, versionUpdates };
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
    expect(compiled.querySelectorAll('.bottom-nav a').length).toBe(3);
    expect(compiled.querySelector('.bottom-nav a[href="/"]')).toBeNull();
    expect(compiled.querySelector('.bottom-nav a[href="/settings"]')).toBeNull();
    expect(compiled.querySelector('.bottom-nav a[href="/library"]')?.textContent).toContain('Catálogos');
    expect(compiled.querySelector('.bottom-nav a[href="/social"]')).toBeNull();
  });

  it('shows the signed-in account name, avatar and settings shortcut in the header', () => {
    const sync = TestBed.inject(SyncService);
    spyOn(TestBed.inject(WorkoutStore), 'initialize').and.resolveTo();
    spyOn(sync, 'initialize').and.resolveTo();
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.login-link')?.getAttribute('href')).toBe('/login');

    sync.userName.set('Ana Silva');
    fixture.detectChanges();
    const profile = fixture.nativeElement.querySelector('.profile-link') as HTMLElement;
    expect(profile.getAttribute('href')).toBe('/settings');
    expect(profile.getAttribute('aria-label')).toContain('Ana Silva');
    expect(profile.querySelector('.profile-avatar')?.textContent).toContain('A');
    expect(profile.querySelector('.profile-name')?.textContent).toContain('Ana Silva');
    expect(profile.querySelector('svg')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.login-link')).toBeNull();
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

  it('offers an update only when a new version is ready', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'new' } });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.update-notice')).toBeNull();

    versionUpdates.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old' },
      latestVersion: { hash: 'new' }
    });
    fixture.detectChanges();
    const notice = fixture.nativeElement.querySelector('.update-notice') as HTMLElement;
    expect(notice.textContent).toContain('Salve suas alterações');
    expect(notice.getBoundingClientRect().top).toBeLessThan(32);
    const reload = spyOn(fixture.componentInstance, 'reload');
    notice.querySelector('button')!.click();
    expect(reload).toHaveBeenCalled();
    fixture.destroy();
    expect(versionUpdates.observed).toBeFalse();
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
