import { TestBed } from '@angular/core/testing';
import { InstallGuideService } from './install-guide.service';

describe('InstallGuideService', () => {
  let modes: MediaQueryList[];

  beforeEach(() => {
    modes = [
      window.matchMedia('(display-mode: standalone)'),
      window.matchMedia('(display-mode: minimal-ui)'),
      window.matchMedia('(display-mode: fullscreen)')
    ];
    spyOn(window, 'matchMedia').and.callFake((query: string) => {
      const mode = modes.find((item) => item.media === query);
      if (!mode) {
        throw new Error(`Unexpected media query: ${query}`);
      }
      return mode;
    });
    spyOn(Storage.prototype, 'getItem').and.returnValue(null);
    spyOn(Storage.prototype, 'setItem');
    TestBed.configureTestingModule({});
  });

  it('tracks changes between browser and standalone display modes', () => {
    const matches = spyOnProperty(modes[0], 'matches', 'get').and.returnValue(false);
    const service = TestBed.inject(InstallGuideService);
    expect(service.installedMode()).toBeFalse();
    matches.and.returnValue(true);
    modes[0].dispatchEvent(new Event('change'));
    expect(service.installedMode()).toBeTrue();
  });

  it('persists dismissal and restores it on the next visit', () => {
    const service = TestBed.inject(InstallGuideService);
    expect(service.dismissed()).toBeFalse();
    service.dismiss();
    expect(service.dismissed()).toBeTrue();
    expect(localStorage.setItem).toHaveBeenCalledWith('bora-frango-install-guide-dismissed', 'true');
    TestBed.resetTestingModule();
    (localStorage.getItem as jasmine.Spy).and.returnValue('true');
    expect(TestBed.inject(InstallGuideService).dismissed()).toBeTrue();
  });
});
