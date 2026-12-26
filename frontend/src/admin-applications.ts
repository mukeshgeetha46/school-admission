import { Component, inject, signal } from '@angular/core';
import { Api, errorMessage, type Page } from './api';
import { Documents } from './documents';
import { statusLabel, type Application } from './models';

@Component({
  selector: 'app-admin-applications',
  standalone: true,
  imports: [Documents],
  template: `
    <section class="panel">
      <h2>Application register</h2>
      @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
      <ul class="divide-y divide-slate-200">
        @for (item of items(); track item.id) {
          <li class="py-3">
            <strong>{{ item.studentName }}</strong>
            <p class="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              {{ item.institution.name }} · {{ label(item.source) }}
              <span class="status-pill" [attr.data-status]="item.status">{{ label(item.status) }}</span>
            </p>
            <app-documents [applicationId]="item.id" [documents]="item.documents" />
          </li>
        } @empty { <li class="py-3 text-slate-600">No applications on this page.</li> }
      </ul>
      <div class="flex gap-2">
        @if (page() > 1) { <button class="secondary" (click)="load(page() - 1)">Previous</button> }
        @if (more()) { <button class="secondary" (click)="load(page() + 1)">Next</button> }
      </div>
    </section>
  `,
})
export class AdminApplications {
  private readonly api = inject(Api);
  readonly items = signal<Application[]>([]);
  readonly page = signal(1);
  readonly more = signal(false);
  readonly error = signal('');
  readonly label = statusLabel;

  constructor() { void this.load(1); }

  async load(page: number) {
    try {
      const result = await this.api.request<Page<Application>>(`/admin/applications?page=${page}`);
      this.items.set(result.items);
      this.page.set(page);
      this.more.set(result.hasMore);
    } catch (error) { this.error.set(errorMessage(error)); }
  }
}
