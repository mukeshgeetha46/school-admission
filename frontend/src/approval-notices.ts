import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { Api, errorMessage, type Page } from './api';

type ApprovalNotice = {
  id: string;
  createdAt: string;
  application: { id: string; studentName: string; institution: { name: string } };
};

@Component({
  selector: 'app-approval-notices',
  standalone: true,
  imports: [DatePipe],
  template: `
    @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
    @if (items().length) {
      <ul role="list" class="grid gap-4 xl:grid-cols-2">
        @for (item of items(); track item.id) {
          <li class="panel">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <h2 class="mb-1 break-words">{{ item.application.studentName }}</h2>
                <p class="break-words text-sm text-slate-600">{{ item.application.institution.name }}</p>
              </div>
              <span class="status-pill" data-status="APPROVED">Approved</span>
            </div>
            <p class="mb-4 mt-3 text-sm text-slate-700">Approved {{ item.createdAt | date:'mediumDate':'UTC' }}</p>
            <div class="flex flex-wrap items-center gap-3">
              <button type="button" (click)="download(item)" [disabled]="downloading() === item.id">Download approval PDF</button>
              <a class="application-back" [href]="'#/applications/' + item.application.id">View application</a>
            </div>
          </li>
        }
      </ul>
    } @else if (loading()) {
      <p role="status" class="panel">Loading approval notices…</p>
    } @else if (!error()) {
      <p class="empty-state">Approval notices will appear here when an institution approves an application.</p>
    }
    @if (page() > 1 || more()) {
      <nav class="mt-4 flex justify-end gap-2" aria-label="Approval notice pages">
        @if (page() > 1) { <button type="button" class="secondary" (click)="load(page() - 1)">Previous</button> }
        @if (more()) { <button type="button" class="secondary" (click)="load(page() + 1)">Next</button> }
      </nav>
    }
  `,
})
export class ApprovalNotices {
  private readonly api = inject(Api);
  readonly items = signal<ApprovalNotice[]>([]);
  readonly page = signal(1);
  readonly more = signal(false);
  readonly loading = signal(true);
  readonly downloading = signal<string | null>(null);
  readonly error = signal('');
  private requestId = 0;

  constructor() {
    void this.load(1);
    const timer = setInterval(() => {
      if (this.page() === 1 && !this.loading()) void this.load(1);
    }, 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  async load(page: number) {
    const requestId = ++this.requestId;
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await this.api.request<Page<ApprovalNotice>>(`/applicant/approval-notices?page=${page}`);
      if (requestId !== this.requestId) return;
      this.items.set(result.items);
      this.page.set(page);
      this.more.set(result.hasMore);
    } catch (error) {
      if (requestId === this.requestId) this.error.set(errorMessage(error));
    } finally {
      if (requestId === this.requestId) this.loading.set(false);
    }
  }

  async download(item: ApprovalNotice) {
    this.downloading.set(item.id);
    this.error.set('');
    try { await this.api.download(`/applicant/approval-notices/${item.id}/letter`, 'admission-approval.pdf'); }
    catch (error) { this.error.set(errorMessage(error)); }
    finally { this.downloading.set(null); }
  }
}
