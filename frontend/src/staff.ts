import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { addressFields, feeFields, guardianFields, signatureField } from './admission-fields';
import { AcademicGroups } from './academic-groups';
import { Api, errorMessage, formValues, type Institution, type Page } from './api';
import { Documents } from './documents';
import { DailyEditor } from './daily-editor';
import { OfficeReview } from './office-review';
import { StudentRoster } from './student-roster';
import type { StaffPage } from './navigation';
import {
  academicOptions, statusLabel,
  type Academics, type Application, type Student,
} from './models';

@Component({
  selector: 'app-staff',
  standalone: true,
  imports: [DatePipe, Documents, DailyEditor, OfficeReview, AcademicGroups, StudentRoster],
  templateUrl: './staff.html',
})
export class Staff {
  private readonly api = inject(Api);
  readonly institution = input.required<Institution>();
  readonly mode = input.required<StaffPage>();
  readonly reviewId = input<string | null>(null);
  readonly academics = signal<Academics>({ classes: [], departments: [] });
  readonly loadingAcademics = signal(true);
  readonly options = computed(() => academicOptions(this.academics()));
  readonly applications = signal<Application[]>([]);
  private readonly loadedReview = signal<Application | null>(null);
  readonly application = computed(() => this.loadedReview()?.id === this.reviewId() ? this.loadedReview() : null);
  readonly reviewLoading = signal(false);
  readonly queueLoading = signal(true);
  readonly queueStatus = signal('');
  readonly queueStatuses = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'ADMITTED', 'REJECTED'];
  readonly queueLimit = 10;
  readonly queueTotal = signal(0);
  readonly queuePageCount = computed(() => Math.max(1, Math.ceil(this.queueTotal() / this.queueLimit)));
  readonly queueFirstRow = computed(() => (this.applicationPage() - 1) * this.queueLimit + 1);
  private queueRequest = 0;
  readonly applicationPage = signal(1);
  readonly moreApplications = signal(false);
  readonly walkInTarget = signal('');
  readonly walkInPlacements = computed(() => this.placements(this.walkInTarget()));
  readonly invite = signal<{ code: string; expiresAt: string; rollNumber: string; studentName: string; placement: string } | null>(null);
  readonly inviteCopyStatus = signal('');
  readonly working = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly label = statusLabel;
  readonly guardianFields = guardianFields;
  readonly addressFields = addressFields;
  readonly feeFields = feeFields;
  readonly signatureField = signatureField;

  constructor() {
    void this.loadAcademics();
    effect(() => {
      if (this.mode() !== 'applications') return;
      const id = this.reviewId();
      this.error.set('');
      this.notice.set('');
      if (id) void this.loadReview(id);
      else untracked(() => { void this.loadApplications(this.applicationPage()); });
    });
  }

  async loadAcademics() {
    this.loadingAcademics.set(true);
    try { this.academics.set(await this.api.request<Academics>('/institution/academics')); }
    catch (error) { this.error.set(errorMessage(error)); }
    finally { this.loadingAcademics.set(false); }
  }

  async changeQueueStatus(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    await this.loadApplications(1, select.value);
    select.value = this.queueStatus();
  }

  async loadApplications(page: number, status = this.queueStatus()) {
    const version = ++this.queueRequest;
    this.queueLoading.set(true);
    this.error.set('');
    const query = new URLSearchParams({ page: String(page), limit: String(this.queueLimit) });
    if (status) query.set('status', status);
    try {
      const result = await this.api.request<Page<Application> & { total: number }>(`/institution/applications?${query}`);
      if (version !== this.queueRequest) return;
      const lastPage = Math.max(1, Math.ceil(result.total / this.queueLimit));
      if (!result.items.length && page > lastPage) {
        await this.loadApplications(lastPage, status);
        return;
      }
      this.applications.set(result.items);
      this.applicationPage.set(page);
      this.moreApplications.set(result.hasMore);
      this.queueTotal.set(result.total);
      this.queueStatus.set(status);
    } catch (error) {
      if (version === this.queueRequest) this.error.set(errorMessage(error));
    } finally {
      if (version === this.queueRequest) this.queueLoading.set(false);
    }
  }

  async loadReview(id: string) {
    this.reviewLoading.set(true);
    try {
      const result = await this.api.request<{ application: Application }>(`/institution/applications/${id}`);
      if (this.reviewId() === id) this.loadedReview.set(result.application);
    } catch (error) {
      if (this.reviewId() === id) this.error.set(errorMessage(error));
    } finally {
      if (this.reviewId() === id) this.reviewLoading.set(false);
    }
  }

  setTarget(event: Event) {
    this.walkInTarget.set((event.target as HTMLSelectElement).value);
  }

  placements(targetId: string | null) {
    return this.options().placements.filter((placement) => placement.targetId === targetId);
  }

  async walkIn(event: SubmitEvent) {
    const form = event.currentTarget as HTMLFormElement;
    const body = formValues(event);
    const placement = this.walkInPlacements().find((group) => group.id === body['placementId']);
    await this.perform(async () => {
      const result = await this.api.request<{ student: Student; invite: { code: string; expiresAt: string } }>(
        '/institution/applications/walk-in', { method: 'POST', body },
      );
      this.inviteCopyStatus.set('');
      this.invite.set({
        ...result.invite, rollNumber: result.student.rollNumber, studentName: result.student.application.studentName,
        placement: placement ? placement.parentLabel + ' / ' + placement.name : '',
      });
      form.reset();
      this.walkInTarget.set('');
    });
  }

  async copyInvite(input: HTMLInputElement) {
    try {
      await navigator.clipboard.writeText(input.value);
      this.inviteCopyStatus.set('Invite code copied.');
    } catch {
      input.focus();
      input.select();
      this.inviteCopyStatus.set('Code selected. Use your device’s copy command.');
    }
  }

  newWalkIn() {
    this.error.set('');
    this.invite.set(null);
    this.inviteCopyStatus.set('');
    this.walkInTarget.set('');
  }

  async review(id: string, status: string) {
    await this.perform(async () => {
      const result = await this.api.request<{ application: Application }>(`/institution/applications/${id}/status`, { method: 'PATCH', body: { status } });
      if (this.reviewId() === id) this.loadedReview.set(result.application);
      if (status === 'APPROVED') this.notice.set('Application approved. The approval letter is available in the applicant’s Approval notices.');
    });
  }

  async admit(event: SubmitEvent, id: string) {
    const body = formValues(event);
    await this.perform(async () => {
      const result = await this.api.request<{ student: Student }>(`/institution/applications/${id}/admit`, { method: 'POST', body });
      this.notice.set(`Student admitted. Roll number ${result.student.rollNumber}.`);
      await this.loadReview(id);
    });
  }

  private async perform(run: () => Promise<void>) {
    this.working.set(true);
    this.error.set('');
    this.notice.set('');
    try { await run(); }
    catch (error) { this.error.set(errorMessage(error)); }
    finally { this.working.set(false); }
  }
}
