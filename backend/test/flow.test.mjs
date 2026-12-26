import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../dist/app.js';
import { connectDatabase } from '../dist/db.js';
import { hashPassword } from '../dist/password.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const password = 'local test password';

test('admissions and tracking API flow', { skip: !databaseUrl && 'Set TEST_DATABASE_URL to a migrated test database' }, async (context) => {
  const db = connectDatabase(databaseUrl);
  const auth = {
    accessSecret: randomBytes(32), refreshSecret: randomBytes(32),
    origin: 'http://localhost:4200', secureCookie: false,
  };
  const storage = await mkdtemp(join(tmpdir(), 'admissions-flow-'));
  let lookupTime = Date.now();
  const lookupSecret = randomBytes(32);
  const server = createApp({
    db, auth, storage, lookupSecret, lookupClock: () => new Date(lookupTime), trustedProxies: ['127.0.0.1'],
  }).listen(0, '127.0.0.1');
  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await db.$disconnect();
    await rm(storage, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api`;
  const email = () => `${randomUUID()}@example.test`;
  const adminEmail = email();
  const parentEmail = email();
  const schoolEmail = email();
  const collegeEmail = email();
  const otherParentEmail = email();
  const institutionName = `Test School ${randomUUID()}`;

  async function call(path, { status = 200, method = 'GET', body, accessToken, cookie, clientIp } = {}) {
    const headers = new Headers({ Origin: auth.origin });
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    if (cookie) headers.set('Cookie', cookie);
    if (clientIp) headers.set('X-Forwarded-For', clientIp);
    if (body !== undefined && !(body instanceof FormData)) headers.set('Content-Type', 'application/json');
    const response = await fetch(url + path, {
      method, headers, body: body instanceof FormData || body === undefined ? body : JSON.stringify(body),
    });
    assert.equal(response.status, status, `${method} ${path}: ${await response.clone().text()}`);
    const data = response.headers.get('content-type')?.includes('json') ? await response.json() : null;
    const setCookie = response.headers.get('set-cookie');
    return { data, setCookie, cookie: setCookie?.split(';')[0], response };
  }

  const register = (body, status = 201) => call('/auth/register', { method: 'POST', status, body: { password, ...body } });
  const login = (email) => call('/auth/login', { method: 'POST', body: { email, password } });
  const createAdmin = async () => db.user.create({
    data: { name: 'Test Admin', email: adminEmail, role: 'ADMIN', passwordHash: await hashPassword(password) },
  });

  await createAdmin();
  await register({ role: 'ADMIN', email: email(), name: 'Invalid Admin' }, 400);
  await register({ role: 'APPLICANT', email: parentEmail, name: 'Test Parent' });
  await register({ role: 'APPLICANT', email: otherParentEmail, name: 'Other Parent' });
  await register({ role: 'INSTITUTION', email: schoolEmail, name: 'Test Staff', institutionName, institutionType: 'SCHOOL' });
  await register({ role: 'INSTITUTION', email: collegeEmail, name: 'Test College Staff', institutionName: 'Test College', institutionType: 'COLLEGE' });
  const admin = await login(adminEmail);
  const parent = await login(parentEmail);
  const school = await login(schoolEmail);
  const college = await login(collegeEmail);
  const otherParent = await login(otherParentEmail);
  const schoolId = school.data.user.institution.id;
  const schoolAuth = { accessToken: school.data.accessToken };
  const adminAuth = { accessToken: admin.data.accessToken };
  const parentAuth = { accessToken: parent.data.accessToken };
  const collegeAuth = { accessToken: college.data.accessToken };
  const otherParentAuth = { accessToken: otherParent.data.accessToken };
  assert.match(parent.setCookie, /HttpOnly/);
  assert.match(parent.setCookie, /SameSite=Strict/);

  await call('/institution/workspace', { ...schoolAuth, status: 403 });
  await call(`/institutions/${schoolId}/targets`, { status: 404 });
  await call('/admin/institutions', { ...parentAuth, status: 403 });
  await call('/admin/dashboard', { ...parentAuth, status: 403 });
  assert.deepEqual((await call(`/institutions?search=${encodeURIComponent(institutionName.slice(0, 100))}`)).data.items, []);
  await call(`/admin/institutions/${schoolId}/status`, { ...adminAuth, method: 'PATCH', body: { status: 'APPROVED' } });
  await call('/institution/workspace', schoolAuth);
  assert.equal((await call(`/institutions?search=${encodeURIComponent(institutionName)}`)).data.items[0].id, schoolId);
  await call(`/admin/institutions/${college.data.user.institution.id}/status`, {
    ...adminAuth, method: 'PATCH', body: { status: 'APPROVED' },
  });

  const createGroup = (identity, body, status = 201) => call('/institution/academics', {
    ...identity, method: 'POST', status, body,
  }).then((result) => result.data);
  const schoolClass = await createGroup(schoolAuth, { kind: 'CLASS', name: 'Class 5' });
  const targetDetails = (await call(`/institutions/${schoolId}/targets`)).data;
  assert.deepEqual(targetDetails.institution, { id: schoolId, name: institutionName, type: 'SCHOOL' });
  assert.deepEqual(targetDetails.items, [{ id: schoolClass.id, name: schoolClass.name }]);
  const section = await createGroup(schoolAuth, { kind: 'SECTION', name: 'A', parentId: schoolClass.id });
  const department = await createGroup(collegeAuth, { kind: 'DEPARTMENT', name: 'Science' });
  const course = await createGroup(collegeAuth, { kind: 'COURSE', name: 'BSc', parentId: department.id });
  const year = await createGroup(collegeAuth, { kind: 'YEAR', number: 1, parentId: course.id });
  const semester = await createGroup(collegeAuth, { kind: 'SEMESTER', number: 1, parentId: year.id });
  assert.equal((await call('/institution/academics', collegeAuth)).data.classes.length, 0);
  const draft = await call('/applicant/applications', {
    ...parentAuth, method: 'POST', status: 201,
    body: {
      institutionId: schoolId, targetId: schoolClass.id, subject: 'CHILD', studentName: 'Online Student', dateOfBirth: '2016-05-14',
      form: {
        guardianName: 'Test Guardian', caste: 'Test entry', occupation: 'Teacher', qualification: 'Graduate',
        income: '1000.25', admissionFee: '20', tuitionFee: '30.50', guardianSignature: 'Test Guardian',
        temporaryAddress: 'Test temporary address', permanentAddress: 'Test permanent address',
      },
    },
  });
  const applicationId = draft.data.application.id;
  const applicationPath = `/applicant/applications/${applicationId}`;
  const savedForm = (await call(applicationPath, parentAuth)).data.application;
  assert.equal(savedForm.id, applicationId);
  assert.equal(savedForm.guardianSignature, 'Test Guardian');
  assert.equal(savedForm.temporaryAddress, 'Test temporary address');
  assert.equal(savedForm.tuitionFee, '30.5');
  await call(applicationPath, { ...otherParentAuth, status: 404 });
  assert.equal((await call('/institution/applications', schoolAuth)).data.items.length, 0);
  assert.equal((await call('/applicant/applications', otherParentAuth)).data.items.length, 0);

  const rejectedFile = new FormData();
  rejectedFile.set('document', new Blob(['not a pdf'], { type: 'application/pdf' }), 'fake.pdf');
  await call(`/applications/${applicationId}/documents`, {
    ...parentAuth, method: 'POST', status: 400, body: rejectedFile,
  });
  const file = new FormData();
  file.set('document', new Blob(['%PDF-1.4\n%%EOF\n'], { type: 'application/pdf' }), 'sample.pdf');
  const uploaded = await call(`/applications/${applicationId}/documents`, {
    ...parentAuth, method: 'POST', status: 201, body: file,
  });
  const documentPath = `/documents/${uploaded.data.document.id}`;
  await call(documentPath, { status: 401 });
  await call(documentPath, { ...otherParentAuth, status: 404 });
  await call(documentPath, { ...schoolAuth, status: 404 });
  await call(`/applicant/applications/${applicationId}/submit`, { ...parentAuth, method: 'POST' });
  const schoolApplicationPath = `/institution/applications/${applicationId}`;
  assert.equal((await call(schoolApplicationPath, schoolAuth)).data.application.id, applicationId);
  await call(schoolApplicationPath, { ...collegeAuth, status: 404 });
  await call(schoolApplicationPath, { ...parentAuth, status: 403 });
  const submittedQueue = (await call('/institution/applications?status=SUBMITTED&limit=1', schoolAuth)).data;
  assert.equal(submittedQueue.total, 1);
  assert.deepEqual(submittedQueue.items.map(({ id }) => id), [applicationId]);
  assert.deepEqual((await call('/institution/applications?status=APPROVED', schoolAuth)).data.items, []);
  await call(documentPath, schoolAuth);
  await call(documentPath, { ...collegeAuth, status: 404 });
  assert.equal((await call('/institution/applications', collegeAuth)).data.items.length, 0);
  const review = (identity, status, expected = 200) => call(`/institution/applications/${applicationId}/status`, {
    ...identity, method: 'PATCH', status: expected, body: { status },
  });
  await review(collegeAuth, 'UNDER_REVIEW', 404);
  await review(schoolAuth, 'UNDER_REVIEW');
  const officeReviewPath = `/institution/applications/${applicationId}/office-review`;
  const officeReview = { registrationFee: '10.25', committeeReport: 'Reviewed by admissions.', principalSignature: 'Test Principal' };
  assert.equal((await call(officeReviewPath, schoolAuth)).data.review, null);
  await call(officeReviewPath, { ...collegeAuth, status: 404 });
  await call(officeReviewPath, { ...parentAuth, status: 403 });
  await call(officeReviewPath, { ...collegeAuth, method: 'PUT', body: officeReview, status: 404 });
  await call(officeReviewPath, { ...schoolAuth, method: 'PUT', body: { registrationFee: '-50' }, status: 400 });
  assert.deepEqual((await call(officeReviewPath, { ...schoolAuth, method: 'PUT', body: officeReview })).data.review, officeReview);
  assert.deepEqual((await call(officeReviewPath, schoolAuth)).data.review, officeReview);
  assert.ok(!('officeReview' in (await call(applicationPath, parentAuth)).data.application));
  assert.deepEqual((await call('/applicant/approval-notices', parentAuth)).data.items, []);
  await review(schoolAuth, 'APPROVED');
  const approvalNotices = (await call('/applicant/approval-notices', parentAuth)).data.items;
  assert.equal(approvalNotices.length, 1);
  assert.equal(approvalNotices[0].application.id, applicationId);
  assert.deepEqual((await call('/applicant/approval-notices', otherParentAuth)).data.items, []);
  const approvalLetterPath = `/applicant/approval-notices/${approvalNotices[0].id}/letter`;
  await call(approvalLetterPath, { ...otherParentAuth, status: 404 });
  await call(approvalLetterPath, { status: 401 });
  const approvalLetter = (await call(approvalLetterPath, parentAuth)).response;
  assert.equal(approvalLetter.headers.get('content-type'), 'application/pdf');
  assert.match(await approvalLetter.text(), /^%PDF-/);
  await call(`/institution/applications/${applicationId}/admit`, {
    ...schoolAuth, method: 'POST', status: 400, body: { placementId: semester.id },
  });
  const admitted = await call(`/institution/applications/${applicationId}/admit`, {
    ...schoolAuth, method: 'POST', status: 201, body: { placementId: section.id },
  });
  const student = admitted.data.student;
  await call(approvalLetterPath, parentAuth);
  assert.equal(student.rollNumber, '1');
  const totals = (await call('/admin/dashboard', adminAuth)).data;
  assert.ok(totals.institutions >= 2 && totals.applications >= 1 && totals.students >= 1);
  const submittedForm = await call('/applicant/applications', {
    ...otherParentAuth, method: 'POST', status: 201,
    body: {
      institutionId: college.data.user.institution.id, targetId: course.id, subject: 'CHILD',
      studentName: 'Directly Submitted Student', dateOfBirth: '2008-04-15', submit: true,
    },
  });
  assert.equal(submittedForm.data.application.status, 'SUBMITTED');
  assert.ok(submittedForm.data.application.submittedAt);
  const walkIn = await call('/institution/applications/walk-in', {
    ...schoolAuth, method: 'POST', status: 201,
    body: { targetId: schoolClass.id, placementId: section.id, studentName: 'Walk-in Student', dateOfBirth: '2015-08-14' },
  });
  assert.equal(walkIn.data.student.rollNumber, '2');
  const rosterSearch = (await call('/institution/students?search=online&status=ACTIVE&limit=1', schoolAuth)).data;
  assert.equal(rosterSearch.total, 1);
  assert.deepEqual(rosterSearch.items.map(({ id }) => id), [student.id]);
  assert.equal((await call('/institution/students?search=online', collegeAuth)).data.total, 0);
  assert.equal((await call('/institution/students?search=2', schoolAuth)).data.items[0].id, walkIn.data.student.id);
  const redeem = (identity, status) => call('/applicant/invites/redeem', {
    ...identity, method: 'POST', status, body: { code: walkIn.data.invite.code },
  });
  await redeem(otherParentAuth, 204);
  await redeem(parentAuth, 400);
  await call(`/institution/students/${student.id}`, {
    ...collegeAuth, method: 'PATCH', status: 404, body: { status: 'INACTIVE' },
  });
  const group = { groupKind: 'CLASS', groupId: schoolClass.id, recordDate: '2026-12-21' };
  const roster = await call(`/institution/daily?${new URLSearchParams(group)}`, schoolAuth);
  assert.equal(roster.data.items.length, 2);
  const daily = (identity, selectedGroup, rows, status = 204) => call('/institution/daily', {
    ...identity, method: 'PUT', status, body: { ...selectedGroup, rows },
  });
  await daily(collegeAuth, { ...group, groupKind: 'SEMESTER', groupId: semester.id }, [
    { studentId: student.id, attendance: 'ABSENT' },
  ], 400);
  await daily(schoolAuth, group, [
    {
      studentId: student.id, attendance: 'PRESENT', homework: 'Read chapters 1 and 2.',
      classwork: 'Fractions', activities: 'Science club', behaviour: 'Worked well in the group.',
      marks: [{ subject: 'Math', assessment: 'Exam', score: '8.50', maxScore: '10' }],
    },
    { studentId: walkIn.data.student.id, attendance: 'LATE' },
  ]);
  await daily(schoolAuth, group, [{
    studentId: student.id, attendance: 'EXCUSED',
    marks: [{ subject: 'Math', assessment: 'Exam', score: '9', maxScore: '10' }],
  }]);
  const parentStudents = await call('/applicant/students', parentAuth);
  const otherStudents = await call('/applicant/students', otherParentAuth);
  assert.deepEqual(parentStudents.data.items.map(({ id }) => id), [student.id]);
  assert.deepEqual(otherStudents.data.items.map(({ id }) => id), [walkIn.data.student.id]);
  assert.equal(parentStudents.data.total, 1);
  assert.equal(otherStudents.data.total, 1);
  const emptyStudentPage = (await call('/applicant/students?page=2&limit=1', parentAuth)).data;
  assert.deepEqual(emptyStudentPage, { items: [], hasMore: false, total: 1 });
  const dailyPath = `/applicant/students/${student.id}/daily`;
  const parentDays = await call(dailyPath, parentAuth);
  assert.equal(parentDays.data.student.id, student.id);
  assert.equal(parentDays.data.student.rollNumber, student.rollNumber);
  assert.equal(parentDays.data.items[0].attendance, 'EXCUSED');
  assert.equal(parentDays.data.items[0].homework, 'Read chapters 1 and 2.');
  assert.equal(parentDays.data.items[0].marks[0].score, '9');
  await call(dailyPath, { ...otherParentAuth, status: 404 });
  await call(`/applicant/students/${walkIn.data.student.id}/daily`, { ...parentAuth, status: 404 });
  const audit = await db.auditEvent.findMany({
    where: { actorId: school.data.user.id, OR: [
      { dailyRecord: { studentId: student.id } }, { mark: { dailyRecord: { studentId: student.id } } },
    ] },
  });
  assert.equal(audit.length, 4);
  const lookupPayload = { institutionId: schoolId, rollNumber: student.rollNumber, dateOfBirth: '2016-05-14' };
  const lookup = (clientIp, body = lookupPayload, status = 200) => call('/lookup', { method: 'POST', clientIp, body, status });
  const publicDetails = (await lookup('192.0.2.1')).data;
  assert.deepEqual(Object.keys(publicDetails).sort(), [
    'admissionStatus', 'enrollmentStatus', 'hasMore', 'institution', 'items', 'rollNumber',
  ]);
  assert.equal(publicDetails.admissionStatus, 'ADMITTED');
  assert.equal(publicDetails.items[0].marks[0].score, '9');
  const mismatch = { error: 'Student details could not be verified.' };
  for (let i = 2; i <= 6; i++) {
    const attempt = await lookup(`192.0.2.${i}`, { ...lookupPayload, dateOfBirth: '2016-05-15' }, 404);
    assert.deepEqual(attempt.data, mismatch);
  }
  assert.deepEqual((await lookup('192.0.2.7', lookupPayload, 404)).data, mismatch);
  lookupTime += 15 * 60 * 1000 + 1;
  await lookup('192.0.2.7');
  for (let i = 0; i < 5; i++) {
    const attempt = await lookup('192.0.2.8', { ...lookupPayload, rollNumber: String(1000 + i) }, 404);
    assert.deepEqual(attempt.data, mismatch);
  }
  assert.deepEqual((await lookup('192.0.2.8', lookupPayload, 404)).data, mismatch);
  await lookup('192.0.2.9');
  lookupTime += 15 * 60 * 1000 + 1;
  await lookup('192.0.2.8');

  const rotated = await call('/auth/refresh', { method: 'POST', cookie: parent.cookie });
  assert.notEqual(rotated.cookie, parent.cookie);
  await call('/auth/refresh', { method: 'POST', cookie: parent.cookie, status: 401 });
  await call('/auth/me', { accessToken: rotated.data.accessToken, status: 401 });
  await call(`/admin/institutions/${schoolId}/status`, { ...adminAuth, method: 'PATCH', body: { status: 'DISABLED' } });
  await call('/institution/workspace', { ...schoolAuth, status: 403 });
});
