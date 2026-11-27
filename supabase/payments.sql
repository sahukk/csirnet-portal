-- csirnet.ankurx.in — step 2: self sign-up with email code + UPI payments (run once, after schema.sql)
-- New people who join by themselves become "applicant": they see the syllabus and course plan,
-- not the handouts. When the admin approves their payment they become "student".

-- ---------- New role ----------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin','teacher','student','applicant'));

-- Every new login account gets a profile automatically (admin-made accounts overwrite it right after).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role, active, must_change_password)
  values (new.id, lower(coalesce(new.email, '')),
          left(coalesce(new.raw_user_meta_data->>'full_name', ''), 120),
          'applicant', true, false)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Payments ----------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  full_name text not null,
  email text not null,
  phone text,
  plan text not null,
  amount int not null check (amount > 0),
  utr text not null,
  paid_on date,
  screenshot_path text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id)
);
-- The same UPI transaction number can never be used twice.
create unique index if not exists payments_utr_unique on public.payments (upper(utr));
create index if not exists payments_status_idx on public.payments (status, created_at desc);

alter table public.payments enable row level security;
-- Read: your own payments; the admin reads all. Writing happens only in the "payments" Edge Function.
drop policy if exists p_payments_read on public.payments;
create policy p_payments_read on public.payments for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.payments from authenticated;
grant select on public.payments to authenticated;

-- ---------- Payment screenshots (private bucket) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payments', 'payments', false, 5242880, array['image/jpeg','image/png','image/webp','image/heic','application/pdf'])
on conflict (id) do nothing;

drop policy if exists s_pay_insert on storage.objects;
create policy s_pay_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'payments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists s_pay_read on storage.objects;
create policy s_pay_read on storage.objects for select to authenticated
  using (bucket_id = 'payments' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
