import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { WorkoutStore } from '../../core/workout-store.service';
import { Home } from './home';

describe('Home', () => {
  it('shows only the workout action and next focus, including on Monday', () => {
    TestBed.configureTestingModule({ imports: [Home], providers: [provideRouter([])] });
    const store = TestBed.inject(WorkoutStore);
    spyOn(store, 'nextTrainingRecommendation').and.returnValue({
      isMonday: true, group: { id: 'chest', name: 'Peito', regions: [], createdAt: '' },
      missingRegions: [], reason: 'Próximo grupo'
    });
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('Tá pronto, franguinho?');
    expect(page.textContent).toContain('PRÓXIMO FOCO');
    expect(page.querySelector('a[href="/workout"]')?.textContent).toContain('Começar treino');
    expect(page.textContent).not.toContain('Treinos recentes');
    expect(page.textContent).not.toContain('SEQUÊNCIA SEMANAL');
    expect(page.textContent).not.toContain('FECHAMENTO SEMANAL');
  });
});
