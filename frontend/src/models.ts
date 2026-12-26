import type { Institution } from './api';
import type { AdmissionFormDetails } from './admission-fields';

export type Target = { id: string; name: string };
export type DocumentInfo = { id: string; originalName: string; kind: string; sizeBytes: number };
export type Application = AdmissionFormDetails & {
  id: string; studentName: string; dateOfBirth: string; source: 'ONLINE' | 'WALK_IN';
  status: 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'ADMITTED';
  subject: 'CHILD' | 'SELF'; targetClassId: string | null; targetCourseId: string | null;
  targetClass: { name: string } | null; targetCourse: { name: string } | null;
  institution: Pick<Institution, 'id' | 'name' | 'type'>;
  student: { id: string; rollNumber: string } | null; documents: DocumentInfo[];
};

export type Student = {
  id: string; rollNumber: string; status: 'ACTIVE' | 'INACTIVE';
  application: { id: string; studentName: string; dateOfBirth: string };
  schoolSection: { id: string; name: string; schoolClass: Target } | null;
  collegeSemester: { id: string; number: number; collegeYear: { number: number; course: { name: string } } } | null;
};

export function studentPlacement(student: Student): string | null {
  if (student.schoolSection) {
    const { name, schoolClass } = student.schoolSection;
    return schoolClass.name + ' · Section ' + name;
  }
  if (student.collegeSemester) {
    const { number, collegeYear } = student.collegeSemester;
    return collegeYear.course.name + ' · Year ' + collegeYear.number + ' · Semester ' + number;
  }
  return null;
}

type SchoolClass = Target & { sections: Target[] };
type CollegeYear = { id: string; number: number; semesters: { id: string; number: number }[] };
type Course = Target & { years: CollegeYear[] };
export type Academics = { classes: SchoolClass[]; departments: (Target & { courses: Course[] })[] };
export type AcademicKind = 'CLASS' | 'SECTION' | 'DEPARTMENT' | 'COURSE' | 'YEAR' | 'SEMESTER';
export type AcademicItem = { id: string; kind: AcademicKind; label: string; parentId?: string; name?: string; number?: number };
export type Placement = Target & { targetId: string; parentLabel: string };

export function academicOptions(tree: Academics) {
  const items: AcademicItem[] = [];
  const targets: Target[] = [];
  const placements: Placement[] = [];
  for (const schoolClass of tree.classes) {
    items.push({ ...schoolClass, kind: 'CLASS', label: schoolClass.name });
    targets.push(schoolClass);
    for (const section of schoolClass.sections) {
      items.push({ ...section, kind: 'SECTION', parentId: schoolClass.id, label: `${schoolClass.name} / ${section.name}` });
      placements.push({ ...section, targetId: schoolClass.id, parentLabel: schoolClass.name });
    }
  }
  for (const department of tree.departments) {
    items.push({ ...department, kind: 'DEPARTMENT', label: department.name });
    for (const course of department.courses) {
      const courseLabel = `${department.name} / ${course.name}`;
      items.push({ ...course, kind: 'COURSE', parentId: department.id, label: courseLabel });
      targets.push({ ...course, name: courseLabel });
      for (const year of course.years) {
        const yearLabel = `${courseLabel} / Year ${year.number}`;
        items.push({ ...year, kind: 'YEAR', parentId: course.id, label: yearLabel });
        for (const semester of year.semesters) {
          const name = `Semester ${semester.number}`;
          items.push({ ...semester, kind: 'SEMESTER', parentId: year.id, label: `${yearLabel} / ${name}` });
          placements.push({ id: semester.id, name, targetId: course.id, parentLabel: yearLabel });
        }
      }
    }
  }
  return { items, targets, placements };
}

export function statusLabel(status: string) {
  return status.toLowerCase().split('_').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
}
