import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { addressFields, admissionFields, feeFields, guardianFields, signatureField } from './admission-fields';
import { Api, errorMessage, formValues, type Institution, type Page } from './api';
import { Directory } from './directory';
import { Documents } from './documents';
import { statusLabel, type Application, type Target } from './models';
import type { ApplicantPage } from './navigation';

@Component({
  selector: 'app-applicant',
  standalone: true,
  imports: [DatePipe, Directory, Documents],
  template: `
    <div class="space-y-5">
      @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
      @if (notice()) { <p role="status" class="notice">{{ notice() }}</p> }
      @if (mode() === 'browse') {
        <div [hidden]="!!institutionId()"><app-directory [canApply]="true" /></div>
      }
      @if (applicationId()) {
        <a class="application-back" href="#/applications">
          <span aria-hidden="true">←</span> Back to applications
        </a>
      }
      @if (institutionId()) {
        <a class="application-back" href="#/institutions"><span aria-hidden="true">←</span> Back to institutions</a>
        @if (selected(); as institution) {
          <header class="institution-application-hero" [attr.data-type]="institution.type">
            <span class="institution-icon" aria-hidden="true"></span>
            <div class="min-w-0">
              <p class="institution-type">{{ institution.type === 'SCHOOL' ? 'School admission' : 'College admission' }}</p>
              <h1 class="break-words text-2xl font-bold tracking-tight sm:text-4xl">{{ institution.name }}</h1>
            </div>
          </header>
        } @else if (!error()) {
          <p class="panel" role="status">Loading institution…</p>
        }
      }
      @if ((institutionId() || editingDetail()) && selected(); as institution) {
        <section class="admission-form panel" aria-labelledby="admission-form-title">
          <div class="admission-form-heading">
            @if (editingDetail()) { <h1 id="admission-form-title">Edit admission form</h1> }
            @else { <h2 id="admission-form-title">Admission form</h2> }
          </div>
          <form (submit)="save($event)">
            <fieldset class="admission-form-group">
              <legend>Student information</legend>
              <div class="grid gap-4 sm:grid-cols-2">
            <label>Student name<input name="studentName" required maxlength="160" [value]="editing()?.studentName ?? ''"></label>
            <label>Date of birth<input name="dateOfBirth" required type="date" [value]="editing()?.dateOfBirth?.slice(0, 10) ?? ''"></label>
              </div>
            </fieldset>
            <fieldset class="admission-form-group">
              <legend>Admission request</legend>
              <div class="grid gap-4 sm:grid-cols-2">
            <label>{{ institution.type === 'SCHOOL' ? 'Class' : 'Course' }}
              <select name="targetId" required>
                <option value="">Choose a {{ institution.type === 'SCHOOL' ? 'class' : 'course' }}</option>
                @for (target of targets(); track target.id) {
                  <option [value]="target.id" [selected]="target.id === (editing()?.targetClassId ?? editing()?.targetCourseId)">{{ target.name }}</option>
                }
              </select>
            </label>
            <label>Applying for
              <select name="subject">
                <option value="CHILD" [selected]="editing()?.subject !== 'SELF'">My child</option>
                @if (institution.type === 'COLLEGE') {
                  <option value="SELF" [selected]="editing()?.subject === 'SELF'">Myself (18 or older)</option>
                }
              </select>
            </label>
              </div>
            </fieldset>
            <fieldset class="admission-form-group">
              <legend>Parent or guardian details</legend>
              <div class="grid gap-4 sm:grid-cols-2">
                @for (field of guardianFields; track field.name) {
                  <label>{{ field.label }}
                    @if (field.kind === 'amount') {
                      <input type="number" [name]="field.name" min="0" max="9999999999.99" step="0.01" [value]="editing()?.[field.name] ?? ''">
                    } @else {
                      <input [name]="field.name" [attr.maxlength]="field.limit" [value]="editing()?.[field.name] ?? ''">
                    }
                  </label>
                }
              </div>
            </fieldset>
            <fieldset class="admission-form-group">
              <legend>Addresses</legend>
              <div class="grid gap-4 sm:grid-cols-2">
                @for (field of addressFields; track field.name) {
                  <label>{{ field.label }}
                    <textarea rows="3" [name]="field.name" [attr.maxlength]="field.limit" [value]="editing()?.[field.name] ?? ''"></textarea>
                  </label>
                }
              </div>
            </fieldset>
            <fieldset class="admission-form-group">
              <legend>Fees and signature</legend>
              <div class="grid gap-4 sm:grid-cols-2">
                @for (field of feeFields; track field.name) {
                  <label>{{ field.label }}
                    <input type="number" [name]="field.name" min="0" max="9999999999.99" step="0.01" [value]="editing()?.[field.name] ?? ''">
                  </label>
                }
                <label class="sm:col-span-2">{{ signatureField.label }} (typed)
                  <input [name]="signatureField.name" [attr.maxlength]="signatureField.limit" [value]="editing()?.guardianSignature ?? ''">
                </label>
              </div>
            </fieldset>
            <footer class="admission-form-footer">
              <p class="text-sm text-slate-600">Save a draft if you need to add documents before submitting.</p>
              <div class="flex flex-wrap gap-2">
                @if (editingDetail()) { <button type="button" class="secondary" (click)="selected.set(null)">Cancel</button> }
                <button type="submit" class="secondary" value="draft" [disabled]="working() || targets().length === 0">Save draft</button>
                <button type="submit" value="submit" [disabled]="working() || targets().length === 0">Submit application</button>
              </div>
            </footer>
          </form>
          @if (targets().length === 0) { <p class="mt-3 text-sm text-slate-600">This institution has no available classes or courses.</p> }
        </section>
      }
      @if (applicationId() && !editingDetail()) {
        @if (detail(); as item) {
          <header class="application-detail-hero">
            <span class="application-detail-avatar" aria-hidden="true">{{ initials(item.studentName) }}</span>
            <div class="min-w-0 flex-1">
              <h1 class="break-words text-2xl font-bold tracking-tight sm:text-4xl">{{ item.studentName }}</h1>
              <p class="mt-1 break-words text-sm text-slate-600 sm:text-base">{{ item.institution.name }}</p>
            </div>
            <span class="status-pill sm:px-3 sm:py-1.5" [attr.data-status]="item.status">{{ status(item.status) }}</span>
          </header>

          <div class="grid items-start gap-4 lg:grid-cols-2">
            <section class="panel">
              <h2>Application details</h2>
              <dl class="application-detail-facts">
                <div class="sm:col-span-2"><dt>Application reference</dt><dd>{{ item.id }}</dd></div>
                <div><dt>{{ item.institution.type === 'SCHOOL' ? 'School' : 'College' }}</dt><dd>{{ item.institution.name }}</dd></div>
                <div><dt>{{ item.institution.type === 'SCHOOL' ? 'Class' : 'Course' }}</dt><dd>{{ item.targetClass?.name ?? item.targetCourse?.name }}</dd></div>
                <div><dt>Date of birth</dt><dd>{{ item.dateOfBirth | date:'mediumDate':'UTC' }}</dd></div>
                <div><dt>Applying for</dt><dd>{{ item.subject === 'SELF' ? 'Self' : 'Child' }}</dd></div>
                @if (item.student; as student) {
                  <div><dt>Roll number</dt><dd>{{ student.rollNumber }}</dd></div>
                }
                @for (field of admissionFields; track field.name) {
                  @if (item[field.name]; as value) {
                    <div><dt>{{ field.label }}</dt><dd class="whitespace-pre-wrap">{{ value }}</dd></div>
                  }
                }
              </dl>
              @if (item.status === 'DRAFT') {
                <div class="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                  <button class="secondary" type="button" (click)="open(item.institution, item)" [disabled]="working()">Edit draft</button>
                  <button type="button" (click)="submit(item.id)" [disabled]="working()">Submit application</button>
                </div>
              }
            </section>
            <section class="panel application-detail-documents">
              <h2 class="flex items-center gap-2">
                <span class="attachment-indicator" aria-hidden="true"><span class="paperclip"></span></span>
                Documents
              </h2>
              @if (!item.documents.length && item.status !== 'DRAFT') {
                <p class="empty-state">No documents attached.</p>
              }
              <app-documents [applicationId]="item.id" [documents]="item.documents" [allowUpload]="item.status === 'DRAFT'"
                (uploaded)="refreshApplication(item.id)" />
            </section>
          </div>
        } @else if (!error()) {
          <p class="panel" role="status">Loading application…</p>
        }
      }
      @if (mode() === 'my-applications' && !applicationId()) {
        <section aria-labelledby="application-history">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id="application-history" class="mb-0">Application history</h2>
            <button type="button" class="inline-flex items-center gap-2" (click)="openPage.emit('browse')">
              <span aria-hidden="true" class="text-base leading-none">+</span> Start an application
            </button>
          </div>
          @if (applications().length) {
            <ul role="list" class="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
              @for (item of applications(); track item.id) {
                <li class="min-w-0">
                  <a class="application-card" [attr.data-status]="item.status" [href]="'#/applications/' + item.id"
                    [attr.aria-label]="'Open application for ' + item.studentName + (item.documents.length ? ', documents attached' : '')">
                  <header class="application-card-header">
                    <span class="application-avatar" aria-hidden="true">{{ initials(item.studentName) }}</span>
                    <div class="min-w-0">
                      <h3 class="mb-1 break-words text-lg">{{ item.studentName }}</h3>
                      <span class="status-pill" [attr.data-status]="item.status">{{ status(item.status) }}</span>
                    </div>
                    @if (item.documents.length) {
                      <span class="attachment-indicator ml-auto" title="Documents attached" role="img" aria-label="Documents attached">
                        <span class="paperclip"></span>
                      </span>
                    }
                  </header>
                  <dl class="application-card-details">
                    <div class="col-span-2 min-w-0">
                      <dt>{{ item.institution.type === 'SCHOOL' ? 'School' : 'College' }}</dt>
                      <dd>{{ item.institution.name }}</dd>
                    </div>
                    <div class="min-w-0">
                      <dt>{{ item.institution.type === 'SCHOOL' ? 'Class' : 'Course' }}</dt>
                      <dd>{{ item.targetClass?.name ?? item.targetCourse?.name }}</dd>
                    </div>
                    @if (item.student; as student) {
                      <div class="min-w-0"><dt>Roll number</dt><dd>{{ student.rollNumber }}</dd></div>
                    }
                  </dl>
                  <span class="application-card-link">View application <span aria-hidden="true">→</span></span>
                  </a>
                </li>
              }
            </ul>
          } @else if (loadingApplications()) {
            <p class="panel" role="status">Loading applications…</p>
          } @else if (!error()) {
            <p class="empty-state">No applications on this page.</p>
          }
          @if (page() > 1 || more()) {
            <nav class="mt-4 flex flex-wrap justify-end gap-2" aria-label="Application pages">
              @if (page() > 1) { <button class="secondary" type="button" [disabled]="loadingApplications()" (click)="load(page() - 1)">Previous</button> }
              @if (more()) { <button class="secondary" type="button" [disabled]="loadingApplications()" (click)="load(page() + 1)">Next</button> }
            </nav>
          }
        </section>
      }
    </div>
  `,
})
export class Applicant {
  readonly mode = input.required<ApplicantPage>();
  readonly applicationId = input<string | null>(null);
  readonly institutionId = input<string | null>(null);
  readonly openPage = output<ApplicantPage>();
  readonly openApplication = output<string>();
  private readonly api = inject(Api);
  readonly status = statusLabel;
  readonly guardianFields = guardianFields;
  readonly addressFields = addressFields;
  readonly feeFields = feeFields;
  readonly signatureField = signatureField;
  readonly admissionFields = admissionFields;
  readonly selected = signal<Pick<Institution, 'id' | 'name' | 'type'> | null>(null);
  readonly editing = signal<Application | null>(null);
  readonly targets = signal<Target[]>([]);
  readonly applications = signal<Application[]>([]);
  readonly page = signal(1);
  readonly more = signal(false);
  readonly loadingApplications = signal(true);
  readonly working = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  private readonly loadedDetail = signal<Application | null>(null);
  readonly detail = computed(() => this.loadedDetail()?.id === this.applicationId() ? this.loadedDetail() : null);
  readonly editingDetail = computed(() => !!this.selected() && !!this.editing() && this.editing()?.id === this.applicationId());

  constructor() {
    void this.load(1);
    effect(() => {
      const id = this.applicationId();
      this.error.set('');
      untracked(() => {
        const edit = this.editing();
        if (edit && edit.id !== id) {
          this.editing.set(null);
          this.selected.set(null);
        }
      });
      if (id) void this.loadDetail(id);
    });
    effect(() => {
      const id = this.institutionId();
      if (id) void this.loadInstitution(id);
      else untracked(() => { if (!this.editing()) this.selected.set(null); });
    });
  }

  initials(name: string) {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]?.toUpperCase()).join('');
  }

  async load(page: number) {
    this.loadingApplications.set(true);
    try {
      const data = await this.api.request<Page<Application>>(`/applicant/applications?page=${page}`);
      this.applications.set(data.items);
      this.more.set(data.hasMore);
      this.page.set(page);
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.loadingApplications.set(false); }
  }

  private async loadDetail(id: string) {
    this.error.set('');
    try {
      const { application } = await this.api.request<{ application: Application }>(`/applicant/applications/${id}`);
      if (this.applicationId() === id) this.loadedDetail.set(application);
    } catch (error) {
      if (this.applicationId() === id) this.error.set(errorMessage(error));
    }
  }

  async refreshApplication(id: string) {
    await Promise.all([this.loadDetail(id), this.load(this.page())]);
  }

  private async loadInstitution(id: string) {
    this.error.set('');
    this.selected.set(null);
    this.targets.set([]);
    try {
      const result = await this.api.request<{ institution: Pick<Institution, 'id' | 'name' | 'type'>; items: Target[] }>(
        `/institutions/${id}/targets`, { auth: false },
      );
      if (this.institutionId() === id) {
        this.selected.set(result.institution);
        this.targets.set(result.items);
      }
    } catch (error) {
      if (this.institutionId() === id) this.error.set(errorMessage(error));
    }
  }

  async open(institution: Pick<Institution, 'id' | 'name' | 'type'>, item: Application) {
    this.error.set('');
    this.targets.set([]);
    this.editing.set(item);
    this.selected.set(institution);
    try {
      const result = await this.api.request<{ items: Target[] }>(`/institutions/${institution.id}/targets`, { auth: false });
      if (this.applicationId() === item.id && this.selected()?.id === institution.id) this.targets.set(result.items);
    } catch (error) { this.error.set(errorMessage(error)); }
  }

  async save(event: SubmitEvent) {
    const submit = (event.submitter as HTMLButtonElement | null)?.value === 'submit';
    const values = formValues(event);
    const form = Object.fromEntries(admissionFields.map(({ name }) => {
      const value = String(values[name] ?? '');
      delete values[name];
      return [name, value];
    }));
    const body = { ...values, form, submit };
    const institution = this.selected();
    if (!institution) return;
    const editing = this.editing();
    await this.perform(async () => {
      const { application } = await this.api.request<{ application: Application }>(editing ? `/applicant/applications/${editing.id}` : '/applicant/applications', {
        method: editing ? 'PATCH' : 'POST', body: editing ? body : { ...body, institutionId: institution.id },
      });
      this.selected.set(null);
      await this.load(1);
      this.notice.set(submit ? 'Application submitted for review.' : 'Draft saved. You can upload documents or submit it from here.');
      this.loadedDetail.set(application);
      this.openApplication.emit(application.id);
    });
  }

  async submit(id: string) {
    await this.perform(async () => {
      const { application } = await this.api.request<{ application: Application }>(`/applicant/applications/${id}/submit`, { method: 'POST' });
      if (this.applicationId() === id) this.loadedDetail.set(application);
      await this.load(this.page());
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
