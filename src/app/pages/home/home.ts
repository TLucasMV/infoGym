import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { WorkoutStore } from '../../core/workout-store.service';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.scss'
})
export class Home {
  readonly store = inject(WorkoutStore);
  private readonly weightFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

  recommendation() {
    return this.store.nextTrainingRecommendation();
  }

  formatWeight(weight: number): string {
    return this.weightFormat.format(weight);
  }
}
