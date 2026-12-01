-- Row Level Security

create or replace function public.can_view_student(p_student uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.students s
    where s.id = p_student
      and s.institute_id = public.current_institute_id()
      and s.deleted_at is null
      and (
        public.current_role() in ('super_admin', 'admin', 'accountant', 'attendance_staff')
        or (
          public.current_role() = 'teacher'
          and exists (
            select 1 from public.student_enrollments e
            where e.student_id = s.id
              and e.status = 'active'
              and public.teacher_can_access_class(e.class_id)
          )
        )
        or (
          public.current_role() = 'parent'
          and exists (
            select 1 from public.parents p
            where p.id = s.parent_id and p.user_id = auth.uid() and p.deleted_at is null
          )
        )
      )
  );
$$;

create or replace function public.can_view_class(p_class uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.classes c
    where c.id = p_class
      and c.institute_id = public.current_institute_id()
      and c.deleted_at is null
      and (
        public.current_role() in ('super_admin', 'admin', 'accountant', 'attendance_staff', 'teacher')
        or (
          public.current_role() = 'parent'
          and exists (
            select 1
            from public.student_enrollments e
            join public.students s on s.id = e.student_id
            join public.parents p on p.id = s.parent_id
            where e.class_id = c.id and e.status = 'active' and p.user_id = auth.uid()
          )
        )
      )
  );
$$;

create or replace function public.manage_academic()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_any_role(array['super_admin', 'admin']::public.app_role[]);
$$;

create or replace function public.manage_finance()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_any_role(array['super_admin', 'admin', 'accountant']::public.app_role[]);
$$;

create or replace function public.view_finance()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_any_role(array['super_admin', 'admin', 'accountant']::public.app_role[]);
$$;

alter table public.institutes enable row level security;
alter table public.roles enable row level security;
alter table public.user_profiles enable row level security;
alter table public.document_counters enable row level security;
alter table public.parents enable row level security;
alter table public.grades enable row level security;
alter table public.subjects enable row level security;
alter table public.staff enable row level security;
alter table public.staff_bank_details enable row level security;
alter table public.students enable row level security;
alter table public.classes enable row level security;
alter table public.teacher_assignments enable row level security;
alter table public.class_sessions enable row level security;
alter table public.student_enrollments enable row level security;
alter table public.student_qr_tokens enable row level security;
alter table public.attendance_records enable row level security;
alter table public.attendance_audit_logs enable row level security;
alter table public.staff_attendance enable row level security;
alter table public.salary_structures enable row level security;
alter table public.salary_adjustments enable row level security;
alter table public.payroll enable row level security;
alter table public.payroll_items enable row level security;
alter table public.fee_structures enable row level security;
alter table public.discounts enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.announcements enable row level security;
alter table public.notification_templates enable row level security;
alter table public.notification_logs enable row level security;
alter table public.system_settings enable row level security;
alter table public.whatsapp_targets enable row level security;

create policy institutes_select on public.institutes for select to authenticated
  using (id = public.current_institute_id() and deleted_at is null);
create policy institutes_update on public.institutes for update to authenticated
  using (id = public.current_institute_id() and public.manage_academic())
  with check (id = public.current_institute_id() and public.manage_academic());

create policy roles_select on public.roles for select to authenticated using (true);

create policy profiles_select on public.user_profiles for select to authenticated
  using (
    id = auth.uid()
    or (institute_id = public.current_institute_id() and public.manage_academic())
  );
create policy profiles_update on public.user_profiles for update to authenticated
  using (
    institute_id = public.current_institute_id()
    and (id = auth.uid() or public.manage_academic())
  )
  with check (institute_id = public.current_institute_id());

create policy parents_select on public.parents for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and deleted_at is null
    and (
      public.current_role() in ('super_admin', 'admin', 'accountant', 'attendance_staff', 'teacher')
      or user_id = auth.uid()
    )
  );
create policy parents_write on public.parents for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy grades_select on public.grades for select to authenticated
  using (institute_id = public.current_institute_id() and deleted_at is null);
create policy grades_write on public.grades for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy subjects_select on public.subjects for select to authenticated
  using (institute_id = public.current_institute_id() and deleted_at is null);
create policy subjects_write on public.subjects for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy staff_select on public.staff for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and deleted_at is null
    and public.current_role() in ('super_admin', 'admin', 'accountant', 'teacher', 'attendance_staff')
  );
create policy staff_write on public.staff for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy bank_select on public.staff_bank_details for select to authenticated
  using (
    public.has_any_role(array['super_admin', 'accountant']::public.app_role[])
    and exists (
      select 1 from public.staff s
      where s.id = staff_id and s.institute_id = public.current_institute_id()
    )
  );
create policy bank_write on public.staff_bank_details for all to authenticated
  using (
    public.has_any_role(array['super_admin', 'accountant']::public.app_role[])
    and exists (
      select 1 from public.staff s
      where s.id = staff_id and s.institute_id = public.current_institute_id()
    )
  )
  with check (
    public.has_any_role(array['super_admin', 'accountant']::public.app_role[])
    and exists (
      select 1 from public.staff s
      where s.id = staff_id and s.institute_id = public.current_institute_id()
    )
  );

create policy students_select on public.students for select to authenticated
  using (public.can_view_student(id));
create policy students_insert on public.students for insert to authenticated
  with check (institute_id = public.current_institute_id() and public.manage_academic());
create policy students_update on public.students for update to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy classes_select on public.classes for select to authenticated
  using (public.can_view_class(id));
create policy classes_write on public.classes for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy assignments_select on public.teacher_assignments for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and public.current_role() in ('super_admin', 'admin', 'accountant', 'teacher', 'attendance_staff')
  );
create policy assignments_write on public.teacher_assignments for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy sessions_select on public.class_sessions for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and (
      public.current_role() in ('super_admin', 'admin', 'accountant', 'attendance_staff')
      or (public.current_role() = 'teacher' and public.teacher_can_access_class(class_id))
      or (public.current_role() = 'parent' and public.can_view_class(class_id))
    )
  );
create policy sessions_write on public.class_sessions for all to authenticated
  using (
    institute_id = public.current_institute_id()
    and (
      public.manage_academic()
      or public.current_role() = 'attendance_staff'
      or (public.current_role() = 'teacher' and public.teacher_can_access_class(class_id))
    )
  )
  with check (
    institute_id = public.current_institute_id()
    and (
      public.manage_academic()
      or public.current_role() = 'attendance_staff'
      or (public.current_role() = 'teacher' and public.teacher_can_access_class(class_id))
    )
  );

create policy enrollments_select on public.student_enrollments for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and (public.can_view_student(student_id) or public.can_view_class(class_id))
  );
create policy enrollments_write on public.student_enrollments for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy qr_select on public.student_qr_tokens for select to authenticated
  using (
    public.has_any_role(array['super_admin', 'admin', 'attendance_staff']::public.app_role[])
    and exists (
      select 1 from public.students s
      where s.id = student_id and s.institute_id = public.current_institute_id() and s.deleted_at is null
    )
  );

create policy attendance_select on public.attendance_records for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and (
      public.current_role() in ('super_admin', 'admin', 'accountant', 'attendance_staff')
      or public.can_view_student(student_id)
    )
  );

create policy audit_select on public.attendance_audit_logs for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and public.current_role() in ('super_admin', 'admin', 'teacher', 'attendance_staff')
  );

create policy staff_attendance_select on public.staff_attendance for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and (
      public.current_role() in ('super_admin', 'admin', 'accountant')
      or exists (select 1 from public.staff s where s.id = staff_id and s.user_id = auth.uid())
    )
  );
create policy staff_attendance_write on public.staff_attendance for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_finance())
  with check (institute_id = public.current_institute_id() and public.manage_finance());

create policy salary_select on public.salary_structures for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and (
      public.manage_finance()
      or exists (select 1 from public.staff s where s.id = staff_id and s.user_id = auth.uid())
    )
  );
create policy salary_write on public.salary_structures for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_finance())
  with check (institute_id = public.current_institute_id() and public.manage_finance());

create policy adjustments_select on public.salary_adjustments for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and (
      public.manage_finance()
      or exists (select 1 from public.staff s where s.id = staff_id and s.user_id = auth.uid())
    )
  );
create policy adjustments_write on public.salary_adjustments for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_finance())
  with check (institute_id = public.current_institute_id() and public.manage_finance());

create policy payroll_select on public.payroll for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and (
      public.manage_finance()
      or exists (select 1 from public.staff s where s.id = staff_id and s.user_id = auth.uid())
    )
  );
create policy payroll_items_select on public.payroll_items for select to authenticated
  using (
    exists (
      select 1 from public.payroll p
      where p.id = payroll_id
        and p.institute_id = public.current_institute_id()
        and (
          public.manage_finance()
          or exists (select 1 from public.staff s where s.id = p.staff_id and s.user_id = auth.uid())
        )
    )
  );

create policy fees_select on public.fee_structures for select to authenticated
  using (institute_id = public.current_institute_id() and public.view_finance());

create policy discounts_all on public.discounts for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_finance())
  with check (institute_id = public.current_institute_id() and public.manage_finance());
create policy discounts_select on public.discounts for select to authenticated
  using (institute_id = public.current_institute_id() and public.view_finance());

create policy invoices_select on public.invoices for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and (public.view_finance() or public.can_view_student(student_id))
  );
create policy invoice_items_select on public.invoice_items for select to authenticated
  using (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_id
        and i.institute_id = public.current_institute_id()
        and (public.view_finance() or public.can_view_student(i.student_id))
    )
  );

create policy payments_select on public.payments for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and (public.view_finance() or public.can_view_student(student_id))
  );
create policy allocations_select on public.payment_allocations for select to authenticated
  using (
    exists (
      select 1 from public.payments p
      where p.id = payment_id
        and p.institute_id = public.current_institute_id()
        and (public.view_finance() or public.can_view_student(p.student_id))
    )
  );

create policy announcements_select on public.announcements for select to authenticated
  using (institute_id = public.current_institute_id());
create policy announcements_write on public.announcements for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy templates_select on public.notification_templates for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and public.current_role() in ('super_admin', 'admin', 'accountant')
  );
create policy templates_write on public.notification_templates for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

create policy logs_select on public.notification_logs for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and public.current_role() in ('super_admin', 'admin', 'accountant')
  );
create policy logs_insert on public.notification_logs for insert to authenticated
  with check (
    institute_id = public.current_institute_id()
    and public.current_role() in ('super_admin', 'admin', 'accountant', 'teacher', 'attendance_staff')
  );

create policy settings_select on public.system_settings for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and public.current_role() <> 'parent'
  );
create policy settings_write on public.system_settings for all to authenticated
  using (institute_id = public.current_institute_id() and public.has_any_role(array['super_admin', 'admin']::public.app_role[]))
  with check (institute_id = public.current_institute_id() and public.has_any_role(array['super_admin', 'admin']::public.app_role[]));

create policy whatsapp_select on public.whatsapp_targets for select to authenticated
  using (
    institute_id = public.current_institute_id()
    and public.current_role() in ('super_admin', 'admin', 'teacher', 'attendance_staff')
  );
create policy whatsapp_write on public.whatsapp_targets for all to authenticated
  using (institute_id = public.current_institute_id() and public.manage_academic())
  with check (institute_id = public.current_institute_id() and public.manage_academic());

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.document_counters from authenticated, anon;
revoke insert, update, delete on public.attendance_records from authenticated;
revoke insert, update, delete on public.attendance_audit_logs from authenticated;
revoke insert, update, delete on public.student_qr_tokens from authenticated;
revoke insert, update, delete on public.invoices from authenticated;
revoke insert, update, delete on public.invoice_items from authenticated;
revoke insert, update, delete on public.payments from authenticated;
revoke insert, update, delete on public.payment_allocations from authenticated;
revoke insert, update, delete on public.payroll from authenticated;
revoke insert, update, delete on public.payroll_items from authenticated;
revoke insert, update, delete on public.fee_structures from authenticated;
revoke insert on public.user_profiles from authenticated;
revoke insert, update, delete on public.roles from authenticated;

grant usage on schema public to anon, authenticated;

-- Execute rights. Default public grants are removed from sensitive functions.
do $$
declare
  fn text;
begin
  for fn in
    select p.oid::regprocedure::text
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    execute format('revoke all on function %s from public', fn);
    execute format('revoke all on function %s from anon', fn);
  end loop;
end $$;

grant execute on function public.current_institute_id() to authenticated;
grant execute on function public.current_role() to authenticated;
grant execute on function public.has_any_role(public.app_role[]) to authenticated;
grant execute on function public.can_view_student(uuid) to authenticated;
grant execute on function public.can_view_class(uuid) to authenticated;
grant execute on function public.manage_academic() to authenticated;
grant execute on function public.manage_finance() to authenticated;
grant execute on function public.view_finance() to authenticated;
grant execute on function public.teacher_can_access_class(uuid) to authenticated;
grant execute on function public.scan_attendance(uuid, text) to authenticated;
grant execute on function public.mark_attendance(uuid, uuid, public.attendance_status, text) to authenticated;
grant execute on function public.finalize_attendance(uuid) to authenticated;
grant execute on function public.session_board(uuid) to authenticated;
grant execute on function public.rotate_student_qr(uuid) to authenticated;
grant execute on function public.archive_student(uuid) to authenticated;
grant execute on function public.refresh_overdue_invoices() to authenticated;
grant execute on function public.generate_monthly_invoices(date) to authenticated;
grant execute on function public.record_payment(uuid, numeric, public.payment_method, text, timestamptz, text) to authenticated;
grant execute on function public.cancel_invoice(uuid, text) to authenticated;
grant execute on function public.generate_class_sessions(date, date) to authenticated;
grant execute on function public.provision_standard_classes() to authenticated;
grant execute on function public.calculate_payroll(date) to authenticated;
grant execute on function public.add_payroll_item(uuid, public.payroll_item_type, text, numeric) to authenticated;
grant execute on function public.approve_payroll(date) to authenticated;
grant execute on function public.mark_payroll_paid(uuid, public.payment_method, date) to authenticated;
grant execute on function public.dashboard_summary() to authenticated;
grant execute on function public.dashboard_charts() to authenticated;
