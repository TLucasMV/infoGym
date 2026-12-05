import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { App } from './app';

describe('App', () => {
  let versionUpdates: Subject<VersionEvent>;
  let updates: { isEnabled: boolean; versionUpdates: Subject<VersionEvent> };

  beforeEach(async () => {
    versionUpdates = new Subject<VersionEvent>();
    updates = { isEnabled: true, versionUpdates };
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), { provide: SwUpdate, useValue: updates }]
    }).compileComponents();
  });

  it('renders the application shell', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('.brand')?.textContent).toContain('BORA FRANGO!');
    expect(compiled.querySelectorAll('.bottom-nav a').length).toBe(5);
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
});
