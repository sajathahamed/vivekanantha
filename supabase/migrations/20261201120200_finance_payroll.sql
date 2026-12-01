-- Invoices, payments, sessions, payroll, and dashboard

create or replace function public.month_start(p_month date)
returns date
language sql
immutable
as $$
  select date_trunc('month', p_month)::date;
$$;

create or replace function public.refresh_overdue_invoices()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  if auth.uid() is not null and not public.has_any_role(array['super_admin','admin','accountant']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  update public.invoices
    set status = 'overdue'
    where institute_id = public.current_institute_id()
      and status in ('unpaid', 'partially_paid')
      and balance > 0
      and due_date < current_date;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.generate_monthly_invoices(p_month date)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_institute_id();
  v_period date := public.month_start(p_month);
  v_due_day int := 10;
  v_count int := 0;
  r record;
  line record;
  v_invoice_id uuid;
  v_number text;
  v_subtotal numeric(12,2);
  v_line_discount numeric(12,2);
  v_discount numeric(12,2);
  v_prev numeric(12,2);
  v_student_discount numeric(12,2);
  v_fee numeric(12,2);
  d record;
  old_inv record;
begin
  if auth.uid() is not null and not public.has_any_role(array['super_admin','admin','accountant']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  if v_inst is null then
    raise exception 'Institute not found';
  end if;

  select coalesce(default_due_day, 10) into v_due_day
  from public.system_settings where institute_id = v_inst;

  for r in
    select s.id as student_id
    from public.students s
    where s.institute_id = v_inst
      and s.deleted_at is null
      and s.status = 'active'
      and exists (
        select 1 from public.student_enrollments e
        where e.student_id = s.id and e.status = 'active'
      )
      and not exists (
        select 1 from public.invoices i
        where i.student_id = s.id and i.period_month = v_period and i.status <> 'cancelled'
      )
  loop
    v_number := public.next_doc_number(v_inst, 'invoice', 'INV');
    insert into public.invoices (
      institute_id, student_id, invoice_number, period_month, invoice_date, due_date, status
    ) values (
      v_inst, r.student_id, v_number, v_period, current_date,
      make_date(extract(year from v_period)::int, extract(month from v_period)::int, v_due_day),
      'unpaid'
    ) returning id into v_invoice_id;

    v_subtotal := 0;
    v_discount := 0;

    for line in
      select e.custom_monthly_fee, c.monthly_fee, c.id as class_id, c.name as class_name,
             g.name as grade_name, sub.name as subject_name
      from public.student_enrollments e
      join public.classes c on c.id = e.class_id
      join public.grades g on g.id = c.grade_id
      join public.subjects sub on sub.id = c.subject_id
      where e.student_id = r.student_id
        and e.status = 'active'
        and c.deleted_at is null
        and c.is_active
    loop
      v_fee := coalesce(line.custom_monthly_fee, line.monthly_fee);
      v_line_discount := 0;
      select * into d
      from public.discounts
      where institute_id = v_inst
        and is_active
        and class_id = line.class_id
        and (student_id = r.student_id or student_id is null)
        and valid_from <= (v_period + interval '1 month' - interval '1 day')::date
        and (valid_to is null or valid_to >= v_period)
      order by student_id nulls last
      limit 1;
      if found then
        if d.discount_type = 'percentage' then
          v_line_discount := round(v_fee * d.value / 100, 2);
        else
          v_line_discount := least(d.value, v_fee);
        end if;
      end if;

      insert into public.invoice_items (invoice_id, class_id, description, amount, discount_amount, line_total)
      values (
        v_invoice_id,
        line.class_id,
        line.grade_name || ' · ' || line.subject_name,
        v_fee,
        v_line_discount,
        round(v_fee - v_line_discount, 2)
      );
      v_subtotal := v_subtotal + v_fee;
      v_discount := v_discount + v_line_discount;
    end loop;

    v_student_discount := 0;
    select * into d
    from public.discounts
    where institute_id = v_inst
      and is_active
      and class_id is null
      and student_id = r.student_id
      and valid_from <= (v_period + interval '1 month' - interval '1 day')::date
      and (valid_to is null or valid_to >= v_period)
    limit 1;
    if found then
      if d.discount_type = 'percentage' then
        v_student_discount := round((v_subtotal - v_discount) * d.value / 100, 2);
      else
        v_student_discount := least(d.value, v_subtotal - v_discount);
      end if;
      v_discount := v_discount + v_student_discount;
    end if;

    select coalesce(sum(balance), 0) into v_prev
    from public.invoices
    where student_id = r.student_id
      and status <> 'cancelled'
      and balance > 0
      and period_month < v_period;

    update public.invoices
      set subtotal = v_subtotal,
          discount_total = v_discount,
          previous_balance = v_prev,
          total_amount = round(v_subtotal - v_discount + v_prev, 2),
          amount_paid = 0,
          balance = round(v_subtotal - v_discount + v_prev, 2),
          notes = case when v_student_discount > 0 then 'Includes a student scholarship or discount' else null end,
          status = case
            when round(v_subtotal - v_discount + v_prev, 2) > 0
              and make_date(extract(year from v_period)::int, extract(month from v_period)::int, v_due_day) < current_date
            then 'overdue'::public.invoice_status
            else 'unpaid'::public.invoice_status
          end
      where id = v_invoice_id;

    if v_prev > 0 then
      insert into public.payments (
        institute_id, student_id, invoice_id, receipt_number, amount, method, status, notes, recorded_by
      ) values (
        v_inst, r.student_id, null,
        public.next_doc_number(v_inst, 'receipt', 'RCT'),
        v_prev, 'carry_forward', 'completed',
        'Balance carried into ' || v_number, auth.uid()
      );

      for old_inv in
        select id, balance from public.invoices
        where student_id = r.student_id and status <> 'cancelled' and balance > 0 and period_month < v_period
      loop
        insert into public.payment_allocations (payment_id, invoice_id, amount)
        select p.id, old_inv.id, old_inv.balance
        from public.payments p
        where p.notes = 'Balance carried into ' || v_number
          and p.student_id = r.student_id
        order by p.created_at desc
        limit 1;

        update public.invoices
          set amount_paid = amount_paid + old_inv.balance,
              balance = 0,
              status = 'paid',
              notes = coalesce(notes || ' ', '') || 'Carried forward to ' || v_number
          where id = old_inv.id;
      end loop;
    end if;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

create or replace function public.record_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_method public.payment_method,
  p_reference text,
  p_paid_at timestamptz,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invoices%rowtype;
  v_payment uuid;
  v_balance numeric(12,2);
  v_status public.invoice_status;
begin
  if auth.uid() is not null and not public.has_any_role(array['super_admin','admin','accountant']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  if p_method = 'carry_forward' then
    raise exception 'Carry-forward payments are created only when invoices are generated';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter a payment amount greater than zero';
  end if;

  select * into inv from public.invoices where id = p_invoice_id for update;
  if not found or inv.institute_id <> public.current_institute_id() then
    raise exception 'Invoice not found';
  end if;
  if inv.status = 'cancelled' then
    raise exception 'This invoice is cancelled';
  end if;
  if round(p_amount, 2) > inv.balance then
    raise exception 'Amount exceeds the remaining balance of %', inv.balance;
  end if;

  insert into public.payments (
    institute_id, student_id, invoice_id, receipt_number, amount, method, status, paid_at, reference, notes, recorded_by
  ) values (
    inv.institute_id, inv.student_id, inv.id,
    public.next_doc_number(inv.institute_id, 'receipt', 'RCT'),
    round(p_amount, 2), p_method, 'completed', coalesce(p_paid_at, now()), p_reference, p_notes, auth.uid()
  ) returning id into v_payment;

  insert into public.payment_allocations (payment_id, invoice_id, amount)
  values (v_payment, inv.id, round(p_amount, 2));

  v_balance := round(inv.balance - p_amount, 2);
  if v_balance <= 0 then
    v_status := 'paid';
    v_balance := 0;
  elsif inv.due_date < current_date then
    v_status := 'overdue';
  else
    v_status := 'partially_paid';
  end if;

  update public.invoices
    set amount_paid = amount_paid + round(p_amount, 2),
        balance = v_balance,
        status = v_status
    where id = inv.id;

  return v_payment;
end;
$$;

create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_any_role(array['super_admin','admin','accountant']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  if exists (select 1 from public.payments where invoice_id = p_invoice_id and method <> 'carry_forward' and status = 'completed') then
    raise exception 'Cannot cancel an invoice that has payments. Refund or adjust it instead.';
  end if;
  update public.invoices
    set status = 'cancelled', balance = 0, notes = coalesce(p_reason, notes)
    where id = p_invoice_id and institute_id = public.current_institute_id();
end;
$$;

create or replace function public.generate_class_sessions(p_from date, p_to date)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  if auth.uid() is not null and not public.has_any_role(array['super_admin','admin','teacher']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  if p_to < p_from then
    raise exception 'End date is before the start date';
  end if;
  if p_to - p_from > 62 then
    raise exception 'Generate at most 62 days at a time';
  end if;

  insert into public.class_sessions (institute_id, class_id, session_date, start_time, end_time, status)
  select c.institute_id, c.id, d::date, c.start_time, c.end_time, 'scheduled'
  from public.classes c
  join generate_series(p_from, p_to, interval '1 day') d on extract(isodow from d)::int = any (c.schedule_days)
  where c.institute_id = public.current_institute_id()
    and c.deleted_at is null
    and c.is_active
    and (
      public.current_role() <> 'teacher'
      or public.teacher_can_access_class(c.id)
    )
  on conflict (class_id, session_date, start_time) do nothing;

  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.provision_standard_classes()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_institute_id();
  g record;
  subject_name text;
  subject_list text[];
  idx int;
  v_subject uuid;
  v_days int[];
  v_start time;
  created_count int := 0;
  subjects text[] := array['Mathematics','English','Science','Tamil','Sinhala','History','Geography','ICT','Commerce'];
begin
  if not public.has_any_role(array['super_admin','admin']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;

  foreach subject_name in array subjects loop
    insert into public.subjects (institute_id, name, code)
    select v_inst, subject_name, upper(left(subject_name, 3))
    where not exists (
      select 1 from public.subjects s
      where s.institute_id = v_inst and lower(s.name) = lower(subject_name) and s.deleted_at is null
    );
  end loop;

  for g in select * from public.grades where institute_id = v_inst and deleted_at is null order by level loop
    if g.level <= 5 then
      subject_list := array['Mathematics','English','Science','Tamil','Sinhala'];
    elsif g.level <= 9 then
      subject_list := array['Mathematics','English','Science','Tamil','Sinhala','History','Geography','ICT'];
    else
      subject_list := array['Mathematics','English','Science','Tamil','Sinhala','History','ICT','Commerce'];
    end if;

    idx := 0;
    foreach subject_name in array subject_list loop
      select id into v_subject from public.subjects
      where institute_id = v_inst and lower(name) = lower(subject_name) and deleted_at is null
      limit 1;
      if exists (
        select 1 from public.classes c
        where c.grade_id = g.id and c.subject_id = v_subject and c.deleted_at is null
      ) then
        idx := idx + 1;
        continue;
      end if;
      v_days := case when idx % 2 = 0 then array[1,3,5] else array[2,4,6] end;
      v_start := time '07:30' + make_interval(mins => (idx % 4) * 90);
      insert into public.classes (
        institute_id, grade_id, subject_id, name, monthly_fee, schedule_days, start_time, end_time, classroom, max_capacity
      ) values (
        v_inst, g.id, v_subject,
        g.name || ' ' || subject_name,
        1500 + (g.level * 350),
        v_days,
        v_start,
        v_start + interval '90 minutes',
        'Room ' || g.level || upper(left(subject_name, 1)),
        40
      );
      created_count := created_count + 1;
      idx := idx + 1;
    end loop;
  end loop;
  return created_count;
end;
$$;

create or replace function public.recalculate_payroll_totals(p_payroll_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allow numeric(12,2);
  v_ded numeric(12,2);
  v_adv numeric(12,2);
  v_bonus numeric(12,2);
  v_base numeric(12,2);
  v_gross numeric(12,2);
  v_net numeric(12,2);
begin
  select coalesce(sum(amount), 0) into v_base from public.payroll_items
    where payroll_id = p_payroll_id and item_type in ('base','class_pay','hour_pay','commission');
  select coalesce(sum(amount), 0) into v_allow from public.payroll_items
    where payroll_id = p_payroll_id and item_type = 'allowance';
  select coalesce(sum(amount), 0) into v_ded from public.payroll_items
    where payroll_id = p_payroll_id and item_type = 'deduction';
  select coalesce(sum(amount), 0) into v_adv from public.payroll_items
    where payroll_id = p_payroll_id and item_type = 'advance';
  select coalesce(sum(amount), 0) into v_bonus from public.payroll_items
    where payroll_id = p_payroll_id and item_type = 'bonus';
  v_gross := v_base + v_allow + v_bonus;
  v_net := v_gross - v_ded - v_adv;
  update public.payroll
    set basic_salary = v_base,
        allowances_total = v_allow,
        deductions_total = v_ded,
        advances_total = v_adv,
        bonuses_total = v_bonus,
        gross_salary = v_gross,
        net_salary = v_net
    where id = p_payroll_id;
end;
$$;

create or replace function public.calculate_payroll(p_month date)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_institute_id();
  v_period date := public.month_start(p_month);
  v_next date := (v_period + interval '1 month')::date;
  s record;
  structure public.salary_structures%rowtype;
  v_amount numeric(12,2);
  v_count int := 0;
  v_sessions int;
  v_hours numeric(12,2);
  v_collected numeric(12,2);
  v_payroll uuid;
  adj record;
  v_type public.salary_type;
  v_item public.payroll_item_type;
begin
  if not public.has_any_role(array['super_admin','admin','accountant']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;

  for s in
    select * from public.staff
    where institute_id = v_inst and deleted_at is null and employment_status = 'active'
  loop
    if exists (
      select 1 from public.payroll p
      where p.staff_id = s.id and p.period_month = v_period and p.status in ('approved','paid')
    ) then
      continue;
    end if;

    delete from public.payroll
      where staff_id = s.id and period_month = v_period and status = 'draft';

    select * into structure from public.salary_structures where staff_id = s.id;
    v_type := coalesce(structure.salary_type, s.salary_type);
    v_amount := 0;
    v_item := 'base';

    if v_type = 'fixed_monthly' then
      v_amount := coalesce(structure.basic_amount, s.basic_salary);
      v_item := 'base';
    elsif v_type = 'per_class' then
      select count(*) into v_sessions
      from public.class_sessions cs
      join public.classes c on c.id = cs.class_id
      where cs.status = 'finalized'
        and cs.session_date >= v_period and cs.session_date < v_next
        and (c.teacher_id = s.id or exists (
          select 1 from public.teacher_assignments ta
          where ta.class_id = c.id and ta.staff_id = s.id
        ));
      v_amount := v_sessions * coalesce(structure.per_class_rate, 0);
      v_item := 'class_pay';
    elsif v_type = 'per_hour' then
      select coalesce(sum(hours), 0) into v_hours
      from public.staff_attendance
      where staff_id = s.id and attendance_date >= v_period and attendance_date < v_next
        and status in ('present','late');
      v_amount := round(v_hours * coalesce(structure.per_hour_rate, 0), 2);
      v_item := 'hour_pay';
    else
      select coalesce(sum(
        pay.amount * tl.teacher_lines / nullif(inv.subtotal, 0)
      ), 0) into v_collected
      from public.payments pay
      join public.invoices inv on inv.id = pay.invoice_id
      join lateral (
        select coalesce(sum(ii.line_total), 0) as teacher_lines
        from public.invoice_items ii
        join public.classes c on c.id = ii.class_id
        where ii.invoice_id = inv.id
          and (
            c.teacher_id = s.id or exists (
              select 1 from public.teacher_assignments ta
              where ta.class_id = c.id and ta.staff_id = s.id
            )
          )
      ) tl on true
      where pay.method <> 'carry_forward'
        and pay.status = 'completed'
        and pay.paid_at >= v_period and pay.paid_at < v_next
        and inv.subtotal > 0
        and tl.teacher_lines > 0;
      v_amount := round(v_collected * coalesce(structure.commission_rate, 0) / 100, 2);
      v_item := 'commission';
    end if;

    insert into public.payroll (
      institute_id, staff_id, period_month, status, salary_type, basic_salary, net_salary, gross_salary
    ) values (
      v_inst, s.id, v_period, 'draft', v_type, v_amount, v_amount, v_amount
    ) returning id into v_payroll;

    insert into public.payroll_items (payroll_id, item_type, label, amount)
    values (
      v_payroll,
      v_item,
      case v_item
        when 'class_pay' then 'Per-class earnings'
        when 'hour_pay' then 'Hourly earnings'
        when 'commission' then 'Fee collection commission'
        else 'Basic salary'
      end,
      v_amount
    );

    for adj in
      select * from public.salary_adjustments
      where staff_id = s.id and recurring
    loop
      insert into public.payroll_items (payroll_id, item_type, label, amount)
      values (v_payroll, adj.item_type, adj.label, adj.amount);
    end loop;

    perform public.recalculate_payroll_totals(v_payroll);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

create or replace function public.add_payroll_item(
  p_payroll_id uuid,
  p_type public.payroll_item_type,
  p_label text,
  p_amount numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  pr public.payroll%rowtype;
begin
  if not public.has_any_role(array['super_admin','admin','accountant']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  if p_type not in ('allowance','deduction','advance','bonus') then
    raise exception 'Only allowances, deductions, advances, and bonuses can be added here';
  end if;
  if p_amount <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;
  select * into pr from public.payroll where id = p_payroll_id;
  if not found or pr.institute_id <> public.current_institute_id() then
    raise exception 'Payroll record not found';
  end if;
  if pr.status <> 'draft' then
    raise exception 'Payroll can only be edited while it is a draft';
  end if;
  insert into public.payroll_items (payroll_id, item_type, label, amount)
  values (p_payroll_id, p_type, p_label, round(p_amount, 2));
  perform public.recalculate_payroll_totals(p_payroll_id);
end;
$$;

create or replace function public.approve_payroll(p_month date)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  if not public.has_any_role(array['super_admin','admin']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  update public.payroll
    set status = 'approved', approved_by = auth.uid(), approved_at = now()
    where institute_id = public.current_institute_id()
      and period_month = public.month_start(p_month)
      and status = 'draft';
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.mark_payroll_paid(
  p_payroll_id uuid,
  p_method public.payment_method,
  p_date date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_any_role(array['super_admin','admin','accountant']::public.app_role[]) then
    raise exception 'Not authorized';
  end if;
  if p_method = 'carry_forward' then
    raise exception 'Invalid payment method';
  end if;
  update public.payroll
    set status = 'paid',
        payment_method = p_method,
        payment_date = coalesce(p_date, current_date),
        paid_at = now()
    where id = p_payroll_id
      and institute_id = public.current_institute_id()
      and status = 'approved';
  if not found then
    raise exception 'Only an approved salary can be marked paid';
  end if;
end;
$$;

create or replace function public.dashboard_summary()
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_inst uuid := public.current_institute_id();
  v_month date := date_trunc('month', current_date)::date;
  v_next date := (v_month + interval '1 month')::date;
begin
  return jsonb_build_object(
    'students', (select count(*) from public.students where deleted_at is null),
    'active_students', (select count(*) from public.students where deleted_at is null and status = 'active'),
    'classes', (select count(*) from public.classes where deleted_at is null and is_active),
    'subjects', (select count(*) from public.subjects where deleted_at is null),
    'teachers', (select count(*) from public.staff where deleted_at is null and category = 'teacher' and employment_status = 'active'),
    'staff', (select count(*) from public.staff where deleted_at is null and employment_status = 'active'),
    'today_present', (
      select count(*) from public.attendance_records ar
      join public.class_sessions cs on cs.id = ar.session_id
      where cs.session_date = current_date and ar.status in ('present','late')
    ),
    'today_enrolled', (
      select count(*) from public.student_enrollments e
      join public.class_sessions cs on cs.class_id = e.class_id
      where cs.session_date = current_date and e.status = 'active' and cs.status <> 'cancelled'
    ),
    'monthly_income', (
      select coalesce(sum(amount), 0) from public.payments
      where method <> 'carry_forward' and status = 'completed'
        and paid_at >= v_month and paid_at < v_next
    ),
    'monthly_outstanding', (
      select coalesce(sum(balance), 0) from public.invoices
      where status in ('unpaid','partially_paid','overdue') and period_month = v_month
    ),
    'monthly_salary', (
      select coalesce(sum(net_salary), 0) from public.payroll
      where period_month = v_month and status in ('approved','paid')
    ),
    'total_collected', (
      select coalesce(sum(amount), 0) from public.payments
      where method <> 'carry_forward' and status = 'completed'
    ),
    'pending_invoices', (
      select count(*) from public.invoices where status in ('unpaid','partially_paid','overdue')
    ),
    'paid_students', (
      select count(distinct student_id) from public.invoices
      where period_month = v_month and status = 'paid'
    ),
    'partial_students', (
      select count(distinct student_id) from public.invoices
      where period_month = v_month and status in ('partially_paid','overdue') and amount_paid > 0
    ),
    'unpaid_students', (
      select count(distinct student_id) from public.invoices
      where period_month = v_month and status in ('unpaid','overdue') and amount_paid = 0
    ),
    'expected_collection', (
      select coalesce(sum(total_amount), 0) from public.invoices
      where period_month = v_month and status <> 'cancelled'
    ),
    'currency', (select currency from public.institutes where id = v_inst),
    'institute_name', (select name from public.institutes where id = v_inst)
  );
end;
$$;

create or replace function public.dashboard_charts()
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  return jsonb_build_object(
    'income_expense', (
      select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
      from (
        select to_char(m, 'Mon YYYY') as label,
          coalesce((
            select sum(amount) from public.payments p
            where p.method <> 'carry_forward' and p.status = 'completed'
              and p.paid_at >= m and p.paid_at < m + interval '1 month'
          ), 0) as income,
          coalesce((
            select sum(net_salary) from public.payroll pr
            where pr.period_month = m and pr.status in ('approved','paid')
          ), 0) as expenses
        from generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') m
      ) t
    ),
    'enrollment', (
      select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
      from (
        select to_char(m, 'Mon YYYY') as label,
          (
            select count(*) from public.students s
            where s.deleted_at is null and s.enrollment_date < (m + interval '1 month')::date
          ) as students
        from generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') m
      ) t
    ),
    'attendance', (
      select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
      from (
        select to_char(d, 'DD Mon') as label,
          count(ar.id) filter (where ar.status in ('present','late')) as present,
          count(ar.id) filter (where ar.status = 'absent') as absent
        from generate_series(current_date - 13, current_date, interval '1 day') d
        left join public.class_sessions cs on cs.session_date = d::date and cs.status <> 'cancelled'
        left join public.attendance_records ar on ar.session_id = cs.id
        group by d
        order by d
      ) t
    ),
    'subjects', (
      select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
      from (
        select sub.name as subject, count(distinct e.student_id) as students
        from public.student_enrollments e
        join public.classes c on c.id = e.class_id
        join public.subjects sub on sub.id = c.subject_id
        where e.status = 'active' and c.deleted_at is null
        group by sub.name
        order by students desc
      ) t
    ),
    'payments', (
      select jsonb_build_object(
        'paid', count(*) filter (where status = 'paid'),
        'partial', count(*) filter (where status = 'partially_paid'),
        'unpaid', count(*) filter (where status = 'unpaid'),
        'overdue', count(*) filter (where status = 'overdue')
      )
      from public.invoices
      where period_month = date_trunc('month', current_date)::date and status <> 'cancelled'
    )
  );
end;
$$;
