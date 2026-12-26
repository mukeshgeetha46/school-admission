import { Component, computed, inject, input, signal } from '@angular/core';
import { Api, errorMessage, formValues, type Page } from './api';
import { statusLabel, studentPlacement, type Placement, type Student } from './models';

type RosterPage = Page<Student> & { total: number };
type Filters = { search: string; status: string };

@Component({
  selector: 'app-student-roster',
  standalone: true,
  templateUrl: './student-roster.html',
})
export class StudentRoster {
  private readonly api = inject(Api);
  private requestId = 0;
  readonly placements = input.required<Placement[]>();
  readonly students = signal<Student[]>([]);
  readonly filters = signal<Filters>({ search: '', status: '' });
  readonly loading = signal(true);
  readonly error = signal('');
  readonly notice = signal('');
  readonly page = signal(1);
  readonly limit = signal(10);
  readonly total = signal(0);
  readonly more = signal(false);
  readonly firstRow = computed(() => (this.page() - 1) * this.limit() + 1);
  readonly lastPage = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));
  readonly editing = signal<Student | null>(null);
  readonly saving = signal(false);
  readonly editError = signal('');
  readonly placement = studentPlacement;
  readonly label = statusLabel;

  constructor() { void this.load(1); }

  initials(name: string) {
    return name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]?.toUpperCase()).join('');
  }

  search(event: SubmitEvent) {
    const values = formValues(event);
    void this.load(1, this.limit(), { search: String(values['search'] ?? '').trim(), status: String(values['status'] ?? '') });
  }

  async clearFilters(form: HTMLFormElement) {
    await this.load(1, this.limit(), { search: '', status: '' });
    form.reset();
  }

  async changePageSize(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    await this.load(1, Number(select.value));
    select.value = String(this.limit());
  }

  async load(page: number, limit = this.limit(), filters = this.filters()) {
    const id = ++this.requestId;
    this.loading.set(true);
    this.error.set('');
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (filters.search) query.set('search', filters.search);
    if (filters.status) query.set('status', filters.status);
    try {
      const result = await this.api.request<RosterPage>(`/institution/students?${query}`);
      if (this.requestId !== id) return;
      const lastPage = Math.max(1, Math.ceil(result.total / limit));
      if (!result.items.length && page > lastPage) {
        await this.load(lastPage, limit, filters);
        return;
      }
      this.students.set(result.items);
      this.total.set(result.total);
      this.more.set(result.hasMore);
      this.page.set(page);
      this.limit.set(limit);
      this.filters.set(filters);
    } catch (error) {
      if (this.requestId === id) this.error.set(errorMessage(error));
    } finally {
      if (this.requestId === id) this.loading.set(false);
    }
  }

  openEditor(student: Student, dialog: HTMLDialogElement) {
    this.editing.set(student);
    this.editError.set('');
    dialog.showModal();
    requestAnimationFrame(() => {
      if (dialog.open) dialog.querySelector('select')?.focus();
    });
  }

  closeOnBackdrop(event: MouseEvent, dialog: HTMLDialogElement) {
    if (event.target === dialog && !this.saving()) dialog.close();
  }

  editorClosed(dialog: HTMLDialogElement) {
    if (!dialog.open && !this.saving()) this.editing.set(null);
  }

  async save(event: SubmitEvent, student: Student, dialog: HTMLDialogElement) {
    const values = formValues(event);
    const placementId = String(values['placementId'] ?? '');
    const status = String(values['status'] ?? '');
    const previousPlacement = student.schoolSection?.id ?? student.collegeSemester?.id;
    const body = {
      ...(placementId && placementId !== previousPlacement ? { placementId } : {}),
      ...(status && status !== student.status ? { status } : {}),
    };
    if (!Object.keys(body).length) {
      dialog.close();
      return;
    }
    this.saving.set(true);
    this.editError.set('');
    this.notice.set('');
    try {
      const result = await this.api.request<{ student: Student }>(
        `/institution/students/${student.id}`, { method: 'PATCH', body },
      );
      this.students.update(rows => rows.map(row => row.id === student.id ? result.student : row));
      dialog.close();
      this.notice.set('Student updated.');
      await this.load(this.page());
    } catch (error) { this.editError.set(errorMessage(error)); }
    finally {
      this.saving.set(false);
      if (!dialog.open) this.editing.set(null);
    }
  }
}
