import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { statusLabel } from './models';

export type Mark = { subject: string; assessment: string; score: string; maxScore: string };
export type DailyRecord = {
  recordDate: string; attendance: string | null; homework: string | null; classwork: string | null;
  activities: string | null; behaviour: string | null; marks: Mark[];
};

@Component({
  selector: 'app-daily-timeline',
  standalone: true,
  imports: [DatePipe],
  template: `
    @if (records().length) {
      <ul role="list" class="space-y-4">
        @for (day of records(); track day.recordDate) {
          <li class="daily-record-card">
            <header class="daily-record-heading">
              <time [attr.datetime]="day.recordDate.slice(0, 10)" class="daily-date">
                <span>{{ day.recordDate | date:'MMM':'UTC' }}</span>
                <strong>{{ day.recordDate | date:'d':'UTC' }}</strong>
              </time>
              <h3>{{ day.recordDate | date:'EEEE, MMMM d, y':'UTC' }}</h3>
              @if (day.attendance) {
                <span class="status-pill" [attr.data-status]="day.attendance">Attendance · {{ label(day.attendance) }}</span>
              }
            </header>
            @if (day.homework || day.classwork || day.activities || day.behaviour) {
              <dl class="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
                @for (field of fields; track field.key) {
                  @if (day[field.key]) {
                    <div class="daily-detail-tile"><dt>{{ field.label }}</dt><dd>{{ day[field.key] }}</dd></div>
                  }
                }
              </dl>
            }
            @if (day.marks.length) {
              <div class="daily-marks">
                <h4 class="mb-2 text-sm font-bold">Marks and exam results</h4>
                <ul class="divide-y divide-slate-100">
                  @for (mark of day.marks; track mark.subject + '|' + mark.assessment) {
                    <li class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <div class="min-w-0 break-words"><strong>{{ mark.subject }}</strong><p class="text-slate-600">{{ mark.assessment }}</p></div>
                      <strong class="daily-mark-score">{{ mark.score }} / {{ mark.maxScore }}</strong>
                    </li>
                  }
                </ul>
              </div>
            }
          </li>
        }
      </ul>
    } @else {
      <div class="empty-state">
        <p class="font-semibold text-slate-900">No daily records yet</p>
        <p class="mt-1">Attendance, schoolwork, and marks will appear here when the institution adds them.</p>
      </div>
    }
  `,
})
export class DailyTimeline {
  readonly records = input.required<DailyRecord[]>();
  readonly label = statusLabel;
  readonly fields = [
    { key: 'homework', label: 'Homework' }, { key: 'classwork', label: 'Classwork' },
    { key: 'activities', label: 'Activities' }, { key: 'behaviour', label: 'Behaviour remarks' },
  ] as const;
}
