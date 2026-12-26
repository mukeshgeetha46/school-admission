# Admissions and Student Tracking

An Angular and Express application for school and college admissions, student enrollment, and daily tracking. PostgreSQL stores the application data and Prisma manages schema migrations.

## Start locally

Install Node.js 26 LTS and start PostgreSQL on your machine. PostgreSQL 17 is the verified version. Create an empty database named `school-admission` in pgAdmin, or create it from PowerShell with the PostgreSQL command-line tool.

```powershell
& "C:\Program Files\PostgreSQL\17\bin\createdb.exe" -h localhost -p 5432 -U postgres school-admission
```

Use the database name and PostgreSQL login you configured. If the database already exists, continue with it. From the project root, install dependencies and prepare the local environment.

```sh
npm ci
npm run setup:env
```

Set `DATABASE_URL` in `.env` to match your local PostgreSQL username, password, port and database. For example, `postgresql://postgres:YOUR_PASSWORD@localhost:5432/school-admission`. Percent-encode special characters in the password when using a connection URL. The setup command preserves existing environment values and generates any missing signing and lookup keys.

```sh
npm run db:migrate -w backend
npm run build
npm run db:seed -w backend
npm run dev
```

Open **http://localhost:4200**. Angular forwards API requests to port 3000.

## Demo accounts

The default demo password is `Admissions-demo-2026!`. Set `DEMO_PASSWORD` before seeding to choose a different password for newly created demo accounts.

| Account | Email |
| --- | --- |
| Admin | `admin@demo.example` |
| Cedar Grove School | `school@demo.example` |
| Riverbend College | `college@demo.example` |
| Parent | `parent@demo.example` |

The seed creates two approved institutions, four admitted students, and sample attendance and marks. The parent account is linked to two of those students. Re-running the seed preserves existing demo records.

To try public lookup, select **Cedar Grove School** and enter roll number **1** and date of birth **2014-05-14**.

## Try the admission flow

1. Sign in as the parent. Choose **Browse institutions** in the sidebar and open the Cedar Grove School card. Complete the admission form for Class 6. The guardian, address, and fee details are optional and the signature is typed. Submit the form or save a draft to attach supporting documents first. You can reopen the application under **My applications**.
2. Sign in as the school. In the **Applications** table, select **View application**. Start review, check the submitted fields and documents, and save the registration fee, committee report, and typed principal signature under **For office use**. Approve the application to make the PDF letter available under the parent's **Approval notices**. Admit the student to Section A to generate a roll number.
3. Open **Daily details**, select the class and date, load the roster, enter attendance and work, and save. Expand a student row to record a mark or exam result.
4. Sign in as the parent. Choose **My students** and select **Daily details** for the admitted student. The records page shows attendance, schoolwork, and marks. **Student lookup** under **Public access** accepts the institution, roll number, and date of birth.
5. To try a walk-in admission, sign in as the school and use **Walk-in admission**. The confirmation shows the roll number and a **Copy code** button. Share the code privately with the parent, who can enter it under **My students → Link a student**. The code expires in 48 hours and can be redeemed once.

## Build and test

```sh
npm run build
npm test
npm run db:test -w backend
```

`npm test` runs the frontend smoke test, Prisma validation, and the backend test suite. Set `TEST_DATABASE_URL` to a separate, migrated PostgreSQL test database to enable the full API integration test. That test creates unique fixtures and leaves them in the test database. `db:test` uses `DATABASE_URL` and rolls back its fixture transaction.

The integration test covers approval and account roles, refresh-token rotation, online and walk-in enrollment, private document access, cross-institution and cross-parent isolation, daily records and audit events, and public lookup lockout and recovery.

## Configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection for the API, migrations, and seed |
| `APP_ORIGIN` | Exact browser origin. The local default is `http://localhost:4200` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Independent 32-byte hex signing keys |
| `LOOKUP_KEY_SECRET` | Independent 32-byte hex key for throttle identifiers |
| `TRUST_PROXY_IPS` | Optional comma-separated IP addresses of trusted reverse proxies |
| `DOCUMENT_STORAGE_DIR` | Private document directory, relative to the backend workspace or absolute. Keep it outside served directories |

Documents are limited to 10 MiB and served through authenticated downloads. Lookup returns a uniform error and locks a student or IP for 15 minutes after five failed attempts. API routes enforce account roles and institution and student scopes.

See the [ER diagram and schema decisions](docs/schema.md) and [Prisma schema](backend/prisma/schema.prisma).
