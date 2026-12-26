# Admissions and student tracking schema

```mermaid
erDiagram
    INSTITUTION o|--o{ USER : employs
    USER o|--o{ INSTITUTION : reviews
    USER ||--o{ REFRESH_SESSION : authenticates
    INSTITUTION ||--o{ SCHOOL_CLASS : offers
    SCHOOL_CLASS ||--o{ SCHOOL_SECTION : contains
    INSTITUTION ||--o{ COLLEGE_DEPARTMENT : contains
    COLLEGE_DEPARTMENT ||--o{ COLLEGE_COURSE : offers
    COLLEGE_COURSE ||--o{ COLLEGE_YEAR : contains
    COLLEGE_YEAR ||--o{ COLLEGE_SEMESTER : contains
    SCHOOL_CLASS o|--o{ APPLICATION : targets
    COLLEGE_COURSE o|--o{ APPLICATION : targets
    INSTITUTION ||--o{ APPLICATION : receives
    USER o|--o{ APPLICATION : submits
    APPLICATION ||--o{ APPLICATION_DOCUMENT : includes
    APPLICATION ||--o| APPLICATION_OFFICE_REVIEW : records
    USER ||--o{ APPLICATION_DOCUMENT : uploads
    APPLICATION ||--o| STUDENT : admits
    INSTITUTION ||--o{ STUDENT : enrolls
    SCHOOL_SECTION o|--o{ STUDENT : places
    COLLEGE_SEMESTER o|--o{ STUDENT : places
    USER ||--o{ STUDENT_LINK : holds
    STUDENT ||--o{ STUDENT_LINK : authorizes
    STUDENT ||--o{ STUDENT_INVITE : receives
    USER ||--o{ STUDENT_INVITE : issues
    USER o|--o{ STUDENT_INVITE : redeems
    STUDENT ||--o{ DAILY_RECORD : receives
    DAILY_RECORD ||--o{ MARK : includes
    USER ||--o{ AUDIT_EVENT : acts
    APPLICATION o|--o{ AUDIT_EVENT : records
    DAILY_RECORD o|--o{ AUDIT_EVENT : records
    MARK o|--o{ AUDIT_EVENT : records
    LOOKUP_THROTTLE {
        enum scope PK
        string keyDigest PK
        int attempts
        int failures
        datetime lockedUntil
    }
```

The [Prisma schema](../backend/prisma/schema.prisma) defines fields, indexes, and relations. The initial migration also defines PostgreSQL `CHECK` constraints for invariants Prisma cannot express in its schema syntax.

## Design for approval

| Area | Design |
| --- | --- |
| Accounts | Admin and applicant accounts are global. An institution account belongs to exactly one institution. School and college staff share an account role and get their institution type from their institution. The approval state is Pending, Approved, Rejected, or Disabled. Refresh sessions store token digests and a session family ID for rotation and revocation. |
| Academic placement | Schools manage classes and sections. Colleges manage departments, courses, numbered years, and numbered semesters. An application targets a school class or college course. An admitted student has a school section or a college semester, according to institution type. Bulk daily entry will use class, section, or semester membership. |
| Admissions | Online and walk-in admissions use the same application record, which owns the student's name and date of birth. Online applications have an applicant account. Self-applications are available for college applicants. A walk-in application is recorded as Admitted with a student record in the same transaction. Application status uses the six requested values. A student has a separate Active or Inactive enrollment status. Roll numbers are allocated from each institution's counter in the admission transaction and are unique within the institution. |
| Parent and applicant access | Admitting an online application creates a Parent or Self link for the applicant. Walk-in invites have a stored digest, expiry, and redemption information. The API will consume the invite and create a Parent link atomically. |
| Daily details | One record per student per calendar date holds attendance, homework, classwork, activities, and behaviour. A day can have several marks identified by subject and assessment, with a score and maximum score. Date of birth and daily record dates use PostgreSQL `DATE`. |
| Documents and auditing | Document metadata records the application, uploader, opaque storage key, allowed format, and file size. Files will be served from private storage through authorized API routes. Admission, attendance, and marks writes will record actor, time, and changed fields in the same transaction as the write. |
| Public lookup | Persistent throttle buckets use keyed digests for normalized IP and institution-plus-roll keys. The student bucket key can be derived for unknown rolls as well as existing rolls. Counters and lock expiry support the five-failure rule. The API will use an explicit allowlist for lookup responses. |

Composite foreign keys enforce same-institution relationships for academic placement, admissions, documents, student links, and daily records. The API will scope reads and writes to the caller's institution or student links and check institution approval. The API will also enforce application transitions, age requirements for self-applications, and document size and content validation.

The [README](../README.md) has the local startup and database test commands.
