import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Api, errorMessage, formValues, type Page } from './api';
import { DailyTimeline, type DailyRecord } from './daily-timeline';
import { statusLabel, studentPlacement, type Student } from './models';

type LinkedStudent = Student & { institution: { name: string } };
type StudentRecords = Page<DailyRecord> & { student: LinkedStudent };
type StudentPage = Page<LinkedStudent> & { total: number };

@Component({
  selector: 'app-linked-students',
  standalone: true,
  imports: [DailyTimeline],
  templateUrl: './linked-students.html',
})
export class LinkedStudents {
  private readonly api = inject(Api);
  private recordsRequest = 0;
  private listRequest = 0;
  readonly studentId = input<string | null>(null);
  readonly students = signal<LinkedStudent[]>([]);
  readonly days = signal<DailyRecord[]>([]);
  private readonly profile = signal<LinkedStudent | null>(null);
  readonly student = computed(() => this.profile()?.id === this.studentId() ? this.profile() : null);
  readonly page = signal(1);
  readonly pageSize = signal(10);
  readonly pageSizes = [5, 10, 25];
  readonly total = signal(0);
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  readonly firstRow = computed(() => (this.page() - 1) * this.pageSize() + 1);
  readonly lastRow = computed(() => this.firstRow() + this.students().length - 1);
  readonly dayPage = signal(1);
  readonly more = signal(false);
  readonly moreDays = signal(false);
  readonly loadingStudents = signal(true);
  readonly loadingRecords = signal(true);
  readonly listError = signal('');
  readonly recordsError = signal('');
  readonly inviteError = signal('');
  readonly linking = signal(false);
  readonly notice = signal('');
  readonly label = statusLabel;
  readonly placement = studentPlacement;

  constructor() {
    effect(() => {
      const id = this.studentId();
      if (id) void this.loadRecords(id, 1);
      else untracked(() => { void this.loadStudents(this.page()); });
    });
  }

  initials(name: string) {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]?.toUpperCase()).join('');
  }

  async changePageSize(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    await this.loadStudents(1, Number(select.value));
    select.value = String(this.pageSize());
  }

  async loadStudents(page: number, limit = this.pageSize()) {
    const version = ++this.listRequest;
    this.loadingStudents.set(true);
    this.listError.set('');
    try {
      const result = await this.api.request<StudentPage>(`/applicant/students?page=${page}&limit=${limit}`);
      if (version !== this.listRequest) return;
      const lastPage = Math.max(1, Math.ceil(result.total / limit));
      if (!result.items.length && page > lastPage) {
        await this.loadStudents(lastPage, limit);
        return;
      }
      this.students.set(result.items);
      this.total.set(result.total);
      this.more.set(result.hasMore);
      this.page.set(page);
      this.pageSize.set(limit);
    } catch (error) {
      if (version === this.listRequest) this.listError.set(errorMessage(error));
    } finally {
      if (version === this.listRequest) this.loadingStudents.set(false);
    }
  }

  async loadRecords(id: string, page: number) {
    const version = ++this.recordsRequest;
    this.loadingRecords.set(true);
    this.recordsError.set('');
    try {
      const result = await this.api.request<StudentRecords>(`/applicant/students/${id}/daily?page=${page}`);
      if (version !== this.recordsRequest || this.studentId() !== id) return;
      this.profile.set(result.student);
      this.days.set(result.items);
      this.moreDays.set(result.hasMore);
      this.dayPage.set(page);
    } catch (error) {
      if (version === this.recordsRequest && this.studentId() === id) this.recordsError.set(errorMessage(error));
    } finally {
      if (version === this.recordsRequest && this.studentId() === id) this.loadingRecords.set(false);
    }
  }

  openInvite(dialog: HTMLDialogElement) {
    this.inviteError.set('');
    dialog.showModal();
  }

  closeInviteOnBackdrop(event: MouseEvent, dialog: HTMLDialogElement) {
    if (event.target === dialog) dialog.close();
  }

  async redeem(event: SubmitEvent, dialog: HTMLDialogElement) {
    const form = event.currentTarget as HTMLFormElement;
    const { code } = formValues(event);
    this.linking.set(true);
    this.inviteError.set('');
    this.notice.set('');
    try {
      await this.api.request('/applicant/invites/redeem', { method: 'POST', body: { code: String(code).trim() } });
      form.reset();
      dialog.close();
      this.notice.set('Student linked to your account.');
      await this.loadStudents(1);
    } catch (error) { this.inviteError.set(errorMessage(error)); }
    finally { this.linking.set(false); }
  }
}

