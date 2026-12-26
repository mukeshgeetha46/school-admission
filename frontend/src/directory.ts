import { Component, inject, input, signal } from '@angular/core';
import { Api, errorMessage, formValues, type Institution, type Page } from './api';

@Component({
  selector: 'app-directory',
  standalone: true,
  template: `
    <div class="space-y-5">
      <section class="panel" aria-label="Search institutions">
        <form class="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end" (submit)="search($event)">
          <label>Institution name<input name="search" maxlength="100" type="search" placeholder="Search by name"></label>
          <label>Institution type
            <select name="type"><option value="">All institutions</option><option value="SCHOOL">Schools</option><option value="COLLEGE">Colleges</option></select>
          </label>
          <button type="submit" [disabled]="loading()">Search</button>
        </form>
      </section>
      @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
      @if (items().length) {
        <ul role="list" aria-label="Institutions" class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          @for (item of items(); track item.id) {
            <li class="institution-card" [attr.data-type]="item.type">
              <div class="institution-card-banner" aria-hidden="true"><span class="institution-icon"></span></div>
              <div class="institution-card-info">
                <p class="institution-type">{{ item.type === 'SCHOOL' ? 'School' : 'College' }}</p>
                <h2 class="mb-0 break-words">{{ item.name }}</h2>
              </div>
              @if (canApply()) {
                <a class="institution-card-link" [href]="'#/institutions/' + item.id + '/apply'"
                  [attr.aria-label]="'Apply to ' + item.name">
                  Apply <span aria-hidden="true">→</span>
                </a>
              }
            </li>
          }
        </ul>
      } @else if (loading()) {
        <p class="panel" role="status">Loading institutions…</p>
      } @else if (!error()) {
        <p class="empty-state">No approved institutions match your search.</p>
      }
      @if (page() > 1 || more()) {
        <nav class="flex flex-wrap justify-end gap-2" aria-label="Institution pages">
          @if (page() > 1) { <button type="button" class="secondary" [disabled]="loading()" (click)="load(page() - 1)">Previous</button> }
          @if (more()) { <button type="button" class="secondary" [disabled]="loading()" (click)="load(page() + 1)">Next</button> }
        </nav>
      }
    </div>
  `,
})
export class Directory {
  readonly api = inject(Api);
  readonly canApply = input(false);
  readonly items = signal<Institution[]>([]);
  readonly page = signal(1);
  readonly more = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  private filter = new URLSearchParams();

  constructor() { void this.load(1); }

  search(event: SubmitEvent) {
    const { search, type } = formValues(event);
    const params = new URLSearchParams();
    if (search) params.set('search', String(search));
    if (type) params.set('type', String(type));
    this.filter = params;
    void this.load(1);
  }

  async load(page: number) {
    this.loading.set(true);
    this.error.set('');
    const query = new URLSearchParams(this.filter);
    query.set('page', String(page));
    try {
      const result = await this.api.request<Page<Institution>>(`/institutions?${query}`, { auth: false });
      this.items.set(result.items);
      this.page.set(page);
      this.more.set(result.hasMore);
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.loading.set(false); }
  }
}
