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

## Web

Build and start:

```bash
cd apps/web
npm install
npm run build
npm start
```

Set the environment variables from `apps/web/.env.example` on the host. Vercel, a Node server, or Docker all work. The app uses the Next.js proxy in `src/proxy.ts` to keep the Supabase session in cookies.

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
