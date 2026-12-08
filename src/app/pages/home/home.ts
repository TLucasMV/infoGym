import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { WorkoutStore } from '../../core/workout-store.service';
import { weeklyStreak } from '../../core/weekly-streak';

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

  streak() {
    return weeklyStreak(this.store.completedWorkouts());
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
