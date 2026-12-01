-- Identifiers, access helpers, and business RPCs

create or replace function public.next_doc_number(p_inst uuid, p_type text, p_prefix text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  y int := extract(year from current_date)::int;
  counter_year int := case when p_type in ('student', 'employee') then 0 else y end;
  n int;
begin
  insert into public.document_counters as c (institute_id, doc_type, year, last_value)
  values (p_inst, p_type, counter_year, 1)
  on conflict (institute_id, doc_type, year)
  do update set last_value = c.last_value + 1
  returning last_value into n;

  if p_type in ('student', 'employee') then
    return p_prefix || '-' || lpad(n::text, 5, '0');
  end if;
  return p_prefix || '-' || y::text || '-' || lpad(n::text, 5, '0');
end;
$$;

create or replace function public.assign_student_identifiers()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.student_code is null or btrim(new.student_code) = '' then
    new.student_code := public.next_doc_number(new.institute_id, 'student', 'STU');
  end if;
  return new;
end;
$$;

create or replace function public.assign_student_qr()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.student_qr_tokens (student_id, token)
  values (new.id, encode(gen_random_bytes(24), 'hex'));
  return new;
end;
$$;

create or replace function public.assign_employee_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.employee_code is null or btrim(new.employee_code) = '' then
    new.employee_code := public.next_doc_number(new.institute_id, 'employee', 'EMP');
  end if;
  return new;
end;
$$;

create or replace function public.log_fee_structure()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  due_day int;
begin
  if tg_op = 'UPDATE' and new.monthly_fee is not distinct from old.monthly_fee then
    return new;
  end if;
  select default_due_day into due_day from public.system_settings where institute_id = new.institute_id;
  if tg_op = 'UPDATE' then
    update public.fee_structures
      set effective_to = current_date - 1
      where class_id = new.id and effective_to is null and effective_from < current_date;
  end if;
  insert into public.fee_structures (institute_id, class_id, amount, effective_from, due_day)
  values (new.institute_id, new.id, new.monthly_fee, current_date, coalesce(due_day, 10));
  return new;
end;
$$;

create or replace function public.prevent_schedule_conflict()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  conflict_count int;
begin
  if new.deleted_at is not null or new.is_active = false then
    return new;
  end if;
  if new.end_time <= new.start_time then
    raise exception 'End time must be after start time';
  end if;
  if coalesce(array_length(new.schedule_days, 1), 0) = 0 then
    raise exception 'Select at least one day';
  end if;
  select count(*) into conflict_count
  from public.classes c
  where c.id <> new.id
    and c.institute_id = new.institute_id
    and c.deleted_at is null
    and c.is_active
    and c.schedule_days && new.schedule_days
    and c.start_time < new.end_time
    and c.end_time > new.start_time
    and (
      (new.teacher_id is not null and c.teacher_id = new.teacher_id)
      or (
        new.classroom is not null and btrim(new.classroom) <> ''
        and c.classroom is not null and lower(c.classroom) = lower(new.classroom)
      )
    );
  if conflict_count > 0 then
    raise exception 'Schedule conflict: this teacher or classroom is already booked at that time';
  end if;
  return new;
end;
$$;

create or replace function public.enforce_class_capacity()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  cap int;
  used int;
begin
  if new.status <> 'active' then
    return new;
  end if;
  select max_capacity into cap from public.classes where id = new.class_id;
  select count(*) into used
  from public.student_enrollments
  where class_id = new.class_id and status = 'active' and id <> new.id;
  if used >= cap then
    raise exception 'This class is at full capacity (% students)', cap;
  end if;
  return new;
end;
$$;

create or replace function public.sync_primary_teacher()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.teacher_id is not null then
    insert into public.teacher_assignments (institute_id, staff_id, class_id, is_primary)
    values (new.institute_id, new.teacher_id, new.id, true)
    on conflict (staff_id, class_id)
    do update set is_primary = true;
    update public.teacher_assignments
      set is_primary = false
      where class_id = new.id and staff_id <> new.teacher_id and is_primary;
  end if;
  return new;
end;
$$;

create trigger students_code before insert on public.students
  for each row execute function public.assign_student_identifiers();
create trigger students_qr after insert on public.students
  for each row execute function public.assign_student_qr();
create trigger staff_code before insert on public.staff
  for each row execute function public.assign_employee_code();
create trigger classes_fee after insert or update of monthly_fee on public.classes
  for each row execute function public.log_fee_structure();
create trigger classes_conflict before insert or update on public.classes
  for each row execute function public.prevent_schedule_conflict();
create trigger classes_teacher after insert or update of teacher_id on public.classes
  for each row execute function public.sync_primary_teacher();
create trigger enrollments_capacity before insert or update on public.student_enrollments
  for each row execute function public.enforce_class_capacity();

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'institutes','user_profiles','parents','grades','subjects','staff','staff_bank_details',
    'students','classes','class_sessions','student_enrollments','attendance_records',
    'staff_attendance','salary_structures','payroll','discounts','invoices','system_settings',
    'notification_templates'
  ]
  loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', tbl);
  end loop;
end $$;

create or replace function public.current_institute_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select institute_id from public.user_profiles where id = auth.uid() and is_active;
$$;

create or replace function public.current_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.user_profiles where id = auth.uid() and is_active;
$$;

create or replace function public.has_any_role(roles public.app_role[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_role() = any (roles);
$$;

create or replace function public.protect_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if not public.has_any_role(array['super_admin', 'admin']::public.app_role[]) then
    new.role := old.role;
    new.institute_id := old.institute_id;
    new.is_active := old.is_active;
  end if;
  if public.current_role() = 'admin' and new.role = 'super_admin' and old.role <> 'super_admin' then
    raise exception 'Admins cannot grant the super admin role';
  end if;
  if auth.uid() = old.id and new.role is distinct from old.role and public.current_role() <> 'super_admin' then
    new.role := old.role;
  end if;
  return new;
end;
$$;

create trigger protect_profile before update on public.user_profiles
  for each row execute function public.protect_profile();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  inst uuid;
  assigned public.app_role;
  admin_exists boolean;
begin
  select id into inst from public.institutes where deleted_at is null order by created_at limit 1;
  if inst is null then
    insert into public.institutes (name) values ('Smart Tuition Institute') returning id into inst;
  end if;

  select exists(select 1 from public.user_profiles where role = 'super_admin') into admin_exists;

  begin
    assigned := nullif(new.raw_app_meta_data->>'role', '')::public.app_role;
  exception when others then
    assigned := null;
  end;

  if not admin_exists then
    assigned := 'super_admin';
  elsif assigned is null then
    assigned := 'parent';
  end if;

  insert into public.user_profiles (id, institute_id, role, full_name, phone)
  values (
    new.id,
    inst,
    assigned,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, 'user'), '@', 1)),
    new.raw_user_meta_data->>'phone'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.teacher_can_access_class(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.staff s
    left join public.teacher_assignments ta on ta.staff_id = s.id and ta.class_id = p_class_id
    left join public.classes c on c.id = p_class_id and c.teacher_id = s.id
    where s.user_id = auth.uid()
      and s.deleted_at is null
      and (ta.id is not null or c.id is not null)
  );
$$;

create or replace function public.rotate_student_qr(p_student_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  new_token text := encode(gen_random_bytes(24), 'hex');
begin
  if not public.has_any_role(array['super_admin', 'admin']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  update public.student_qr_tokens
    set token = new_token, rotated_at = now(), is_active = true
    where student_id = p_student_id
      and exists (
        select 1 from public.students s
        where s.id = p_student_id and s.institute_id = public.current_institute_id()
      );
  if not found then
    raise exception 'Student not found';
  end if;
  return new_token;
end;
$$;

create or replace function public.archive_student(p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_any_role(array['super_admin', 'admin']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  update public.students
    set deleted_at = now(), status = 'inactive'
    where id = p_student_id and institute_id = public.current_institute_id() and deleted_at is null;
  update public.student_enrollments
    set status = 'withdrawn', withdrawn_on = current_date
    where student_id = p_student_id and status = 'active';
  update public.student_qr_tokens set is_active = false where student_id = p_student_id;
end;
$$;

create or replace function public.scan_attendance(p_session_id uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role public.app_role := public.current_role();
  v_session public.class_sessions%rowtype;
  v_student public.students%rowtype;
  v_existing public.attendance_records%rowtype;
  v_token text := regexp_replace(coalesce(p_token, ''), '^TMS1\.', '');
  v_status public.attendance_status := 'present';
  v_late int := 15;
  v_local time;
  v_record_id uuid;
begin
  if v_role not in ('super_admin', 'admin', 'teacher', 'attendance_staff') then
    raise exception 'Not authorized to record attendance';
  end if;

  select * into v_session from public.class_sessions where id = p_session_id;
  if not found or v_session.institute_id <> public.current_institute_id() then
    raise exception 'Class session not found';
  end if;
  if v_session.status = 'finalized' then
    raise exception 'This session is finalized. Correct attendance from the register instead of scanning.';
  end if;
  if v_session.status = 'cancelled' then
    raise exception 'This session is cancelled';
  end if;
  if v_role = 'teacher' and not public.teacher_can_access_class(v_session.class_id) then
    raise exception 'You are not assigned to this class';
  end if;

  select s.* into v_student
  from public.student_qr_tokens t
  join public.students s on s.id = t.student_id
  where t.token = v_token and t.is_active and s.deleted_at is null;

  if not found then
    raise exception 'QR code is not recognized';
  end if;
  if v_student.institute_id <> v_session.institute_id then
    raise exception 'Student does not belong to this institute';
  end if;
  if not exists (
    select 1 from public.student_enrollments e
    where e.student_id = v_student.id and e.class_id = v_session.class_id and e.status = 'active'
  ) then
    raise exception 'Student is not enrolled in this class';
  end if;

  select * into v_existing
  from public.attendance_records
  where session_id = p_session_id and student_id = v_student.id;

  if found then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'status', v_existing.status,
      'student_id', v_student.id,
      'student_code', v_student.student_code,
      'full_name', v_student.full_name,
      'photo_url', v_student.photo_url,
      'scanned_at', v_existing.scanned_at
    );
  end if;

  select coalesce(late_threshold_minutes, 15) into v_late
  from public.system_settings where institute_id = v_session.institute_id;

  v_local := (now() at time zone coalesce(
    (select timezone from public.institutes where id = v_session.institute_id),
    'Asia/Colombo'
  ))::time;

  if v_session.session_date = (now() at time zone coalesce(
      (select timezone from public.institutes where id = v_session.institute_id), 'Asia/Colombo'))::date
    and v_local > (v_session.start_time + make_interval(mins => v_late))
  then
    v_status := 'late';
  end if;

  insert into public.attendance_records (
    institute_id, session_id, student_id, status, scanned_at, marked_by
  ) values (
    v_session.institute_id, p_session_id, v_student.id, v_status, now(), auth.uid()
  ) returning id into v_record_id;

  insert into public.attendance_audit_logs (
    institute_id, attendance_record_id, previous_status, new_status, changed_by, reason
  ) values (
    v_session.institute_id, v_record_id, null, v_status, auth.uid(), 'QR scan'
  );

  update public.class_sessions
    set status = 'in_progress'
    where id = p_session_id and status = 'scheduled';

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'status', v_status,
    'student_id', v_student.id,
    'student_code', v_student.student_code,
    'full_name', v_student.full_name,
    'photo_url', v_student.photo_url,
    'scanned_at', now()
  );
end;
$$;

create or replace function public.mark_attendance(
  p_session_id uuid,
  p_student_id uuid,
  p_status public.attendance_status,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role public.app_role := public.current_role();
  v_session public.class_sessions%rowtype;
  v_existing public.attendance_records%rowtype;
  v_id uuid;
begin
  if v_role not in ('super_admin', 'admin', 'teacher', 'attendance_staff') then
    raise exception 'Not authorized';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required when marking attendance manually';
  end if;
  select * into v_session from public.class_sessions where id = p_session_id;
  if not found or v_session.institute_id <> public.current_institute_id() then
    raise exception 'Class session not found';
  end if;
  if v_role = 'teacher' and not public.teacher_can_access_class(v_session.class_id) then
    raise exception 'You are not assigned to this class';
  end if;
  if v_session.status = 'finalized' and v_role not in ('super_admin', 'admin') then
    raise exception 'Only an admin can correct a finalized session';
  end if;
  if not exists (
    select 1 from public.student_enrollments e
    join public.students s on s.id = e.student_id
    where e.student_id = p_student_id and e.class_id = v_session.class_id
      and e.status = 'active' and s.deleted_at is null
  ) then
    raise exception 'Student is not enrolled in this class';
  end if;

  select * into v_existing
  from public.attendance_records
  where session_id = p_session_id and student_id = p_student_id;

  if found then
    if v_existing.status = p_status then
      return v_existing.id;
    end if;
    update public.attendance_records
      set status = p_status, marked_by = auth.uid(), notes = p_reason
      where id = v_existing.id;
    insert into public.attendance_audit_logs (
      institute_id, attendance_record_id, previous_status, new_status, changed_by, reason
    ) values (
      v_session.institute_id, v_existing.id, v_existing.status, p_status, auth.uid(), p_reason
    );
    return v_existing.id;
  end if;

  insert into public.attendance_records (
    institute_id, session_id, student_id, status, marked_by, notes
  ) values (
    v_session.institute_id, p_session_id, p_student_id, p_status, auth.uid(), p_reason
  ) returning id into v_id;

  insert into public.attendance_audit_logs (
    institute_id, attendance_record_id, previous_status, new_status, changed_by, reason
  ) values (
    v_session.institute_id, v_id, null, p_status, auth.uid(), p_reason
  );

  update public.class_sessions set status = 'in_progress'
    where id = p_session_id and status = 'scheduled';
  return v_id;
end;
$$;

create or replace function public.finalize_attendance(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role public.app_role := public.current_role();
  v_session public.class_sessions%rowtype;
  v_can boolean;
  v_enrolled int;
  v_present int;
  v_absent int;
  v_late int;
  v_excused int;
begin
  select coalesce(attendance_staff_can_finalize, true) into v_can
  from public.system_settings where institute_id = public.current_institute_id();

  if v_role in ('super_admin', 'admin') then
    null;
  elsif v_role = 'attendance_staff' and coalesce(v_can, true) then
    null;
  elsif v_role = 'teacher' then
    null;
  else
    raise exception 'Not authorized to finalize attendance';
  end if;

  select * into v_session from public.class_sessions where id = p_session_id for update;
  if not found or v_session.institute_id <> public.current_institute_id() then
    raise exception 'Class session not found';
  end if;
  if v_role = 'teacher' and not public.teacher_can_access_class(v_session.class_id) then
    raise exception 'You are not assigned to this class';
  end if;
  if v_session.status = 'finalized' then
    raise exception 'Attendance is already finalized';
  end if;

  insert into public.attendance_records (
    institute_id, session_id, student_id, status, marked_by, notes
  )
  select v_session.institute_id, p_session_id, e.student_id, 'absent', auth.uid(), 'Marked absent when attendance was finalized'
  from public.student_enrollments e
  join public.students s on s.id = e.student_id
  where e.class_id = v_session.class_id
    and e.status = 'active'
    and s.deleted_at is null
    and s.status = 'active'
    and not exists (
      select 1 from public.attendance_records ar
      where ar.session_id = p_session_id and ar.student_id = e.student_id
    );

  insert into public.attendance_audit_logs (
    institute_id, attendance_record_id, previous_status, new_status, changed_by, reason
  )
  select v_session.institute_id, ar.id, null, 'absent', auth.uid(), 'Marked absent when attendance was finalized'
  from public.attendance_records ar
  where ar.session_id = p_session_id
    and ar.status = 'absent'
    and ar.notes = 'Marked absent when attendance was finalized'
    and not exists (
      select 1 from public.attendance_audit_logs l where l.attendance_record_id = ar.id
    );

  update public.class_sessions
    set status = 'finalized', finalized_at = now(), finalized_by = auth.uid()
    where id = p_session_id;

  select count(*) into v_enrolled from public.attendance_records where session_id = p_session_id;
  select count(*) into v_present from public.attendance_records where session_id = p_session_id and status = 'present';
  select count(*) into v_late from public.attendance_records where session_id = p_session_id and status = 'late';
  select count(*) into v_absent from public.attendance_records where session_id = p_session_id and status = 'absent';
  select count(*) into v_excused from public.attendance_records where session_id = p_session_id and status = 'excused';

  return jsonb_build_object(
    'enrolled', v_enrolled,
    'present', v_present + v_late,
    'on_time', v_present,
    'late', v_late,
    'absent', v_absent,
    'excused', v_excused,
    'percentage', case when v_enrolled = 0 then 0 else round(((v_present + v_late)::numeric / v_enrolled) * 100, 1) end
  );
end;
$$;

create or replace function public.session_board(p_session_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  result jsonb;
begin
  if not exists (
    select 1 from public.class_sessions s
    where s.id = p_session_id and s.institute_id = public.current_institute_id()
  ) then
    raise exception 'Class session not found';
  end if;

  select jsonb_build_object(
    'session', jsonb_build_object(
      'id', cs.id,
      'session_date', cs.session_date,
      'start_time', cs.start_time,
      'end_time', cs.end_time,
      'status', cs.status,
      'finalized_at', cs.finalized_at
    ),
    'class_name', c.name,
    'grade', g.name,
    'subject', sub.name,
    'teacher', st.full_name,
    'classroom', c.classroom,
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'student_id', s.id,
        'student_code', s.student_code,
        'full_name', s.full_name,
        'photo_url', s.photo_url,
        'status', ar.status,
        'scanned_at', ar.scanned_at,
        'record_id', ar.id
      ) order by s.full_name)
      from public.student_enrollments e
      join public.students s on s.id = e.student_id
      left join public.attendance_records ar
        on ar.session_id = cs.id and ar.student_id = s.id
      where e.class_id = c.id and e.status = 'active' and s.deleted_at is null
    ), '[]'::jsonb)
  ) into result
  from public.class_sessions cs
  join public.classes c on c.id = cs.class_id
  join public.grades g on g.id = c.grade_id
  join public.subjects sub on sub.id = c.subject_id
  left join public.staff st on st.id = c.teacher_id
  where cs.id = p_session_id;

  result := result || jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'enrolled', count(*),
        'present', count(*) filter (where status in ('present', 'late')),
        'on_time', count(*) filter (where status = 'present'),
        'late', count(*) filter (where status = 'late'),
        'absent', count(*) filter (where status = 'absent'),
        'excused', count(*) filter (where status = 'excused'),
        'remaining', count(*) filter (where status is null),
        'percentage', case when count(*) = 0 then 0
          else round((count(*) filter (where status in ('present', 'late')))::numeric / count(*) * 100, 1) end
      )
      from jsonb_to_recordset(result->'students') as x(status text)
    )
  );
  return result;
end;
$$;
