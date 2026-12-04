import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { SyncService } from '../../core/sync.service';

@Component({
  selector: 'app-login',
  imports: [CommonModule, RouterLink],
  templateUrl: './login.html',
  styleUrl: './login.scss'
})
export class LoginPage {
  readonly sync = inject(SyncService);
  readonly busy = signal(false);
  readonly message = signal('');

  async signIn(): Promise<void> {
    this.busy.set(true);
    this.message.set('');
    try {
      await this.sync.signInWithGoogle();
      this.message.set('Conta conectada com sucesso.');
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : 'Não foi possível entrar.');
    } finally {
      this.busy.set(false);
    }
  }
}
