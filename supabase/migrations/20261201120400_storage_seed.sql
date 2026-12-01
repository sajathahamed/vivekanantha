-- Storage, realtime, and institute seed

insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

create policy media_public_read on storage.objects
  for select using (bucket_id = 'media');

create policy media_staff_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and public.has_any_role(array['super_admin', 'admin', 'teacher', 'accountant']::public.app_role[])
  );

create policy media_staff_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'media'
    and public.has_any_role(array['super_admin', 'admin', 'teacher', 'accountant']::public.app_role[])
  );

create policy documents_staff_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents'
    and public.current_role() in ('super_admin', 'admin', 'accountant', 'teacher', 'attendance_staff', 'parent')
  );

create policy documents_staff_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documents'
    and public.current_role() in ('super_admin', 'admin', 'accountant', 'teacher', 'attendance_staff')
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attendance_records'
  ) then
    alter publication supabase_realtime add table public.attendance_records;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'class_sessions'
  ) then
    alter publication supabase_realtime add table public.class_sessions;
  end if;
end $$;

insert into public.institutes (
  name, address, phone, email, whatsapp_number, currency, timezone, payment_instructions
)
select
  'Smart Tuition Institute',
  'Colombo',
  '',
  '',
  '',
  'LKR',
  'Asia/Colombo',
  'Pay at the institute office or by bank transfer. Quote the invoice number on the transfer.'
where not exists (select 1 from public.institutes);

insert into public.roles (code, name, description)
values
  ('super_admin', 'Super Admin', 'Full system access, users, configuration, and financial reports'),
  ('admin', 'Admin', 'Students, classes, subjects, teachers, and attendance'),
  ('accountant', 'Accountant', 'Fees, payments, invoices, and payroll'),
  ('teacher', 'Teacher', 'Assigned classes, attendance, and relevant student information'),
  ('attendance_staff', 'Attendance Staff', 'QR attendance scanning and session finalizing when permitted'),
  ('parent', 'Parent', 'Own children''s attendance, invoices, and receipts')
on conflict (code) do nothing;

insert into public.grades (institute_id, name, level)
select i.id, 'Grade ' || g, g
from public.institutes i
cross join generate_series(1, 11) g
where not exists (
  select 1 from public.grades existing where existing.institute_id = i.id and existing.level = g
);

insert into public.subjects (institute_id, name, code)
select i.id, s.name, s.code
from public.institutes i
cross join (values
  ('Mathematics', 'MAT'),
  ('English', 'ENG'),
  ('Science', 'SCI'),
  ('Tamil', 'TAM'),
  ('Sinhala', 'SIN'),
  ('History', 'HIS'),
  ('Geography', 'GEO'),
  ('ICT', 'ICT'),
  ('Commerce', 'COM')
) as s(name, code)
where not exists (
  select 1 from public.subjects existing
  where existing.institute_id = i.id and lower(existing.name) = lower(s.name)
);

insert into public.system_settings (institute_id, default_due_day, late_threshold_minutes)
select i.id, 10, 15
from public.institutes i
where not exists (select 1 from public.system_settings ss where ss.institute_id = i.id);

insert into public.notification_templates (institute_id, template_key, channel, name, body)
select i.id, t.key, 'whatsapp', t.name, t.body
from public.institutes i
cross join (values
  ('attendance_summary', 'Attendance summary',
   E'{{class_name}} Attendance\n\nDate: {{date}}\n\nTotal Students: {{total}}\nPresent: {{present}}\nAbsent: {{absent}}\nAttendance: {{percentage}}%\n\nThe attendance report is attached or shared with this message.'),
  ('fee_reminder', 'Fee reminder',
   E'Fee reminder for {{student_name}} ({{student_code}})\n\nInvoice {{invoice_number}} is due on {{due_date}}.\nBalance: {{balance}}\n\n{{payment_instructions}}'),
  ('payment_confirmation', 'Payment confirmation',
   E'Payment received for {{student_name}}.\n\nReceipt {{receipt_number}}\nAmount: {{amount}}\nMethod: {{method}}\nInvoice {{invoice_number}}\nRemaining balance: {{balance}}'),
  ('invoice_delivery', 'Invoice',
   E'Invoice {{invoice_number}} for {{student_name}}\n\nPeriod: {{period}}\nTotal: {{total}}\nBalance: {{balance}}\nDue: {{due_date}}'),
  ('announcement', 'Announcement', E'{{title}}\n\n{{body}}'),
  ('schedule_update', 'Schedule update', E'Class schedule update\n\n{{class_name}}\n{{details}}'),
  ('salary_processed', 'Salary processed', E'Salary for {{month}} has been processed for {{employee_name}}. Net salary: {{net}}'),
  ('enrollment', 'New enrollment', E'{{student_name}} ({{student_code}}) has been enrolled in {{class_name}}.')
) as t(key, name, body)
where not exists (
  select 1 from public.notification_templates nt
  where nt.institute_id = i.id and nt.template_key = t.key
);

create or replace function public.load_demo_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_institute_id();
  v_grade uuid;
  v_class uuid;
  v_parent uuid;
  v_teacher uuid;
  v_student uuid;
  i int;
begin
  if not public.has_any_role(array['super_admin', 'admin']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  if exists (select 1 from public.students where institute_id = v_inst and deleted_at is null) then
    raise exception 'Demo data was not loaded because students already exist';
  end if;

  perform public.provision_standard_classes();

  insert into public.staff (
    institute_id, full_name, phone, category, designation, salary_type, basic_salary, joining_date
  ) values (
    v_inst, 'Sample Teacher', '94770000001', 'teacher', 'Senior Teacher', 'per_class', 0, current_date
  ) returning id into v_teacher;

  insert into public.salary_structures (
    institute_id, staff_id, salary_type, basic_amount, per_class_rate, per_hour_rate, commission_rate
  ) values (v_inst, v_teacher, 'per_class', 0, 1500, 0, 0);

  update public.classes
    set teacher_id = v_teacher
    where id = (
      select c.id from public.classes c
      join public.grades g on g.id = c.grade_id
      join public.subjects s on s.id = c.subject_id
      where c.institute_id = v_inst and g.level = 8 and s.name = 'Mathematics'
      limit 1
    )
    returning id into v_class;

  insert into public.parents (institute_id, full_name, phone, whatsapp_number)
  values (v_inst, 'Sample Parent', '94770000002', '94770000002')
  returning id into v_parent;

  select id into v_grade from public.grades where institute_id = v_inst and level = 8;

  for i in 1..4 loop
    insert into public.students (
      institute_id, full_name, gender, grade_id, school, parent_id, enrollment_date, status,
      emergency_contact_name, emergency_contact_phone
    ) values (
      v_inst,
      'Sample Student ' || i,
      case when i % 2 = 0 then 'female' else 'male' end::public.gender,
      v_grade,
      'Sample College',
      v_parent,
      current_date - 30,
      'active',
      'Sample Parent',
      '94770000002'
    ) returning id into v_student;

    insert into public.student_enrollments (institute_id, student_id, class_id, custom_monthly_fee)
    values (v_inst, v_student, v_class, case when i = 4 then 3000 else null end);
  end loop;

  insert into public.discounts (
    institute_id, student_id, name, discount_type, value, reason, valid_from
  )
  select v_inst, s.id, 'Sample scholarship', 'percentage', 20, 'Development sample', current_date
  from public.students s
  where s.institute_id = v_inst and s.full_name = 'Sample Student 1';

  return jsonb_build_object('class_id', v_class, 'teacher_id', v_teacher);
end;
$$;

revoke all on function public.load_demo_data() from public, anon;
grant execute on function public.load_demo_data() to authenticated;
