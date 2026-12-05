import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SettingsPage } from './settings';

describe('Settings installation guide', () => {
  it('opens the requested platform instructions when navigating within settings', async () => {
    const fragment = new BehaviorSubject<string | null>(null);
    TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [{ provide: ActivatedRoute, useValue: { fragment, snapshot: { fragment: null } } }]
    });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();

    fragment.next('install-ios');
    const ios = fixture.nativeElement.querySelector('#install-ios') as HTMLDetailsElement;
    const android = fixture.nativeElement.querySelector('#install-android') as HTMLDetailsElement;
    expect(ios.open).toBeTrue();
    expect(android.open).toBeFalse();

    fragment.next('install-android');
    expect(android.open).toBeTrue();
  });
});
