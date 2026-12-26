import { Component, effect, inject, input, output, signal } from '@angular/core';
import { Api, errorMessage, type Account, type Institution, type Page } from './api';
import { AdminApplications } from './admin-applications';
import { statusLabel, type Application } from './models';
import type { AdminPage } from './navigation';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [AdminApplications],
  template: `
    <div class="space-y-6">
      @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
      @if (mode() === 'overview') {
        @if (counts(); as totals) {
          <dl class="grid gap-3 sm:grid-cols-3">
            <div class="metric-card"><dt><span aria-hidden="true">▥</span> Institutions</dt><dd>{{ totals.institutions }}</dd></div>
            <div class="metric-card"><dt><span aria-hidden="true">▤</span> Applications</dt><dd>{{ totals.applications }}</dd></div>
            <div class="metric-card"><dt><span aria-hidden="true">♙</span> Admitted students</dt><dd>{{ totals.students }}</dd></div>
          </dl>
        } @else if (!error()) { <p class="panel" role="status">Loading dashboard counts…</p> }
        <div class="grid items-start gap-5 xl:grid-cols-2">
          <section class="panel">
            <div class="section-heading"><h2>Pending registrations</h2><button class="secondary" type="button" (click)="openPage.emit('registrations')">View registrations</button></div>
            <ul class="divide-y divide-slate-100">
              @for (item of pending(); track item.id) {
                <li class="dashboard-row"><div><strong>{{ item.name }}</strong><p>{{ label(item.type) }}</p></div><span class="status-pill" data-status="PENDING">Pending</span></li>
              } @empty {
                <li class="empty-state">{{ loadingOverview() ? 'Loading registrations…' : error() ? 'Registrations unavailable.' : 'No registrations are waiting for review.' }}</li>
              }
            </ul>
          </section>
          <section class="panel">
            <div class="section-heading"><h2>Recent applications</h2><button class="secondary" type="button" (click)="openPage.emit('all-applications')">View applications</button></div>
            <ul class="divide-y divide-slate-100">
              @for (item of recent(); track item.id) {
                <li class="dashboard-row"><div><strong>{{ item.studentName }}</strong><p>{{ item.institution.name }}</p></div><span class="status-pill" [attr.data-status]="item.status">{{ label(item.status) }}</span></li>
              } @empty {
                <li class="empty-state">{{ loadingOverview() ? 'Loading applications…' : error() ? 'Applications unavailable.' : 'No applications yet.' }}</li>
              }
            </ul>
          </section>
        </div>
      }
      @if (mode() === 'registrations') {
      <section class="panel">
        <h2>Registered institutions</h2>
        <ul class="divide-y divide-slate-200">
          @for (item of institutions(); track item.id) {
            <li class="flex flex-wrap items-center justify-between gap-3 py-3">
              <div class="min-w-0"><strong class="break-words">{{ item.name }}</strong><p class="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">{{ label(item.type) }} <span class="status-pill" [attr.data-status]="item.status">{{ label(item.status) }}</span></p></div>
              <div class="flex flex-wrap gap-2">
                @if (item.status !== 'APPROVED') {
                  <button type="button" (click)="review(item, 'APPROVED')" [disabled]="working()">Approve</button>
                }
                @if (item.status === 'PENDING') {
                  <button type="button" class="secondary" (click)="review(item, 'REJECTED')" [disabled]="working()">Reject</button>
                }
                @if (item.status === 'APPROVED' || item.status === 'REJECTED') {
                  <button type="button" class="secondary" (click)="review(item, 'DISABLED')" [disabled]="working()">Disable</button>
                }
              </div>
            </li>
          } @empty { <li class="py-3 text-slate-600">No institutions on this page.</li> }
        </ul>
        <div class="flex gap-2">
          @if (institutionPage() > 1) { <button class="secondary" (click)="loadInstitutions(institutionPage() - 1)">Previous</button> }
          @if (moreInstitutions()) { <button class="secondary" (click)="loadInstitutions(institutionPage() + 1)">Next</button> }
        </div>
      </section>
      }
      @if (mode() === 'users') {
      <section class="panel">
        <h2>User accounts</h2>
        <ul class="divide-y divide-slate-200">
          @for (user of users(); track user.id) {
            <li class="flex flex-wrap items-center justify-between gap-3 py-3">
              <div><strong>{{ user.name }}</strong><p class="break-all text-sm text-slate-600">{{ user.email }} · {{ user.role }} · {{ user.isActive ? 'Active' : 'Disabled' }}</p></div>
              @if (user.id !== api.user()?.id) {
                <button type="button" class="secondary" (click)="toggle(user)" [disabled]="working()">{{ user.isActive ? 'Disable account' : 'Enable account' }}</button>
              }
            </li>
          } @empty { <li class="py-3 text-slate-600">No users on this page.</li> }
        </ul>
        <div class="flex gap-2">
          @if (userPage() > 1) { <button class="secondary" (click)="loadUsers(userPage() - 1)">Previous</button> }
          @if (moreUsers()) { <button class="secondary" (click)="loadUsers(userPage() + 1)">Next</button> }
        </div>
      </section>
      }
      @if (mode() === 'all-applications') { <app-admin-applications /> }
    </div>
  `,
})
export class Admin {
  readonly api = inject(Api);
  readonly mode = input.required<AdminPage>();
  readonly openPage = output<AdminPage>();
  readonly label = statusLabel;
  readonly pending = signal<Institution[]>([]);
  readonly recent = signal<Application[]>([]);
  readonly loadingOverview = signal(true);
  readonly institutions = signal<Institution[]>([]);
  readonly users = signal<Account[]>([]);
  readonly institutionPage = signal(1);
  readonly userPage = signal(1);
  readonly moreInstitutions = signal(false);
  readonly moreUsers = signal(false);
  readonly error = signal('');
  readonly working = signal(false);
  readonly counts = signal<{ institutions: number; applications: number; students: number } | null>(null);

  constructor() {
    effect(() => {
      this.error.set('');
      switch (this.mode()) {
        case 'overview': void this.loadOverview(); break;
        case 'registrations': void this.loadInstitutions(1); break;
        case 'users': void this.loadUsers(1); break;
      }
    });
  }

  private async loadOverview() {
    this.loadingOverview.set(true);
    try {
      const [counts, pending, recent] = await Promise.all([
        this.api.request<{ institutions: number; applications: number; students: number }>('/admin/dashboard'),
        this.api.request<Page<Institution>>('/admin/institutions?status=PENDING&limit=5'),
        this.api.request<Page<Application>>('/admin/applications?limit=5'),
      ]);
      this.counts.set(counts);
      this.pending.set(pending.items);
      this.recent.set(recent.items);
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.loadingOverview.set(false); }
  }

  async loadInstitutions(page: number) {
    try {
      const result = await this.api.request<Page<Institution>>(`/admin/institutions?page=${page}`);
      this.institutions.set(result.items);
      this.moreInstitutions.set(result.hasMore);
      this.institutionPage.set(page);
    } catch (error) { this.error.set(errorMessage(error)); }
  }

  async loadUsers(page: number) {
    try {
      const result = await this.api.request<Page<Account>>(`/admin/users?page=${page}`);
      this.users.set(result.items);
      this.moreUsers.set(result.hasMore);
      this.userPage.set(page);
    } catch (error) { this.error.set(errorMessage(error)); }
  }

  async review(institution: Institution, status: 'APPROVED' | 'REJECTED' | 'DISABLED') {
    this.working.set(true);
    this.error.set('');
    try {
      await this.api.request(`/admin/institutions/${institution.id}/status`, { method: 'PATCH', body: { status } });
      await this.loadInstitutions(this.institutionPage());
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.working.set(false); }
  }

  async toggle(user: Account) {
    this.working.set(true);
    this.error.set('');
    try {
      await this.api.request(`/admin/users/${user.id}`, { method: 'PATCH', body: { isActive: !user.isActive } });
      await this.loadUsers(this.userPage());
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.working.set(false); }
  }
}
