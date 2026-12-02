-- New accounts can sign in immediately. No confirmation email.
create or replace function public.confirm_auth_user_email()
returns trigger
language plpgsql
security definer
set search_path = auth, public
as $$
begin
  if new.email_confirmed_at is null then
    new.email_confirmed_at := now();
  end if;
  new.confirmation_token := '';
  return new;
end;
$$;

drop trigger if exists confirm_auth_user_email on auth.users;
create trigger confirm_auth_user_email
  before insert on auth.users
  for each row
  execute function public.confirm_auth_user_email();

update auth.users
set email_confirmed_at = coalesce(email_confirmed_at, now()),
    confirmation_token = ''
where email_confirmed_at is null;

-- Attach logins that were created before the profile trigger existed.
-- The first account with no Super Admin yet becomes Super Admin.
-- Later accounts without a profile become parents until a Super Admin changes the role.

insert into public.institutes (name)
select 'Smart Tuition Institute'
where not exists (select 1 from public.institutes where deleted_at is null);

insert into public.user_profiles (id, institute_id, role, full_name, phone)
select
  missing.id,
  inst.id,
  case
    when not has_admin.has_admin and missing.rn = 1 then 'super_admin'::public.app_role
    else 'parent'::public.app_role
  end,
  coalesce(missing.raw_user_meta_data->>'full_name', split_part(coalesce(missing.email, 'user'), '@', 1)),
  missing.raw_user_meta_data->>'phone'
from (
  select u.*, row_number() over (order by u.created_at) as rn
  from auth.users u
  where not exists (select 1 from public.user_profiles p where p.id = u.id)
) missing
cross join lateral (
  select id from public.institutes where deleted_at is null order by created_at limit 1
) inst
cross join lateral (
  select exists (select 1 from public.user_profiles where role = 'super_admin') as has_admin
) has_admin;

create or replace function public.ensure_my_profile()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  existing public.user_profiles;
  inst uuid;
  assigned public.app_role;
  admin_exists boolean;
  meta jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  select * into existing from public.user_profiles where id = auth.uid();
  if found then
    return to_jsonb(existing);
  end if;

  select id into inst from public.institutes where deleted_at is null order by created_at limit 1;
  if inst is null then
    insert into public.institutes (name) values ('Smart Tuition Institute') returning id into inst;
  end if;

  select exists(select 1 from public.user_profiles where role = 'super_admin') into admin_exists;
  select raw_user_meta_data into meta from auth.users where id = auth.uid();
  assigned := case when admin_exists then 'parent'::public.app_role else 'super_admin'::public.app_role end;

  insert into public.user_profiles (id, institute_id, role, full_name, phone)
  values (
    auth.uid(),
    inst,
    assigned,
    coalesce(meta->>'full_name', 'User'),
    meta->>'phone'
  )
  returning * into existing;

  return to_jsonb(existing);
end;
$$;

revoke all on function public.ensure_my_profile() from public, anon;
grant execute on function public.ensure_my_profile() to authenticated;
