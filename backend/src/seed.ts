import { connectDatabase } from './db.js';
import { hashPassword } from './password.js';
import type { Prisma } from './generated/prisma/client.js';

if (process.env.NODE_ENV === 'production') throw new Error('Demo data is for local use.');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');

const password = process.env.DEMO_PASSWORD || 'Admissions-demo-2026!';
if (password.length < 12 || password.length > 128) throw new Error('DEMO_PASSWORD must have 12 to 128 characters.');
const db = connectDatabase(process.env.DATABASE_URL);
const id = (serial: number) => `29b0bb00-5b7f-4db4-8535-${String(serial).padStart(12, '0')}`;
const adminId = id(1);
const parentId = id(2);
const schoolId = id(3);
const collegeId = id(4);
const schoolClassId = id(5);
const sectionId = id(6);
const departmentId = id(7);
const courseId = id(8);
const yearId = id(9);
const semesterId = id(10);
const schoolStaffId = id(11);
const collegeStaffId = id(12);
const currentDay = new Date();
currentDay.setUTCHours(0, 0, 0, 0);
currentDay.setUTCDate(currentDay.getUTCDate() - 1);

try {
  const [adminHash, parentHash, schoolHash, collegeHash] = await Promise.all(
    Array.from({ length: 4 }, () => hashPassword(password)),
  );
  await db.$transaction(async (tx) => {
    async function account(data: Prisma.UserUncheckedCreateInput) {
      const userId = data.id!;
      await tx.user.upsert({ where: { id: userId }, create: data, update: {} });
    }

    await account({ id: adminId, email: 'admin@demo.example', name: 'Demo Administrator', role: 'ADMIN', passwordHash: adminHash });
    await account({ id: parentId, email: 'parent@demo.example', name: 'Maya Rao', role: 'APPLICANT', passwordHash: parentHash });

    const institutions = [
      { id: schoolId, name: 'Cedar Grove School', type: 'SCHOOL', nextRoll: 3 },
      { id: collegeId, name: 'Riverbend College', type: 'COLLEGE', nextRoll: 3 },
    ] as const;
    for (const institution of institutions) {
      await tx.institution.upsert({
        where: { id: institution.id }, update: {},
        create: { ...institution, status: 'APPROVED', reviewedById: adminId, reviewedAt: new Date() },
      });
    }

    await account({ id: schoolStaffId, institutionId: schoolId, email: 'school@demo.example',
      name: 'Cedar Grove Admissions', role: 'INSTITUTION', passwordHash: schoolHash });
    await account({ id: collegeStaffId, institutionId: collegeId, email: 'college@demo.example',
      name: 'Riverbend Admissions', role: 'INSTITUTION', passwordHash: collegeHash });

    await tx.schoolClass.upsert({
      where: { id: schoolClassId }, create: { id: schoolClassId, institutionId: schoolId, name: 'Class 6' }, update: {},
    });
    await tx.schoolSection.upsert({
      where: { id: sectionId }, create: { id: sectionId, institutionId: schoolId, classId: schoolClassId, name: 'A' }, update: {},
    });
    await tx.collegeDepartment.upsert({
      where: { id: departmentId }, create: { id: departmentId, institutionId: collegeId, name: 'Science' }, update: {},
    });
    await tx.collegeCourse.upsert({
      where: { id: courseId }, create: { id: courseId, institutionId: collegeId, departmentId, name: 'BSc Computer Science' }, update: {},
    });
    await tx.collegeYear.upsert({
      where: { id: yearId }, create: { id: yearId, institutionId: collegeId, courseId, number: 1 }, update: {},
    });
    await tx.collegeSemester.upsert({
      where: { id: semesterId }, create: { id: semesterId, institutionId: collegeId, yearId, number: 1 }, update: {},
    });

    const students = [
      { name: 'Anaya Rao', dateOfBirth: '2014-05-14', type: 'SCHOOL', rollNumber: '1', linked: true },
      { name: 'Dev Sen', dateOfBirth: '2014-09-08', type: 'SCHOOL', rollNumber: '2', linked: false },
      { name: 'Ishan Rao', dateOfBirth: '2007-04-20', type: 'COLLEGE', rollNumber: '1', linked: true },
      { name: 'Leena Patel', dateOfBirth: '2007-11-12', type: 'COLLEGE', rollNumber: '2', linked: false },
    ] as const;

    for (const [index, student] of students.entries()) {
      const school = student.type === 'SCHOOL';
      const institutionId = school ? schoolId : collegeId;
      const actorId = school ? schoolStaffId : collegeStaffId;
      const applicationId = id(20 + index);
      const studentId = id(30 + index);
      const dailyRecordId = id(40 + index);
      const markId = id(50 + index);
      const relationship = { institutionId, studentId, userId: parentId };
      await tx.application.upsert({
        where: { id: applicationId }, update: {},
        create: {
          id: applicationId, institutionId, institutionType: student.type, status: 'ADMITTED', subject: 'CHILD',
          source: student.linked ? 'ONLINE' : 'WALK_IN', applicantId: student.linked ? parentId : null,
          studentName: student.name, dateOfBirth: new Date(student.dateOfBirth), submittedAt: student.linked ? currentDay : null,
          targetClassId: school ? schoolClassId : null, targetCourseId: school ? null : courseId,
        },
      });
      await tx.student.upsert({
        where: { id: studentId }, update: {},
        create: {
          id: studentId, institutionId, institutionType: student.type, applicationId, rollNumber: student.rollNumber,
          schoolSectionId: school ? sectionId : null, collegeSemesterId: school ? null : semesterId,
        },
      });
      if (student.linked) await tx.studentLink.upsert({
        where: { userId_institutionId_studentId: relationship }, create: { ...relationship, relationship: 'PARENT' }, update: {},
      });
      await tx.dailyRecord.upsert({
        where: { id: dailyRecordId }, update: {},
        create: {
          id: dailyRecordId, institutionId, studentId, recordDate: currentDay, attendance: 'PRESENT',
          homework: school ? 'Complete the fractions worksheet.' : 'Finish the linked-list exercise.',
          classwork: school ? 'Compared equivalent fractions.' : 'Practised list traversal.',
          activities: 'Participated in group work.', behaviour: 'Worked cooperatively.',
        },
      });
      await tx.mark.upsert({
        where: { id: markId }, update: {},
        create: {
          id: markId, institutionId, dailyRecordId, subject: school ? 'Math' : 'Programming',
          assessment: 'Practice quiz', score: 8 + index % 3, maxScore: 10,
        },
      });
      const targets = [{ applicationId }, { dailyRecordId }, { markId }];
      for (const [targetIndex, target] of targets.entries()) {
        const auditId = id(60 + index * 3 + targetIndex);
        await tx.auditEvent.upsert({
          where: { id: auditId }, update: {},
          create: { id: auditId, institutionId, actorId, ...target, action: 'CREATED', changes: { source: 'demo seed' } },
        });
      }
    }
  }, { timeout: 30000 });
  console.log('Demo institutions, accounts, students and daily records are ready.');
} finally {
  await db.$disconnect();
}
