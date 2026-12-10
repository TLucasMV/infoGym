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
    expect(compiled.querySelectorAll('.bottom-nav a').length).toBe(6);
    expect(compiled.querySelector('.bottom-nav a[href="/social"]')?.textContent).toContain('Social');
  });

  it('shows startup, offline and synchronization status without showing premature content', async () => {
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
    expect(fixture.nativeElement.textContent).toContain('Você está offline');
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
    expect(fixture.nativeElement.querySelector('.sync-badge').textContent).toContain('Sincronizando');
    expect(fixture.nativeElement.querySelector('router-outlet')).not.toBeNull();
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
