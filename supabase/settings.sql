-- csirnet.ankurx.in — private settings (run once). Read only by logged-in people; written only by the admin.
-- Keeps the UPI ID out of the public website files. The real value is set in the Supabase SQL editor, never committed.
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists p_settings_read on public.app_settings;
create policy p_settings_read on public.app_settings for select to authenticated using (public.my_role() <> '');
drop policy if exists p_settings_admin on public.app_settings;
create policy p_settings_admin on public.app_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.app_settings to authenticated;
revoke all on public.app_settings from anon;

insert into public.app_settings (key, value) values
  ('upi', '{"UPI_ID": "your-id@bank", "PAYEE_NAME": "PAYEE NAME"}')
on conflict (key) do update set value = excluded.value, updated_at = now();
