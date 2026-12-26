BEGIN;

ALTER TABLE "Application"
    ADD COLUMN "guardianName" VARCHAR(160),
    ADD COLUMN "caste" VARCHAR(120),
    ADD COLUMN "occupation" VARCHAR(120),
    ADD COLUMN "qualification" VARCHAR(120),
    ADD COLUMN "income" DECIMAL(12, 2),
    ADD COLUMN "admissionFee" DECIMAL(12, 2),
    ADD COLUMN "tuitionFee" DECIMAL(12, 2),
    ADD COLUMN "guardianSignature" VARCHAR(160),
    ADD COLUMN "temporaryAddress" VARCHAR(500),
    ADD COLUMN "permanentAddress" VARCHAR(500),
    ADD CONSTRAINT "Application_form_amounts_check"
        CHECK ("income" >= 0 AND "admissionFee" >= 0 AND "tuitionFee" >= 0);

CREATE TABLE "ApplicationOfficeReview" (
    "institutionId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "registrationFee" DECIMAL(12, 2),
    "committeeReport" VARCHAR(4000),
    "principalSignature" VARCHAR(160),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ApplicationOfficeReview_pkey" PRIMARY KEY ("institutionId", "applicationId"),
    CONSTRAINT "ApplicationOfficeReview_registration_fee_check" CHECK ("registrationFee" >= 0),
    CONSTRAINT "ApplicationOfficeReview_institutionId_applicationId_fkey"
        FOREIGN KEY ("institutionId", "applicationId") REFERENCES "Application"("institutionId", "id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);

COMMIT;
