-- csirnet.ankurx.in — step 3: four access levels (run once, after payments.sql)
--   visitor (no login) · free member · seat reserved (₹25) · full student
-- Students now have role 'student' plus a tier: free / reserved / full.
-- Each student file has a level (min_tier): public / free / reserved / full.

-- ---------- Student tier ----------
alter table public.profiles add column if not exists tier text not null default 'free';
alter table public.profiles drop constraint if exists profiles_tier_check;
alter table public.profiles add constraint profiles_tier_check check (tier in ('free','reserved','full'));
-- Students made earlier by the admin keep full access; self-joined applicants become free members.
update public.profiles set tier = 'full' where role = 'student';
update public.profiles set role = 'student', tier = 'free' where role = 'applicant';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','teacher','student'));

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role, tier, active, must_change_password)
  values (new.id, lower(coalesce(new.email, '')),
          left(coalesce(new.raw_user_meta_data->>'full_name', ''), 120),
          'student', 'free', true, false)
  on conflict (id) do nothing;
  return new;
end $$;

-- Nobody may raise their own tier.
create or replace function public.limit_profile_update() returns trigger
language plpgsql as $$
begin
  if public.is_admin() then return new; end if;
  if new.role is distinct from old.role or new.active is distinct from old.active or new.tier is distinct from old.tier
     or new.teacher_code is distinct from old.teacher_code or new.email is distinct from old.email then
    raise exception 'Only the admin can change this';
  end if;
  return new;
end $$;

-- ---------- Levels ----------
create or replace function public.tier_rank(t text) returns int
language sql immutable as $$
  select case t when 'public' then 0 when 'free' then 1 when 'reserved' then 2 when 'full' then 3 else 99 end;
$$;
-- The viewer's tier: 'public' for visitors, the student's tier, or 'staff'.
create or replace function public.my_tier() returns text
language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null then 'public'
    else coalesce((select case when role in ('admin','teacher') then 'staff' else tier end
                   from public.profiles where id = auth.uid() and active), 'public')
  end;
$$;
create or replace function public.can_see_doc(aud text, lvl text) returns boolean
language sql stable as $$
  select case
    when public.my_tier() = 'staff' then true
    when aud <> 'students' then false
    else public.tier_rank(lvl) <= public.tier_rank(public.my_tier())
  end;
$$;

alter table public.documents add column if not exists min_tier text not null default 'full';
alter table public.documents drop constraint if exists documents_min_tier_check;
alter table public.documents add constraint documents_min_tier_check check (min_tier in ('public','free','reserved','full'));
-- Starting levels: syllabus and official papers open to all; C01 is the free sample; C42 for free members.
update public.documents set min_tier = 'public' where audience = 'students' and kind in ('Syllabus','Reference');
update public.documents set min_tier = 'public' where audience = 'students' and kind = 'Class handout' and class_code = 'C01';
update public.documents set min_tier = 'free'   where audience = 'students' and kind = 'Class handout' and class_code = 'C42';

drop policy if exists p_docs_read on public.documents;
create policy p_docs_read on public.documents for select to anon, authenticated
  using (public.can_see_doc(audience, min_tier));

-- A list of all student files (titles and levels only, never the file itself), so locked items can be shown with a "join" prompt.
create or replace function public.doc_catalog()
returns table (id uuid, title text, kind text, class_code text, min_tier text, status text, size_bytes bigint)
language sql stable security definer set search_path = public as $$
  select id, title, kind, class_code, min_tier, status, size_bytes from public.documents
  where audience = 'students' and kind <> 'Answer key' order by class_code nulls last, title;
$$;
grant execute on function public.doc_catalog() to anon, authenticated;
grant execute on function public.my_tier() to anon, authenticated;

drop policy if exists s_files_read on storage.objects;
create policy s_files_read on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'files' and (
      public.my_tier() = 'staff'
      or exists (select 1 from public.documents d
                 where d.storage_path = storage.objects.name and public.can_see_doc(d.audience, d.min_tier)))
  );

-- ---------- Visitors may look at the course plan ----------
drop policy if exists p_sections_public on public.sections;
create policy p_sections_public on public.sections for select to anon using (true);
drop policy if exists p_classes_public on public.classes;
create policy p_classes_public on public.classes for select to anon using (true);
drop policy if exists p_calendar_public on public.calendar_phases;
create policy p_calendar_public on public.calendar_phases for select to anon using (true);
drop policy if exists p_nc_public on public.not_covered;
create policy p_nc_public on public.not_covered for select to anon using (true);
grant select on public.sections, public.calendar_phases, public.not_covered, public.documents to anon;
grant select (code, week, week_of, sec, topic, csir, teacher, status) on public.classes to anon;

-- ---------- Payments carry the tier they buy ----------
alter table public.payments add column if not exists tier text not null default 'reserved';
alter table public.payments drop constraint if exists payments_tier_check;
alter table public.payments add constraint payments_tier_check check (tier in ('reserved','full'));
