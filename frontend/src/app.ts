import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal, viewChild, type ElementRef } from '@angular/core';
import { Access } from './access';
import { Admin } from './admin';
import { Applicant } from './applicant';
import { ApprovalNotices } from './approval-notices';
import { Api, errorMessage } from './api';
import { Directory } from './directory';
import { LinkedStudents } from './linked-students';
import { Lookup } from './lookup';
import { statusLabel } from './models';
import { publicMenu, workspaceMenu, type AdminPage, type ApplicantPage, type PageId, type StaffPage } from './navigation';
import { Staff } from './staff';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [NgTemplateOutlet, Access, Admin, Applicant, ApprovalNotices, Directory, LinkedStudents, Lookup, Staff],
  templateUrl: './app.html',
  host: { '(window:resize)': 'closeDrawerOnDesktop()', '(window:hashchange)': 'syncWorkspaceLocation()' },
})
export class App {
  private readonly drawer = viewChild<ElementRef<HTMLDialogElement>>('mobileMenu');
  private readonly selected = signal<PageId | null>(null);
  private readonly applicationLocation = signal<string | null>(null);
  private readonly institutionLocation = signal<string | null>(null);
  private readonly studentLocation = signal<string | null>(null);
  private readonly reviewLocation = signal<string | null>(null);
  readonly api = inject(Api);
  readonly initializing = signal(true);
  readonly error = signal('');
  readonly publicMenu = publicMenu;
  readonly label = statusLabel;
  readonly workspace = computed(() => workspaceMenu(this.api.user()));
  readonly applicationId = computed(() => this.api.user()?.role === 'APPLICANT' ? this.applicationLocation() : null);
  readonly institutionId = computed(() => this.api.user()?.role === 'APPLICANT' ? this.institutionLocation() : null);
  readonly studentId = computed(() => this.api.user()?.role === 'APPLICANT' ? this.studentLocation() : null);
  readonly reviewId = computed(() => {
    const account = this.api.user();
    return account?.role === 'INSTITUTION' && account.institution?.status === 'APPROVED' ? this.reviewLocation() : null;
  });
  readonly active = computed(() => [...this.workspace(), ...publicMenu]
    .find((item) => item.id === this.selected()) ?? this.workspace()[0]);
  readonly adminPage = computed(() => this.active().id as AdminPage);
  readonly staffPage = computed(() => this.active().id as StaffPage);
  readonly applicantPage = computed(() => this.active().id as ApplicantPage);
  readonly roleName = computed(() => {
    const user = this.api.user();
    if (user?.role === 'ADMIN') return 'Administrator';
    if (user?.role === 'INSTITUTION') return user.institution?.type === 'COLLEGE' ? 'College staff' : 'School staff';
    return 'Parent or applicant';
  });
  readonly workspaceName = computed(() => {
    const user = this.api.user();
    if (user?.institution) return user.institution.name;
    if (user?.role === 'ADMIN') return 'Administration';
    if (user?.role === 'APPLICANT') return 'Applicant workspace';
    return 'Admissions and Student Tracking';
  });
  readonly initials = computed(() => this.api.user()?.name.trim().split(/\s+/).slice(0, 2)
    .map((part) => part[0]?.toUpperCase()).join('') ?? '');

  constructor() {
    this.syncWorkspaceLocation();
    void this.api.restore().finally(() => this.initializing.set(false));
  }

  syncWorkspaceLocation() {
    const hash = window.location.hash;
    const application = /^#\/applications(?:\/([a-f0-9-]{36}))?$/i.exec(hash);
    const institution = /^#\/institutions(?:\/([a-f0-9-]{36})\/apply)?$/i.exec(hash);
    const student = /^#\/students(?:\/([a-f0-9-]{36}))?$/i.exec(hash);
    const review = /^#\/staff\/applications(?:\/([a-f0-9-]{36}))?$/i.exec(hash);
    this.applicationLocation.set(application?.[1] ?? null);
    this.institutionLocation.set(institution?.[1] ?? null);
    this.studentLocation.set(student?.[1] ?? null);
    this.reviewLocation.set(review?.[1] ?? null);
    if (application || institution || student || review) {
      this.selected.set(application ? 'my-applications' : institution ? 'browse' : student ? 'my-students' : 'applications');
      window.scrollTo({ top: 0 });
    }
  }

  openApplication(id: string) {
    window.location.hash = `/applications/${id}`;
    this.syncWorkspaceLocation();
  }

  navigate(page: PageId) {
    this.selected.set(page);
    if (this.applicationLocation() || this.institutionLocation() || this.studentLocation() || this.reviewLocation() ||
        ['#/applications', '#/institutions', '#/students', '#/staff/applications'].includes(window.location.hash)) {
      window.history.pushState(null, '', window.location.pathname + window.location.search);
      this.applicationLocation.set(null);
      this.institutionLocation.set(null);
      this.studentLocation.set(null);
      this.reviewLocation.set(null);
    }
    this.drawer()?.nativeElement.close();
    this.error.set('');
    window.scrollTo({ top: 0 });
  }

  closeDrawerOnDesktop() {
    if (window.matchMedia('(min-width: 64rem)').matches) this.drawer()?.nativeElement.close();
  }

  async signOut() {
    this.error.set('');
    this.drawer()?.nativeElement.close();
    try {
      await this.api.logout();
      this.navigate('sign-in');
    } catch (error) { this.error.set(errorMessage(error)); }
  }

  async refreshAccount() {
    this.error.set('');
    try { await this.api.loadAccount(); }
    catch (error) { this.error.set(errorMessage(error)); }
  }
}

