import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { WorkoutStore } from '../../core/workout-store.service';

@Component({
  selector: 'app-home',
  imports: [CommonModule, RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.scss'
})
export class Home {
  readonly store = inject(WorkoutStore);

  recommendation() {
    return this.store.nextTrainingRecommendation();
  }

  strengthGroups(workout: { trainingGroupIds?: string[] }): string {
    return (
      workout.trainingGroupIds
        ?.map((id) => this.store.trainingGroup(id)?.name)
        .filter(Boolean)
        .join(' + ') || 'Treino livre'
    );
  }
}
