import { Component, inject, signal } from '@angular/core';
import { Api, errorMessage, formValues } from './api';

@Component({
  selector: 'app-access',
  standalone: true,
  template: `
    <section class="panel mx-auto max-w-xl">
      <div class="mb-5 flex flex-wrap gap-2">
        <button type="button" [class.secondary]="registering()" (click)="setRegistration(false)">Sign in</button>
        <button type="button" [class.secondary]="!registering()" (click)="setRegistration(true)">Register</button>
      </div>
      <h2>{{ registering() ? 'Create an account' : 'Sign in' }}</h2>
      @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
      @if (notice()) { <p role="status" class="notice">{{ notice() }}</p> }
      <form class="grid gap-4" (submit)="submit($event)">
        @if (registering()) {
          <label>Account type
            <select name="role" [value]="role()" (change)="setRole($event)">
              <option value="APPLICANT">Parent or applicant</option>
              <option value="INSTITUTION">School or college</option>
            </select>
          </label>
          <label>Full name<input name="name" autocomplete="name" required maxlength="160"></label>
          @if (role() === 'INSTITUTION') {
            <label>Institution name<input name="institutionName" autocomplete="organization" required maxlength="200"></label>
            <label>Institution type
              <select name="institutionType"><option value="SCHOOL">School</option><option value="COLLEGE">College</option></select>
            </label>
          }
        }
        <label>Email<input type="email" name="email" autocomplete="email" required maxlength="254"></label>
        <label>Password
          <input type="password" name="password" [attr.autocomplete]="registering() ? 'new-password' : 'current-password'"
            required [attr.minlength]="registering() ? 12 : null" maxlength="128">
        </label>
        @if (registering()) { <p class="text-sm text-slate-600">Use at least 12 characters.</p> }
        <button type="submit" class="justify-self-start" [disabled]="working()">{{ registering() ? 'Create account' : 'Sign in' }}</button>
      </form>
    </section>
  `,
})
export class Access {
  private readonly api = inject(Api);
  readonly registering = signal(false);
  readonly role = signal('APPLICANT');
  readonly error = signal('');
  readonly notice = signal('');
  readonly working = signal(false);

  setRegistration(value: boolean) {
    this.registering.set(value);
    this.error.set('');
    this.notice.set('');
  }

  setRole(event: Event) {
    this.role.set((event.target as HTMLSelectElement).value);
  }

  async submit(event: SubmitEvent) {
    const input = formValues(event);
    this.error.set('');
    this.notice.set('');
    this.working.set(true);
    try {
      if (this.registering()) {
        await this.api.request('/auth/register', { method: 'POST', body: input, auth: false });
        this.registering.set(false);
        this.notice.set(input['role'] === 'INSTITUTION'
          ? 'Registration received. Sign in to check your approval status.'
          : 'Your account is ready. Sign in to continue.');
      } else {
        await this.api.login(input);
      }
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.working.set(false); }
  }
}
