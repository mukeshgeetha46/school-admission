import { Component, computed, inject, input, signal } from '@angular/core';
import { Api, errorMessage, formValues, type Page } from './api';
import type { DailyRecord, Mark } from './daily-timeline';
import { academicOptions, statusLabel, type Academics } from './models';

type RosterRow = { id: string; rollNumber: string; application: { studentName: string }; dailyRecords: DailyRecord[] };
type Group = { groupKind: string; groupId: string; recordDate: string };
type Entry = {
  studentId: string; attendance?: string | null; homework?: string | null; classwork?: string | null;
  activities?: string | null; behaviour?: string | null; marks?: Mark[];
};

@Component({
  selector: 'app-daily-editor',
  standalone: true,
  templateUrl: './daily-editor.html',
})
export class DailyEditor {
  private readonly api = inject(Api);
  readonly academics = input.required<Academics>();
  readonly groups = computed(() => academicOptions(this.academics()).items.filter(
    (item) => ['CLASS', 'SECTION', 'SEMESTER'].includes(item.kind),
  ));
  readonly rows = signal<RosterRow[]>([]);
  readonly active = signal<Group | null>(null);
  readonly extra = signal<Record<string, number>>({});
  readonly page = signal(1);
  readonly more = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly working = signal(false);
  readonly label = statusLabel;
  readonly attendance = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'];
  readonly fields = [
    { key: 'homework', label: 'Homework' }, { key: 'classwork', label: 'Classwork' },
    { key: 'activities', label: 'Activities' }, { key: 'behaviour', label: 'Behaviour remarks' },
  ] as const;
  readonly today = new Date().toLocaleDateString('sv-SE');

  async open(event: SubmitEvent) {
    const form = formValues(event);
    const [groupKind, groupId] = String(form['group']).split(':');
    await this.load({ groupKind, groupId, recordDate: String(form['recordDate']) }, 1);
  }

  async move(page: number) {
    const group = this.active();
    if (group) await this.load(group, page);
  }

  private async load(group: Group, page: number) {
    this.working.set(true);
    this.error.set('');
    const query = new URLSearchParams({ ...group, page: String(page), limit: '25' });
    try {
      const data = await this.api.request<Page<RosterRow>>(`/institution/daily?${query}`);
      this.active.set(group);
      this.rows.set(data.items);
      this.extra.set({});
      this.page.set(page);
      this.more.set(data.hasMore);
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.working.set(false); }
  }

  marks(row: RosterRow) {
    return [...(row.dailyRecords[0]?.marks ?? []), ...Array.from({ length: this.extra()[row.id] ?? 0 }, () => null)];
  }

  addMark(id: string) {
    this.extra.update((previous) => ({ ...previous, [id]: (previous[id] ?? 0) + 1 }));
  }

  async save(event: SubmitEvent) {
    const values = formValues(event);
    const group = this.active();
    if (!group) return;
    this.notice.set('');
    this.error.set('');
    const rows: Entry[] = [];
    for (const row of this.rows()) {
      const original = row.dailyRecords[0];
      const entry: Entry = { studentId: row.id };
      const value = (key: string) => String(values[row.id + ':' + key] ?? '').trim();
      for (const { key } of [{ key: 'attendance' } as const, ...this.fields]) {
        const next = value(key) || null;
        if (next !== (original?.[key] ?? null)) entry[key] = next;
      }
      const marks: Mark[] = [];
      this.marks(row).forEach((previous, index) => {
        const mark = {
          subject: value(index + ':subject'), assessment: value(index + ':assessment'),
          score: value(index + ':score'), maxScore: value(index + ':maxScore'),
        };
        if (!previous ? Object.values(mark).some(Boolean)
          : Number(previous.score) !== Number(mark.score) || Number(previous.maxScore) !== Number(mark.maxScore)) {
          marks.push(mark);
        }
      });
      if (marks.length) entry.marks = marks;
      if (Object.keys(entry).length > 1) rows.push(entry);
    }
    if (!rows.length) {
      this.notice.set('No changes to save.');
      return;
    }
    this.working.set(true);
    try {
      await this.api.request('/institution/daily', { method: 'PUT', body: { ...group, rows } });
      this.notice.set('Daily details saved.');
      await this.load(group, this.page());
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.working.set(false); }
  }
}
