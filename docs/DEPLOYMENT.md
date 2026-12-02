# Production deployment

## Supabase

1. Run the SQL migrations in filename order on the production project.
2. Confirm Row Level Security is enabled. The SQL does this for every application table.
3. In Authentication, decide whether new email signups should be confirmed. The first confirmed user is Super Admin. After that, public signup creates a parent profile. Staff roles must be assigned with the service role, which only the server API route can use.
4. Create Storage buckets if the migration could not: public `media` and private `documents`.
5. Add the web and mobile URLs to Authentication redirect allow-list.
6. Store secrets only in Supabase Edge Function secrets or the web host:
   - `WHATSAPP_TOKEN`
   - `WHATSAPP_PHONE_NUMBER_ID`
   - `SUPABASE_SERVICE_ROLE_KEY` on the Next.js server only

Do not put the service role key, WhatsApp token, or database password in `NEXT_PUBLIC_` or `EXPO_PUBLIC_` variables.

Deploy the optional notifier with the Supabase CLI from a machine that owns the project:

```bash
supabase functions deploy notify --project-ref aofepbibvmjlyfdrwgjs
supabase secrets set WHATSAPP_TOKEN=... WHATSAPP_PHONE_NUMBER_ID=...
```

The web app already sends individual WhatsApp messages through `apps/web/src/app/api/whatsapp/route.ts` when those variables exist on the Next.js host. Group messages stay manual.

## Web on Vercel

The Next.js app lives in `apps/web`. `apps/web/vercel.json` selects the Next.js framework, the Singapore region, and the public Supabase URL and publishable key.

1. Import this repository in Vercel.
2. Set **Root Directory** to `apps/web`. Leave the framework as Next.js. Install and build commands come from `apps/web/vercel.json`.
3. Add these server environment variables in the Vercel project. Do not prefix them with `NEXT_PUBLIC_`:
   - `SUPABASE_SERVICE_ROLE_KEY` so admins can create staff logins
   - `WHATSAPP_TOKEN`
   - `WHATSAPP_PHONE_NUMBER_ID`
4. In Supabase Authentication, add the Vercel URL to the site URL and the redirect allow-list.
5. Deploy.

The public Supabase values are already in `apps/web/vercel.json`. The service role key and WhatsApp token are read only by the server routes in `src/app/api`.

Local production check:

```bash
cd apps/web
npm install
npm run build
npm start
```

## Mobile

```bash
cd apps/mobile
npx expo start
```

For store builds, use EAS Build. Add an iOS camera usage description and the Android camera permission; the `expo-camera` config plugin does this when you prebuild. Ship the publishable key only.

## Operations checklist

- Change the first Super Admin password after the initial sign-in.
- Set the institute name, payment instructions, currency, and due day in Settings.
- Use **Provision Grades 1–11** before enrolling students, or create classes individually.
- Generate class sessions for the week before attendance, or open a single session from Attendance.
- Generate invoices at the start of the month, then record payments against each invoice.
- Calculate payroll, add adjustments while it is a draft, approve it, mark it paid, and download the salary slip.
- Review `notification_logs` when a WhatsApp send fails.

## Backups

Use Supabase scheduled backups. Financial tables (`invoices`, `payments`, `payroll`) are not hard-deleted by the app. Students, staff, and classes use `deleted_at`.
