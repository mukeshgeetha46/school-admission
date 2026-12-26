import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';

test('the generated Prisma client can query the migrated database', async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL must point to a migrated test database');
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter });
  try {
    assert.ok(Number.isInteger(await prisma.institution.count()));
  } finally {
    await prisma.$disconnect();
  }
});

test('PostgreSQL rejects invalid admissions and cross-institution relationships', async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL must point to a migrated test database');
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    const school = randomUUID();
    const otherSchool = randomUUID();
    const schoolClass = randomUUID();
    const otherClass = randomUUID();
    const section = randomUUID();
    const application = randomUUID();
    const student = randomUUID();
    const day = randomUUID();
    const actor = randomUUID();

    await client.query(
      `INSERT INTO "Institution" (id, name, type, "updatedAt")
       VALUES ($1, 'Test School', 'SCHOOL', now()), ($2, 'Other School', 'SCHOOL', now())`,
      [school, otherSchool],
    );
    await client.query(
      `INSERT INTO "SchoolClass" (id, "institutionId", name)
       VALUES ($1, $2, 'Class 1'), ($3, $4, 'Class 1')`,
      [schoolClass, school, otherClass, otherSchool],
    );
    await client.query(
      `INSERT INTO "SchoolSection" (id, "institutionId", "classId", name)
       VALUES ($1, $2, $3, 'A')`,
      [section, school, schoolClass],
    );
    await client.query(
      `INSERT INTO "User" (id, email, name, "passwordHash", role, "institutionId", "updatedAt")
       VALUES ($1, $2, 'Test Staff', 'fixture', 'INSTITUTION', $3, now())`,
      [actor, `${actor}@example.test`, school],
    );
    const insertApplication =
      `INSERT INTO "Application" (
         id, "institutionId", "institutionType", "targetClassId", source, subject,
         status, "studentName", "dateOfBirth", "updatedAt"
       ) VALUES ($1, $2, 'SCHOOL', $3, $4, 'CHILD', 'ADMITTED', 'Test Student', '2018-01-01', now())`;
    const insertStudent =
      `INSERT INTO "Student" (
         id, "institutionId", "institutionType", "applicationId", "schoolSectionId",
         "rollNumber", "updatedAt"
       ) VALUES ($1, $2, 'SCHOOL', $3, $4, '1', now())`;

    async function rejectsInsert(sql, parameters, expected) {
      await client.query('SAVEPOINT invalid_insert');
      try {
        await assert.rejects(client.query(sql, parameters), expected);
      } finally {
        await client.query('ROLLBACK TO SAVEPOINT invalid_insert');
        await client.query('RELEASE SAVEPOINT invalid_insert');
      }
    }

    await rejectsInsert(insertApplication, [application, school, otherClass, 'WALK_IN'], {
      code: '23503',
    });
    await rejectsInsert(insertApplication, [application, school, schoolClass, 'ONLINE'], {
      code: '23514',
      constraint: 'Application_source_owner_check',
    });
    await client.query(insertApplication, [application, school, schoolClass, 'WALK_IN']);
    await client.query(insertStudent, [student, school, application, section]);

    const secondApplication = randomUUID();
    await client.query(insertApplication, [secondApplication, school, schoolClass, 'WALK_IN']);
    await rejectsInsert(insertStudent, [randomUUID(), school, secondApplication, section], {
      code: '23505',
      constraint: 'Student_institutionId_rollNumber_key',
    });

    const insertDaily =
      `INSERT INTO "DailyRecord" (id, "institutionId", "studentId", "recordDate", "updatedAt")
       VALUES ($1, $2, $3, '2026-12-25', now())`;
    await rejectsInsert(insertDaily, [day, otherSchool, student], { code: '23503' });
    await client.query(insertDaily, [day, school, student]);
    await rejectsInsert(
      `INSERT INTO "Mark" (
         id, "institutionId", "dailyRecordId", subject, assessment, score, "maxScore", "updatedAt"
       ) VALUES ($1, $2, $3, 'Math', 'Quiz', 11, 10, now())`,
      [randomUUID(), school, day],
      { code: '23514', constraint: 'Mark_score_check' },
    );

    const insertAudit =
      `INSERT INTO "AuditEvent" (
         id, "institutionId", "actorId", "applicationId", "dailyRecordId", action, changes
       ) VALUES ($1, $2, $3, $4, $5, 'CREATED', '{}')`;
    await rejectsInsert(insertAudit, [randomUUID(), school, actor, application, day], {
      code: '23514',
      constraint: 'AuditEvent_one_target_check',
    });
    await client.query(insertAudit, [randomUUID(), school, actor, application, null]);
  } finally {
    try {
      await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
  }
});
