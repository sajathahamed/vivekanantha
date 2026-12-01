# Smart Tuition

Tuition institute system for Grades 1–11: classes and subjects, multi-class student enrollment, QR attendance, invoices, payroll, and a mobile scanner. The web dashboard and the Expo app use the same Supabase project.

## Apps

- `apps/web` — Next.js admin dashboard
- `apps/mobile` — Expo app for Android and iOS
- `supabase/migrations` — PostgreSQL schema, functions, and row level security
- `supabase/functions/notify` — optional WhatsApp Cloud API function

## 1. Apply the database

The publishable key cannot create tables. In the Supabase SQL editor for project `aofepbibvmjlyfdrwgjs`, run these files in order:

1. `supabase/migrations/20261201120000_init_schema.sql`
2. `supabase/migrations/20261201120100_functions.sql`
3. `supabase/migrations/20261201120200_finance_payroll.sql`
4. `supabase/migrations/20261201120300_rls.sql`
5. `supabase/migrations/20261201120400_storage_seed.sql`

That creates the institute, Grades 1–11, core subjects, roles, and message templates. It does not create a login. Email confirmation is enabled on this project, so the first confirmed user becomes Super Admin.

## 2. Web dashboard

```bash
cd apps/web
npm install
npm run dev
```

`apps/web/.env.local` points at the Supabase project. Copy `.env.example` if you clone this elsewhere.

Optional server environment variables, never exposed to the browser or the mobile app:

- `SUPABASE_SERVICE_ROLE_KEY` — lets Super Admin and Admin create staff logins
- `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` — send WhatsApp Cloud API messages to individual numbers

## 3. Mobile app

```bash
cd apps/mobile
npx expo start
```

Use the same email and password as the web app. The scanner asks for the camera and records attendance through the `scan_attendance` database function, which rejects duplicate scans.

## What the system does

- A student can enroll in many subjects. Fees can differ by class, with an optional custom fee, scholarship, or discount.
- QR codes store a random token (`TMS1.` plus 24 random bytes). They do not contain a name, phone number, or address.
- Scanning marks a student present, or late after the configured threshold. Unscanned students stay unmarked until an authorized person finalizes the session. Finalizing is the only step that marks the rest absent, and every correction is written to an audit log.
- Monthly invoices carry forward an earlier balance, accept partial cash, transfer, or online payments, and produce a receipt number.
- Payroll supports fixed, per-class, per-hour, and commission structures, plus allowances, deductions, advances, and bonuses. Drafts are reviewed, approved, and then marked paid.
- Class saves are rejected when the teacher or classroom is already booked on an overlapping day and time.

## WhatsApp

The official Cloud API is used for individual messages when the server token is set. It does not post into ordinary WhatsApp groups. Attendance summaries, invoices, and announcements therefore also open a `wa.me` share link so someone can send the text and PDF into a group manually. Delivery attempts are stored in `notification_logs`.

## Roles

| Role | Access |
| --- | --- |
| Super Admin | Full access, users, and configuration |
| Admin | Students, classes, staff, attendance |
| Accountant | Fees, invoices, payroll, and bank details |
| Teacher | Assigned classes, their students, and their attendance |
| Attendance staff | Scanning and finalizing when settings allow it |
| Parent | Own children’s attendance, invoices, and receipts |

Bank account numbers are in a separate table that only Super Admin and Accountant can read. Attendance writes go through database functions so a client cannot insert a duplicate scan directly.

## Sample data

Settings includes **Load sample data**. It adds a sample teacher and four sample students only when the institute has no students yet. Remove those records from the dashboard when you are finished testing.

## Checks

```bash
cd apps/web
npm test
npx tsc --noEmit
```
