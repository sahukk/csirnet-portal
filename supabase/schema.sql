-- csirnet.ankurx.in — database design for Supabase
-- Run once in Supabase: SQL Editor -> New query -> paste all -> Run.
-- Roles: admin, teacher, student. Admin adds people (no self sign-up).

-- ---------- People ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  role text not null default 'student' check (role in ('admin','teacher','student')),
  teacher_code text check (teacher_code in ('T1','T2','T3')),
  roll_no text,
  phone text,
  active boolean not null default true,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now()
);

-- Helper: the signed-in person's role ('' if none or inactive).
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid() and active), '');
$$;
create or replace function public.is_staff() returns boolean
language sql stable as $$ select public.my_role() in ('admin','teacher'); $$;
create or replace function public.is_admin() returns boolean
language sql stable as $$ select public.my_role() = 'admin'; $$;
create or replace function public.my_teacher_code() returns text
language sql stable security definer set search_path = public as $$
  select teacher_code from public.profiles where id = auth.uid() and active;
$$;

-- ---------- Course plan ----------
create table if not exists public.sections (
  sec int primary key,
  title text not null,
  csir text,
  teacher text,
  classes int,
  class_range text
);

create table if not exists public.classes (
  code text primary key,              -- C01 ... C93
  week int,
  week_of date,
  sec int references public.sections(sec),
  topic text not null,
  csir text,
  teacher text,                       -- T1 / T2 / T3
  status text not null default 'Not started'
    check (status in ('Not started','Drafted','Teacher review','Final','Handed out','Taught')),
  status_at timestamptz,
  notes text
);

create table if not exists public.calendar_phases (
  id serial primary key,
  phase text not null,
  start_week int,
  end_week int,
  from_date date,
  to_date date,
  what text
);

create table if not exists public.workbook (
  ch int primary key,
  sec int,
  title text not null,
  csir text,
  pyq_source text,
  status text not null default 'Not started'
    check (status in ('Not started','Collecting PYQs','Solutions drafted','Reviewed','Printed'))
);

create table if not exists public.not_covered (
  id serial primary key,
  csir text,
  topic text
);

create table if not exists public.tasks (
  id serial primary key,
  title text not null,
  owner text,
  done boolean not null default false,
  added_at timestamptz not null default now(),
  done_at timestamptz
);

-- ---------- Files (handouts, answer keys, syllabus) ----------
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  kind text not null default 'Class handout'
    check (kind in ('Class handout','Answer key','Syllabus','Reference','Workbook','Test','Other')),
  class_code text references public.classes(code),
  audience text not null default 'students' check (audience in ('students','teachers')),
  storage_path text not null unique,  -- path inside the private bucket "files"
  file_name text,
  size_bytes bigint,
  status text,
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references public.profiles(id)
);
-- An answer key is never for students.
create or replace function public.force_answer_key_private() returns trigger
language plpgsql as $$
begin
  if new.kind = 'Answer key' then new.audience := 'teachers'; end if;
  return new;
end $$;
drop trigger if exists documents_answer_key_private on public.documents;
create trigger documents_answer_key_private before insert or update on public.documents
  for each row execute function public.force_answer_key_private();

-- Teachers may change only status and notes of their own classes.
create or replace function public.limit_teacher_class_update() returns trigger
language plpgsql as $$
begin
  if public.is_admin() then return new; end if;
  if new.code is distinct from old.code or new.week is distinct from old.week
     or new.week_of is distinct from old.week_of or new.sec is distinct from old.sec
     or new.topic is distinct from old.topic or new.csir is distinct from old.csir
     or new.teacher is distinct from old.teacher then
    raise exception 'Teachers can change only status and notes';
  end if;
  new.status_at := now();
  return new;
end $$;
drop trigger if exists classes_teacher_limit on public.classes;
create trigger classes_teacher_limit before update on public.classes
  for each row execute function public.limit_teacher_class_update();

-- Teachers may only tick tasks, not rename them.
create or replace function public.limit_teacher_task_update() returns trigger
language plpgsql as $$
begin
  if public.is_admin() then return new; end if;
  if new.title is distinct from old.title or new.owner is distinct from old.owner
     or new.added_at is distinct from old.added_at then
    raise exception 'Teachers can only tick tasks';
  end if;
  new.done_at := case when new.done then now() else null end;
  return new;
end $$;
drop trigger if exists tasks_teacher_limit on public.tasks;
create trigger tasks_teacher_limit before update on public.tasks
  for each row execute function public.limit_teacher_task_update();

-- People may not change their own role or active flag.
create or replace function public.limit_profile_update() returns trigger
language plpgsql as $$
begin
  if public.is_admin() then return new; end if;
  if new.role is distinct from old.role or new.active is distinct from old.active
     or new.teacher_code is distinct from old.teacher_code or new.email is distinct from old.email then
    raise exception 'Only the admin can change this';
  end if;
  return new;
end $$;
drop trigger if exists profiles_limit on public.profiles;
create trigger profiles_limit before update on public.profiles
  for each row execute function public.limit_profile_update();

-- ---------- Access rules (Row Level Security) ----------
alter table public.profiles        enable row level security;
alter table public.sections        enable row level security;
alter table public.classes         enable row level security;
alter table public.calendar_phases enable row level security;
alter table public.workbook        enable row level security;
alter table public.not_covered     enable row level security;
alter table public.tasks           enable row level security;
alter table public.documents       enable row level security;

-- profiles: see yourself; staff see everyone; you may update your own name/phone/password flag; admin does the rest.
drop policy if exists p_profiles_read on public.profiles;
create policy p_profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_staff());
drop policy if exists p_profiles_self_update on public.profiles;
create policy p_profiles_self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists p_profiles_admin on public.profiles;
create policy p_profiles_admin on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Course plan: every active member reads sections, classes and the calendar; admin writes.
drop policy if exists p_sections_read on public.sections;
create policy p_sections_read on public.sections for select to authenticated using (public.my_role() <> '');
drop policy if exists p_sections_admin on public.sections;
create policy p_sections_admin on public.sections for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists p_classes_read on public.classes;
create policy p_classes_read on public.classes for select to authenticated using (public.my_role() <> '');
drop policy if exists p_classes_admin on public.classes;
create policy p_classes_admin on public.classes for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists p_classes_teacher on public.classes;
create policy p_classes_teacher on public.classes for update to authenticated
  using (public.my_role() = 'teacher' and teacher = public.my_teacher_code())
  with check (public.my_role() = 'teacher' and teacher = public.my_teacher_code());

drop policy if exists p_calendar_read on public.calendar_phases;
create policy p_calendar_read on public.calendar_phases for select to authenticated using (public.my_role() <> '');
drop policy if exists p_calendar_admin on public.calendar_phases;
create policy p_calendar_admin on public.calendar_phases for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Workbook, not-covered list and tasks: staff only.
drop policy if exists p_workbook_read on public.workbook;
create policy p_workbook_read on public.workbook for select to authenticated using (public.is_staff());
drop policy if exists p_workbook_admin on public.workbook;
create policy p_workbook_admin on public.workbook for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists p_nc_read on public.not_covered;
create policy p_nc_read on public.not_covered for select to authenticated using (public.my_role() <> '');
drop policy if exists p_nc_admin on public.not_covered;
create policy p_nc_admin on public.not_covered for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists p_tasks_read on public.tasks;
create policy p_tasks_read on public.tasks for select to authenticated using (public.is_staff());
drop policy if exists p_tasks_tick on public.tasks;
create policy p_tasks_tick on public.tasks for update to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists p_tasks_admin on public.tasks;
create policy p_tasks_admin on public.tasks for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Documents: students see only student files; staff see all; admin uploads.
drop policy if exists p_docs_read on public.documents;
create policy p_docs_read on public.documents for select to authenticated
  using (public.is_staff() or (public.my_role() = 'student' and audience = 'students'));
drop policy if exists p_docs_admin on public.documents;
create policy p_docs_admin on public.documents for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- Table access for logged-in users (RLS above still decides which rows) ----------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- ---------- File storage ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists s_files_read on storage.objects;
create policy s_files_read on storage.objects for select to authenticated
  using (
    bucket_id = 'files' and (
      public.is_staff()
      or (public.my_role() = 'student' and exists (
            select 1 from public.documents d
            where d.storage_path = storage.objects.name and d.audience = 'students'))
    )
  );
drop policy if exists s_files_admin_insert on storage.objects;
create policy s_files_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and public.is_admin());
drop policy if exists s_files_admin_update on storage.objects;
create policy s_files_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'files' and public.is_admin());
drop policy if exists s_files_admin_delete on storage.objects;
create policy s_files_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'files' and public.is_admin());

-- ---------- Keep-alive ----------
-- A tiny public function the GitHub keep-alive job calls every 3 days so the free project never pauses.
create or replace function public.ping() returns text language sql stable as $$ select 'ok'::text; $$;
grant execute on function public.ping() to anon, authenticated;
