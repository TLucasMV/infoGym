import { Component, input } from '@angular/core';

@Component({
  selector: 'app-loading-indicator',
  template: `
    <div class="loading-indicator" role="status">
      <span class="loading-spinner" aria-hidden="true"></span>
      <span>{{ message() }}</span>
    </div>
  `
})
export class LoadingIndicator {
  readonly message = input('Carregando...');
}
