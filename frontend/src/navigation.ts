import type { Account } from './api';

export type AdminPage = 'overview' | 'registrations' | 'users' | 'all-applications';
export type StaffPage = 'applications' | 'walk-in' | 'academics' | 'students' | 'daily';
export type ApplicantPage = 'browse' | 'my-applications' | 'my-students' | 'approval-notices';
export type PageId = AdminPage | StaffPage | ApplicantPage | 'status' | 'sign-in' | 'directory' | 'lookup';

export type MenuItem<T extends PageId = PageId> = { id: T; title: string; icon: string; description: string };
const admin: MenuItem<AdminPage>[] = [
  { id: 'overview', title: 'Overview', icon: '▦', description: 'Track institutions, applications, and admitted students.' },
  { id: 'registrations', title: 'Institution registrations', icon: '▥', description: 'Review school and college registrations and manage access.' },
  { id: 'all-applications', title: 'All applications', icon: '▤', description: 'Review admission activity across institutions.' },
  { id: 'users', title: 'Users', icon: '♙', description: 'Manage access to user accounts.' },
];
const staff: MenuItem<StaffPage>[] = [
  { id: 'applications', title: 'Applications', icon: '▤', description: 'Review submissions, approve applications, and admit students.' },
  { id: 'walk-in', title: 'Walk-in admission', icon: '+', description: 'Admit a student directly and generate a parent invite code.' },
  { id: 'academics', title: 'Academic groups', icon: '▦', description: 'Set up the groups used for admissions and daily entry.' },
  { id: 'students', title: 'Students', icon: '♙', description: 'Manage student placement and enrollment status.' },
  { id: 'daily', title: 'Daily details', icon: '▣', description: 'Record attendance, classwork, remarks, and marks for a roster.' },
];
const applicant: MenuItem<ApplicantPage>[] = [
  { id: 'my-applications', title: 'My applications', icon: '▤', description: 'Submit drafts, manage documents, and track application status.' },
  { id: 'approval-notices', title: 'Approval notices', icon: '◇', description: 'View approval decisions and download letters from schools and colleges.' },
  { id: 'browse', title: 'Browse institutions', icon: '▥', description: 'Find an approved school or college and start an application.' },
  { id: 'my-students', title: 'My students', icon: '♙', description: 'View attendance, schoolwork, and marks for linked students.' },
];
const registrationStatus: MenuItem = {
  id: 'status', title: 'Registration status', icon: '◷', description: 'Check the status of your institution registration.',
};
const signIn: MenuItem = {
  id: 'sign-in', title: 'Sign in or register', icon: '→', description: 'Access your admissions and student records.',
};

export const publicMenu: MenuItem[] = [
  { id: 'directory', title: 'Institution directory', icon: '▥', description: 'Browse approved schools and colleges.' },
  { id: 'lookup', title: 'Student lookup', icon: '⌕', description: 'Check enrollment status and daily records using a roll number and date of birth.' },
];

export function workspaceMenu(account: Account | null): MenuItem[] {
  switch (account?.role) {
    case 'ADMIN': return admin;
    case 'INSTITUTION': return account.institution?.status === 'APPROVED' ? staff : [registrationStatus];
    case 'APPLICANT': return applicant;
    default: return [signIn];
  }
}
