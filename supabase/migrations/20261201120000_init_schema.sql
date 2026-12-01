-- Smart Tuition ERP: core schema
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

create type public.app_role as enum (
  'super_admin', 'admin', 'accountant', 'teacher', 'attendance_staff', 'parent'
);
create type public.gender as enum ('male', 'female', 'other', 'unspecified');
create type public.person_status as enum ('active', 'inactive');
create type public.enrollment_status as enum ('active', 'withdrawn', 'completed');
create type public.attendance_status as enum ('present', 'absent', 'late', 'excused');
create type public.session_status as enum ('scheduled', 'in_progress', 'finalized', 'cancelled');
create type public.staff_category as enum ('teacher', 'administrative', 'accountant', 'assistant', 'other');
create type public.employment_status as enum ('active', 'on_leave', 'resigned', 'terminated');
create type public.salary_type as enum ('fixed_monthly', 'per_class', 'per_hour', 'commission');
create type public.payroll_status as enum ('draft', 'approved', 'paid', 'cancelled');
create type public.payroll_item_type as enum (
  'base', 'allowance', 'deduction', 'advance', 'bonus', 'class_pay', 'hour_pay', 'commission'
);
create type public.invoice_status as enum ('unpaid', 'partially_paid', 'paid', 'overdue', 'cancelled');
create type public.payment_method as enum ('cash', 'bank_transfer', 'online', 'other', 'carry_forward');
create type public.payment_status as enum ('completed', 'pending', 'failed', 'refunded');
create type public.discount_type as enum ('percentage', 'fixed');
create type public.notification_channel as enum ('whatsapp', 'email', 'in_app');
create type public.notification_status as enum ('queued', 'sent', 'failed', 'skipped');
create type public.share_mode as enum ('cloud_direct', 'manual_share');
create type public.announcement_audience as enum ('all', 'parents', 'staff', 'grade', 'class');

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.institutes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  logo_url text,
  address text,
  phone text,
  email text,
  whatsapp_number text,
  currency text not null default 'LKR',
  timezone text not null default 'Asia/Colombo',
  payment_instructions text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  code public.app_role not null unique,
  name text not null,
  description text not null
);

create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  institute_id uuid not null references public.institutes (id),
  role public.app_role not null default 'parent',
  full_name text not null,
  phone text,
  avatar_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.document_counters (
  institute_id uuid not null references public.institutes (id) on delete cascade,
  doc_type text not null,
  year int not null,
  last_value int not null default 0,
  primary key (institute_id, doc_type, year)
);

create table public.parents (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  user_id uuid references public.user_profiles (id),
  full_name text not null,
  phone text not null,
  whatsapp_number text,
  email text,
  address text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.grades (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  name text not null,
  level int not null check (level > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (institute_id, level)
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  name text not null,
  code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index subjects_name_unique on public.subjects (institute_id, lower(name)) where deleted_at is null;

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  user_id uuid unique references public.user_profiles (id),
  employee_code text,
  full_name text not null,
  photo_url text,
  phone text,
  address text,
  nic_passport text,
  category public.staff_category not null,
  designation text not null,
  joining_date date not null default current_date,
  employment_status public.employment_status not null default 'active',
  salary_type public.salary_type not null default 'fixed_monthly',
  basic_salary numeric(12,2) not null default 0 check (basic_salary >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index staff_employee_code_unique on public.staff (institute_id, employee_code) where employee_code is not null;

create table public.staff_bank_details (
  staff_id uuid primary key references public.staff (id) on delete cascade,
  bank_name text,
  bank_branch text,
  account_number text,
  updated_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  student_code text,
  full_name text not null,
  photo_url text,
  date_of_birth date,
  gender public.gender not null default 'unspecified',
  grade_id uuid references public.grades (id),
  school text,
  address text,
  emergency_contact_name text,
  emergency_contact_phone text,
  parent_id uuid references public.parents (id),
  enrollment_date date not null default current_date,
  status public.person_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index students_code_unique on public.students (institute_id, student_code) where student_code is not null;
create index students_name_trgm on public.students using gin (full_name gin_trgm_ops);
create index students_institute_idx on public.students (institute_id) where deleted_at is null;

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  grade_id uuid not null references public.grades (id),
  subject_id uuid not null references public.subjects (id),
  teacher_id uuid references public.staff (id),
  name text not null,
  monthly_fee numeric(12,2) not null default 0 check (monthly_fee >= 0),
  schedule_days int[] not null default '{}',
  start_time time not null,
  end_time time not null,
  classroom text,
  max_capacity int not null default 40 check (max_capacity > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_time > start_time)
);

create index classes_grade_subject_idx on public.classes (institute_id, grade_id, subject_id) where deleted_at is null;

create table public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  staff_id uuid not null references public.staff (id) on delete cascade,
  class_id uuid not null references public.classes (id) on delete cascade,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  unique (staff_id, class_id)
);

create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  class_id uuid not null references public.classes (id),
  session_date date not null,
  start_time time not null,
  end_time time not null,
  status public.session_status not null default 'scheduled',
  finalized_at timestamptz,
  finalized_by uuid references public.user_profiles (id),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_id, session_date, start_time)
);

create index class_sessions_date_idx on public.class_sessions (institute_id, session_date);

create table public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  student_id uuid not null references public.students (id),
  class_id uuid not null references public.classes (id),
  custom_monthly_fee numeric(12,2) check (custom_monthly_fee is null or custom_monthly_fee >= 0),
  enrolled_on date not null default current_date,
  withdrawn_on date,
  status public.enrollment_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index enrollments_active_unique
  on public.student_enrollments (student_id, class_id)
  where status = 'active';

create table public.student_qr_tokens (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references public.students (id) on delete cascade,
  token text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  rotated_at timestamptz
);

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  session_id uuid not null references public.class_sessions (id) on delete cascade,
  student_id uuid not null references public.students (id),
  status public.attendance_status not null,
  scanned_at timestamptz,
  marked_by uuid references public.user_profiles (id),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, student_id)
);

create table public.attendance_audit_logs (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  attendance_record_id uuid not null references public.attendance_records (id) on delete cascade,
  previous_status public.attendance_status,
  new_status public.attendance_status not null,
  changed_by uuid references public.user_profiles (id),
  reason text not null,
  created_at timestamptz not null default now()
);

create table public.staff_attendance (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  staff_id uuid not null references public.staff (id),
  attendance_date date not null,
  status public.attendance_status not null,
  check_in time,
  check_out time,
  hours numeric(6,2) not null default 0 check (hours >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (staff_id, attendance_date)
);

create table public.salary_structures (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  staff_id uuid not null unique references public.staff (id) on delete cascade,
  salary_type public.salary_type not null,
  basic_amount numeric(12,2) not null default 0,
  per_class_rate numeric(12,2) not null default 0,
  per_hour_rate numeric(12,2) not null default 0,
  commission_rate numeric(6,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.salary_adjustments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  staff_id uuid not null references public.staff (id) on delete cascade,
  item_type public.payroll_item_type not null,
  label text not null,
  amount numeric(12,2) not null,
  recurring boolean not null default true,
  created_at timestamptz not null default now(),
  check (item_type in ('allowance', 'deduction', 'advance', 'bonus'))
);

create table public.payroll (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  staff_id uuid not null references public.staff (id),
  period_month date not null,
  status public.payroll_status not null default 'draft',
  salary_type public.salary_type not null,
  basic_salary numeric(12,2) not null default 0,
  allowances_total numeric(12,2) not null default 0,
  deductions_total numeric(12,2) not null default 0,
  advances_total numeric(12,2) not null default 0,
  bonuses_total numeric(12,2) not null default 0,
  gross_salary numeric(12,2) not null default 0,
  net_salary numeric(12,2) not null default 0,
  payment_date date,
  payment_method public.payment_method,
  approved_by uuid references public.user_profiles (id),
  approved_at timestamptz,
  paid_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (extract(day from period_month) = 1)
);

create unique index payroll_period_unique
  on public.payroll (staff_id, period_month)
  where status <> 'cancelled';

create table public.payroll_items (
  id uuid primary key default gen_random_uuid(),
  payroll_id uuid not null references public.payroll (id) on delete cascade,
  item_type public.payroll_item_type not null,
  label text not null,
  amount numeric(12,2) not null,
  created_at timestamptz not null default now()
);

create table public.fee_structures (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  class_id uuid not null references public.classes (id) on delete cascade,
  amount numeric(12,2) not null check (amount >= 0),
  effective_from date not null default current_date,
  effective_to date,
  due_day int not null default 10 check (due_day between 1 and 28),
  created_at timestamptz not null default now()
);

create table public.discounts (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  student_id uuid references public.students (id),
  class_id uuid references public.classes (id),
  name text not null,
  discount_type public.discount_type not null,
  value numeric(12,2) not null check (value >= 0),
  reason text,
  valid_from date not null default current_date,
  valid_to date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  student_id uuid not null references public.students (id),
  invoice_number text not null unique,
  period_month date not null,
  invoice_date date not null default current_date,
  due_date date not null,
  status public.invoice_status not null default 'unpaid',
  subtotal numeric(12,2) not null default 0,
  discount_total numeric(12,2) not null default 0,
  previous_balance numeric(12,2) not null default 0,
  total_amount numeric(12,2) not null default 0,
  amount_paid numeric(12,2) not null default 0,
  balance numeric(12,2) not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (extract(day from period_month) = 1)
);

create unique index invoices_open_period_unique
  on public.invoices (student_id, period_month)
  where status <> 'cancelled';

create index invoices_status_idx on public.invoices (institute_id, status, due_date);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  class_id uuid references public.classes (id),
  description text not null,
  amount numeric(12,2) not null,
  discount_amount numeric(12,2) not null default 0,
  line_total numeric(12,2) not null
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  student_id uuid not null references public.students (id),
  invoice_id uuid references public.invoices (id),
  receipt_number text not null unique,
  amount numeric(12,2) not null check (amount > 0),
  method public.payment_method not null,
  status public.payment_status not null default 'completed',
  paid_at timestamptz not null default now(),
  reference text,
  notes text,
  recorded_by uuid references public.user_profiles (id),
  created_at timestamptz not null default now()
);

create index payments_paid_at_idx on public.payments (institute_id, paid_at);

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete cascade,
  invoice_id uuid not null references public.invoices (id),
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  title text not null,
  body text not null,
  audience public.announcement_audience not null default 'all',
  grade_id uuid references public.grades (id),
  class_id uuid references public.classes (id),
  created_by uuid references public.user_profiles (id),
  created_at timestamptz not null default now()
);

create table public.notification_templates (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  template_key text not null,
  channel public.notification_channel not null default 'whatsapp',
  name text not null,
  body text not null,
  updated_at timestamptz not null default now(),
  unique (institute_id, template_key)
);

create table public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  channel public.notification_channel not null,
  template_key text,
  recipient text,
  message text not null,
  status public.notification_status not null default 'queued',
  error text,
  related_type text,
  related_id uuid,
  created_by uuid references public.user_profiles (id),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create table public.system_settings (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null unique references public.institutes (id),
  default_due_day int not null default 10 check (default_due_day between 1 and 28),
  late_threshold_minutes int not null default 15 check (late_threshold_minutes >= 0),
  whatsapp_phone_number_id text,
  whatsapp_enabled boolean not null default false,
  attendance_staff_can_finalize boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.whatsapp_targets (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id),
  class_id uuid references public.classes (id),
  label text not null,
  phone_e164 text,
  share_mode public.share_mode not null default 'manual_share',
  notes text,
  created_at timestamptz not null default now()
);

create index notification_logs_created_idx on public.notification_logs (institute_id, created_at desc);
