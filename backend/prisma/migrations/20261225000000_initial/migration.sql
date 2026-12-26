-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'APPLICANT', 'INSTITUTION');

-- CreateEnum
CREATE TYPE "InstitutionType" AS ENUM ('SCHOOL', 'COLLEGE');

-- CreateEnum
CREATE TYPE "InstitutionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'DISABLED');

-- CreateEnum
CREATE TYPE "ApplicationSource" AS ENUM ('ONLINE', 'WALK_IN');

-- CreateEnum
CREATE TYPE "ApplicationSubject" AS ENUM ('CHILD', 'SELF');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'ADMITTED');

-- CreateEnum
CREATE TYPE "StudentStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "LinkRelationship" AS ENUM ('PARENT', 'SELF');

-- CreateEnum
CREATE TYPE "DocumentKind" AS ENUM ('PDF', 'JPEG', 'PNG');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATED', 'UPDATED');

-- CreateEnum
CREATE TYPE "LookupScope" AS ENUM ('IP', 'STUDENT');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "institutionId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenDigest" VARCHAR(64) NOT NULL,
    "familyId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "RefreshSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Institution" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "type" "InstitutionType" NOT NULL,
    "status" "InstitutionStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "nextRoll" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Institution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolClass" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "institutionType" "InstitutionType" NOT NULL DEFAULT 'SCHOOL',
    "name" VARCHAR(80) NOT NULL,

    CONSTRAINT "SchoolClass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolSection" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "classId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,

    CONSTRAINT "SchoolSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeDepartment" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "institutionType" "InstitutionType" NOT NULL DEFAULT 'COLLEGE',
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "CollegeDepartment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeCourse" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "departmentId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "CollegeCourse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeYear" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "number" INTEGER NOT NULL,

    CONSTRAINT "CollegeYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeSemester" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "yearId" UUID NOT NULL,
    "number" INTEGER NOT NULL,

    CONSTRAINT "CollegeSemester_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Application" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "institutionType" "InstitutionType" NOT NULL,
    "applicantId" UUID,
    "targetClassId" UUID,
    "targetCourseId" UUID,
    "source" "ApplicationSource" NOT NULL,
    "subject" "ApplicationSubject" NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'DRAFT',
    "studentName" VARCHAR(160) NOT NULL,
    "dateOfBirth" DATE NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationDocument" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "storageKey" UUID NOT NULL,
    "originalName" VARCHAR(255) NOT NULL,
    "kind" "DocumentKind" NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplicationDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Student" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "institutionType" "InstitutionType" NOT NULL,
    "applicationId" UUID NOT NULL,
    "schoolSectionId" UUID,
    "collegeSemesterId" UUID,
    "rollNumber" VARCHAR(32) NOT NULL,
    "status" "StudentStatus" NOT NULL DEFAULT 'ACTIVE',
    "admittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentLink" (
    "userId" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "relationship" "LinkRelationship" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentLink_pkey" PRIMARY KEY ("userId","institutionId","studentId")
);

-- CreateTable
CREATE TABLE "StudentInvite" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "tokenDigest" VARCHAR(64) NOT NULL,
    "issuedById" UUID NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "redeemedById" UUID,
    "redeemedAt" TIMESTAMP(3),

    CONSTRAINT "StudentInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyRecord" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "recordDate" DATE NOT NULL,
    "attendance" "AttendanceStatus",
    "homework" TEXT,
    "classwork" TEXT,
    "activities" TEXT,
    "behaviour" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mark" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "dailyRecordId" UUID NOT NULL,
    "subject" VARCHAR(120) NOT NULL,
    "assessment" VARCHAR(120) NOT NULL,
    "score" DECIMAL(8,2) NOT NULL,
    "maxScore" DECIMAL(8,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Mark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "applicationId" UUID,
    "dailyRecordId" UUID,
    "markId" UUID,
    "action" "AuditAction" NOT NULL,
    "changes" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LookupThrottle" (
    "scope" "LookupScope" NOT NULL,
    "keyDigest" VARCHAR(64) NOT NULL,
    "windowStartedAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LookupThrottle_pkey" PRIMARY KEY ("scope","keyDigest")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_institutionId_idx" ON "User"("institutionId");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshSession_tokenDigest_key" ON "RefreshSession"("tokenDigest");

-- CreateIndex
CREATE INDEX "RefreshSession_userId_expiresAt_idx" ON "RefreshSession"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "RefreshSession_familyId_idx" ON "RefreshSession"("familyId");

-- CreateIndex
CREATE INDEX "Institution_status_type_name_idx" ON "Institution"("status", "type", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Institution_id_type_key" ON "Institution"("id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "SchoolClass_institutionId_id_key" ON "SchoolClass"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SchoolClass_institutionId_name_key" ON "SchoolClass"("institutionId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "SchoolSection_institutionId_id_key" ON "SchoolSection"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SchoolSection_institutionId_classId_name_key" ON "SchoolSection"("institutionId", "classId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeDepartment_institutionId_id_key" ON "CollegeDepartment"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeDepartment_institutionId_name_key" ON "CollegeDepartment"("institutionId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeCourse_institutionId_id_key" ON "CollegeCourse"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeCourse_institutionId_departmentId_name_key" ON "CollegeCourse"("institutionId", "departmentId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeYear_institutionId_id_key" ON "CollegeYear"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeYear_institutionId_courseId_number_key" ON "CollegeYear"("institutionId", "courseId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeSemester_institutionId_id_key" ON "CollegeSemester"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeSemester_institutionId_yearId_number_key" ON "CollegeSemester"("institutionId", "yearId", "number");

-- CreateIndex
CREATE INDEX "Application_institutionId_status_createdAt_idx" ON "Application"("institutionId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Application_applicantId_createdAt_idx" ON "Application"("applicantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Application_institutionId_id_key" ON "Application"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ApplicationDocument_storageKey_key" ON "ApplicationDocument"("storageKey");

-- CreateIndex
CREATE INDEX "ApplicationDocument_institutionId_applicationId_idx" ON "ApplicationDocument"("institutionId", "applicationId");

-- CreateIndex
CREATE INDEX "Student_institutionId_schoolSectionId_idx" ON "Student"("institutionId", "schoolSectionId");

-- CreateIndex
CREATE INDEX "Student_institutionId_collegeSemesterId_idx" ON "Student"("institutionId", "collegeSemesterId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_institutionId_id_key" ON "Student"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Student_institutionId_applicationId_key" ON "Student"("institutionId", "applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_institutionId_rollNumber_key" ON "Student"("institutionId", "rollNumber");

-- CreateIndex
CREATE INDEX "StudentLink_institutionId_studentId_idx" ON "StudentLink"("institutionId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentInvite_tokenDigest_key" ON "StudentInvite"("tokenDigest");

-- CreateIndex
CREATE INDEX "StudentInvite_institutionId_studentId_idx" ON "StudentInvite"("institutionId", "studentId");

-- CreateIndex
CREATE INDEX "DailyRecord_institutionId_recordDate_idx" ON "DailyRecord"("institutionId", "recordDate");

-- CreateIndex
CREATE UNIQUE INDEX "DailyRecord_institutionId_id_key" ON "DailyRecord"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DailyRecord_institutionId_studentId_recordDate_key" ON "DailyRecord"("institutionId", "studentId", "recordDate");

-- CreateIndex
CREATE UNIQUE INDEX "Mark_institutionId_id_key" ON "Mark"("institutionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Mark_institutionId_dailyRecordId_subject_assessment_key" ON "Mark"("institutionId", "dailyRecordId", "subject", "assessment");

-- CreateIndex
CREATE INDEX "AuditEvent_institutionId_applicationId_createdAt_idx" ON "AuditEvent"("institutionId", "applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_institutionId_dailyRecordId_createdAt_idx" ON "AuditEvent"("institutionId", "dailyRecordId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_institutionId_markId_createdAt_idx" ON "AuditEvent"("institutionId", "markId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_actorId_idx" ON "AuditEvent"("actorId");

-- CreateIndex
CREATE INDEX "LookupThrottle_expiresAt_idx" ON "LookupThrottle"("expiresAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshSession" ADD CONSTRAINT "RefreshSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Institution" ADD CONSTRAINT "Institution_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolClass" ADD CONSTRAINT "SchoolClass_institutionId_institutionType_fkey" FOREIGN KEY ("institutionId", "institutionType") REFERENCES "Institution"("id", "type") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolSection" ADD CONSTRAINT "SchoolSection_institutionId_classId_fkey" FOREIGN KEY ("institutionId", "classId") REFERENCES "SchoolClass"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeDepartment" ADD CONSTRAINT "CollegeDepartment_institutionId_institutionType_fkey" FOREIGN KEY ("institutionId", "institutionType") REFERENCES "Institution"("id", "type") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeCourse" ADD CONSTRAINT "CollegeCourse_institutionId_departmentId_fkey" FOREIGN KEY ("institutionId", "departmentId") REFERENCES "CollegeDepartment"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeYear" ADD CONSTRAINT "CollegeYear_institutionId_courseId_fkey" FOREIGN KEY ("institutionId", "courseId") REFERENCES "CollegeCourse"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeSemester" ADD CONSTRAINT "CollegeSemester_institutionId_yearId_fkey" FOREIGN KEY ("institutionId", "yearId") REFERENCES "CollegeYear"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_institutionId_institutionType_fkey" FOREIGN KEY ("institutionId", "institutionType") REFERENCES "Institution"("id", "type") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_institutionId_targetClassId_fkey" FOREIGN KEY ("institutionId", "targetClassId") REFERENCES "SchoolClass"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_institutionId_targetCourseId_fkey" FOREIGN KEY ("institutionId", "targetCourseId") REFERENCES "CollegeCourse"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationDocument" ADD CONSTRAINT "ApplicationDocument_institutionId_applicationId_fkey" FOREIGN KEY ("institutionId", "applicationId") REFERENCES "Application"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationDocument" ADD CONSTRAINT "ApplicationDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_institutionId_institutionType_fkey" FOREIGN KEY ("institutionId", "institutionType") REFERENCES "Institution"("id", "type") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_institutionId_applicationId_fkey" FOREIGN KEY ("institutionId", "applicationId") REFERENCES "Application"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_institutionId_schoolSectionId_fkey" FOREIGN KEY ("institutionId", "schoolSectionId") REFERENCES "SchoolSection"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_institutionId_collegeSemesterId_fkey" FOREIGN KEY ("institutionId", "collegeSemesterId") REFERENCES "CollegeSemester"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentLink" ADD CONSTRAINT "StudentLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentLink" ADD CONSTRAINT "StudentLink_institutionId_studentId_fkey" FOREIGN KEY ("institutionId", "studentId") REFERENCES "Student"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentInvite" ADD CONSTRAINT "StudentInvite_institutionId_studentId_fkey" FOREIGN KEY ("institutionId", "studentId") REFERENCES "Student"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentInvite" ADD CONSTRAINT "StudentInvite_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentInvite" ADD CONSTRAINT "StudentInvite_redeemedById_fkey" FOREIGN KEY ("redeemedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyRecord" ADD CONSTRAINT "DailyRecord_institutionId_studentId_fkey" FOREIGN KEY ("institutionId", "studentId") REFERENCES "Student"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mark" ADD CONSTRAINT "Mark_institutionId_dailyRecordId_fkey" FOREIGN KEY ("institutionId", "dailyRecordId") REFERENCES "DailyRecord"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_institutionId_applicationId_fkey" FOREIGN KEY ("institutionId", "applicationId") REFERENCES "Application"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_institutionId_dailyRecordId_fkey" FOREIGN KEY ("institutionId", "dailyRecordId") REFERENCES "DailyRecord"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_institutionId_markId_fkey" FOREIGN KEY ("institutionId", "markId") REFERENCES "Mark"("institutionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Constraints that Prisma cannot represent in its schema.
ALTER TABLE "User"
    ADD CONSTRAINT "User_role_institution_check"
    CHECK ((role = 'INSTITUTION') = ("institutionId" IS NOT NULL));

ALTER TABLE "Institution"
    ADD CONSTRAINT "Institution_next_roll_check" CHECK ("nextRoll" > 0),
    ADD CONSTRAINT "Institution_review_check"
    CHECK (
        (status = 'PENDING' AND "reviewedById" IS NULL AND "reviewedAt" IS NULL)
        OR (status <> 'PENDING' AND "reviewedById" IS NOT NULL AND "reviewedAt" IS NOT NULL)
    );

ALTER TABLE "SchoolClass"
    ADD CONSTRAINT "SchoolClass_type_check" CHECK ("institutionType" = 'SCHOOL');

ALTER TABLE "CollegeDepartment"
    ADD CONSTRAINT "CollegeDepartment_type_check" CHECK ("institutionType" = 'COLLEGE');

ALTER TABLE "CollegeYear"
    ADD CONSTRAINT "CollegeYear_number_check" CHECK (number > 0);

ALTER TABLE "CollegeSemester"
    ADD CONSTRAINT "CollegeSemester_number_check" CHECK (number > 0);

ALTER TABLE "Application"
    ADD CONSTRAINT "Application_source_owner_check"
    CHECK ((source = 'ONLINE' AND "applicantId" IS NOT NULL) OR
           (source = 'WALK_IN' AND "applicantId" IS NULL AND status = 'ADMITTED')),
    ADD CONSTRAINT "Application_subject_check"
    CHECK (subject = 'CHILD' OR ("institutionType" = 'COLLEGE' AND source = 'ONLINE')),
    ADD CONSTRAINT "Application_target_check"
    CHECK (
        ("institutionType" = 'SCHOOL' AND "targetClassId" IS NOT NULL AND "targetCourseId" IS NULL)
        OR ("institutionType" = 'COLLEGE' AND "targetClassId" IS NULL AND "targetCourseId" IS NOT NULL)
    );

ALTER TABLE "ApplicationDocument"
    ADD CONSTRAINT "ApplicationDocument_size_check" CHECK ("sizeBytes" > 0);

ALTER TABLE "Student"
    ADD CONSTRAINT "Student_placement_check"
    CHECK (
        ("institutionType" = 'SCHOOL' AND "schoolSectionId" IS NOT NULL AND "collegeSemesterId" IS NULL)
        OR ("institutionType" = 'COLLEGE' AND "schoolSectionId" IS NULL AND "collegeSemesterId" IS NOT NULL)
    );

ALTER TABLE "StudentInvite"
    ADD CONSTRAINT "StudentInvite_expiry_check" CHECK ("expiresAt" > "issuedAt"),
    ADD CONSTRAINT "StudentInvite_redemption_check"
    CHECK (
        ("redeemedAt" IS NULL AND "redeemedById" IS NULL)
        OR ("redeemedById" IS NOT NULL AND "redeemedAt" IS NOT NULL
            AND "redeemedAt" >= "issuedAt" AND "redeemedAt" < "expiresAt")
    );

ALTER TABLE "Mark"
    ADD CONSTRAINT "Mark_score_check"
    CHECK (score >= 0 AND "maxScore" > 0 AND score <= "maxScore" AND "maxScore" <> 'NaN'::numeric);

ALTER TABLE "AuditEvent"
    ADD CONSTRAINT "AuditEvent_one_target_check"
    CHECK (num_nonnulls("applicationId", "dailyRecordId", "markId") = 1);

ALTER TABLE "LookupThrottle"
    ADD CONSTRAINT "LookupThrottle_counts_check" CHECK (attempts >= 0 AND failures BETWEEN 0 AND attempts);

