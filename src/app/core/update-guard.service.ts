import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class UpdateGuard {
  private readonly blockers = signal<(() => boolean)[]>([]);
  readonly blocked = computed(() => this.blockers().some(blocker => blocker()));

  register(blocker: () => boolean): void {
    const destroyRef = inject(DestroyRef);
    this.blockers.update(blockers => [...blockers, blocker]);
    destroyRef.onDestroy(() => this.blockers.update(blockers => blockers.filter(item => item !== blocker)));
  }
}
