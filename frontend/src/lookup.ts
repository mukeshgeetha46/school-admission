import { Component, inject, signal } from '@angular/core';
import { Api, errorMessage, formValues, type Institution, type Page } from './api';
import { DailyTimeline, type DailyRecord } from './daily-timeline';
import { statusLabel } from './models';

type LookupResult = Page<DailyRecord> & {
  institution: string; rollNumber: string; enrollmentStatus: string; admissionStatus: string;
};
type Identity = { institutionId: string; rollNumber: string; dateOfBirth: string };

@Component({
  selector: 'app-lookup',
  standalone: true,
  imports: [DailyTimeline],
  template: `
    <div class="space-y-4">
      <section class="panel">
        <h2>Student status lookup</h2>
        @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
        <form class="mb-4 flex flex-wrap items-end gap-2" (submit)="searchInstitutions($event)">
          <label class="grow">Find your institution<input name="search" type="search" maxlength="100"></label>
          <button class="secondary" type="submit" [disabled]="working()">Search institutions</button>
        </form>
        <form class="grid gap-3 sm:grid-cols-2" (submit)="submit($event)">
          <label class="sm:col-span-2">Institution
            <select name="institutionId" required>
              <option value="">Choose an institution</option>
              @for (institution of institutions(); track institution.id) {
                <option [value]="institution.id">{{ institution.name }} · {{ label(institution.type) }}</option>
              }
            </select>
          </label>
          @if (moreInstitutions()) { <button class="secondary justify-self-start sm:col-span-2" type="button" (click)="loadInstitutions(institutionPage() + 1)" [disabled]="working()">Load more institutions</button> }
          <label>Roll number<input required name="rollNumber" inputmode="numeric" maxlength="32"></label>
          <label>Date of birth<input required name="dateOfBirth" type="date"></label>
          <button type="submit" class="justify-self-start" [disabled]="working()">Look up status</button>
        </form>
      </section>
      @if (result(); as found) {
        <section class="panel">
          <h2>{{ found.institution }} · Roll {{ found.rollNumber }}</h2>
          <dl class="mb-4 grid grid-cols-2 gap-3">
            <div><dt class="text-sm text-slate-600">Admission</dt><dd>{{ label(found.admissionStatus) }}</dd></div>
            <div><dt class="text-sm text-slate-600">Enrollment</dt><dd>{{ label(found.enrollmentStatus) }}</dd></div>
          </dl>
          <h3>Daily details</h3>
          <app-daily-timeline [records]="found.items" />
          <div class="mt-3 flex gap-2">
            @if (page() > 1) { <button class="secondary" (click)="move(page() - 1)" [disabled]="working()">Newer records</button> }
            @if (found.hasMore) { <button class="secondary" (click)="move(page() + 1)" [disabled]="working()">Older records</button> }
          </div>
        </section>
      }
    </div>
  `,
})
export class Lookup {
  private readonly api = inject(Api);
  private identity: Identity | null = null;
  private search = '';
  readonly label = statusLabel;
  readonly result = signal<LookupResult | null>(null);
  readonly page = signal(1);
  readonly institutions = signal<Institution[]>([]);
  readonly institutionPage = signal(1);
  readonly moreInstitutions = signal(false);
  readonly working = signal(false);
  readonly error = signal('');

  constructor() { void this.loadInstitutions(1); }

  searchInstitutions(event: SubmitEvent) {
    this.search = String(formValues(event)['search'] ?? '');
    void this.loadInstitutions(1);
  }

  async loadInstitutions(page: number) {
    this.working.set(true);
    this.error.set('');
    try {
      const query = new URLSearchParams({ page: String(page), search: this.search });
      const result = await this.api.request<Page<Institution>>(`/institutions?${query}`, { auth: false });
      this.institutions.update((items) => page === 1 ? result.items : [...items, ...result.items]);
      this.institutionPage.set(page);
      this.moreInstitutions.set(result.hasMore);
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.working.set(false); }
  }

  async submit(event: SubmitEvent) {
    const form = formValues(event);
    this.identity = {
      institutionId: String(form['institutionId']), rollNumber: String(form['rollNumber']), dateOfBirth: String(form['dateOfBirth']),
    };
    await this.move(1);
  }

  async move(page: number) {
    if (!this.identity) return;
    this.working.set(true);
    this.error.set('');
    this.result.set(null);
    try {
      const result = await this.api.request<LookupResult>('/lookup', {
        method: 'POST', body: { ...this.identity, page }, auth: false,
      });
      this.result.set(result);
      this.page.set(page);
    } catch (error) {
      this.error.set(errorMessage(error));
      this.identity = null;
    } finally { this.working.set(false); }
  }
}
