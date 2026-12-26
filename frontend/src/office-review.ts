import { Component, inject, input, signal, type OnInit } from '@angular/core';
import { Api, errorMessage, formValues } from './api';
import type { Application } from './models';

type Review = {
  registrationFee: string | null;
  committeeReport: string | null;
  principalSignature: string | null;
};

@Component({
  selector: 'app-office-review',
  standalone: true,
  template: `
        <section class="panel">
          <h2>For office use</h2>
          @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
          @if (saved()) { <p role="status" class="notice">Office review saved.</p> }
          @if (loaded()) {
            <form class="grid gap-3" (submit)="save($event)">
              <label>Registration fee
                <input name="registrationFee" type="number" min="0" max="9999999999.99" step="0.01" [value]="review()?.registrationFee ?? ''">
              </label>
              <label>Principal signature (typed)
                <input name="principalSignature" maxlength="160" [value]="review()?.principalSignature ?? ''">
              </label>
              <label>Report of admission committee
                <textarea name="committeeReport" rows="4" maxlength="4000" [value]="review()?.committeeReport ?? ''"></textarea>
              </label>
              <div><button type="submit" [disabled]="saving()">Save office review</button></div>
            </form>
          } @else if (loading()) {
            <p role="status" class="text-sm text-slate-600">Loading office review…</p>
          } @else {
            <button type="button" class="secondary" (click)="load()">Retry</button>
          }
        </section>
  `,
})
export class OfficeReview implements OnInit {
  private readonly api = inject(Api);
  readonly application = input.required<Application>();
  readonly review = signal<Review | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly error = signal('');

  ngOnInit() { void this.load(); }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await this.api.request<{ review: Review | null }>(
        `/institution/applications/${this.application().id}/office-review`,
      );
      this.review.set(result.review);
      this.loaded.set(true);
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.loading.set(false); }
  }

  async save(event: SubmitEvent) {
    const body = formValues(event);
    this.saving.set(true);
    this.saved.set(false);
    this.error.set('');
    try {
      const result = await this.api.request<{ review: Review }>(
        `/institution/applications/${this.application().id}/office-review`, { method: 'PUT', body },
      );
      this.review.set(result.review);
      this.saved.set(true);
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.saving.set(false); }
  }
}
