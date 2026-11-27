# csirnet.ankurx.in — CSIR NET course portal (AnkurX Books)

Login portal for the CSIR NET LS-BT Botany-track course: **admin**, **teachers**, **students**.
Static pages (GitHub Pages) + Supabase (login, database, files). 

## Files
- `index.html`, `css/style.css`, `js/app.js` (pages), `js/api.js` (data layer), `js/config.js` (Supabase URL + anon key)
- `js/demo-data.js`: preview data, made by `python3 tools/build_data.py`
- `supabase/schema.sql`: tables + access rules + storage bucket "files" (run once)
- `supabase/seed.sql`: starting course data (run once, after schema.sql)
- `supabase/functions/admin-users/index.ts`: lets only the admin add people / reset passwords / switch accounts off
- `.github/workflows/keep-alive.yml`: pings the database every 3 days so the free project never pauses
- `CNAME`: csirnet.ankurx.in

## Preview mode
With empty values in `js/config.js` the site runs on sample data: open index.html and choose a role. Nothing is saved.

## Going live (once)
1. Supabase project "csirnet" (Mumbai, free). SQL Editor: run `schema.sql`, then `seed.sql`.
2. Edge Functions: deploy `admin-users`.
3. Authentication → Sign In / Providers → Email: turn OFF "Allow new users to sign up" (admin adds people).
4. Make the admin account (Authentication → Add user), then in SQL:
   `insert into profiles (id, email, full_name, role, must_change_password) select id, email, 'Dr K.K. Sahu', 'admin', false from auth.users where email = '<admin email>';`
5. Paste Project URL + anon key into `js/config.js`; add the same two as GitHub Actions secrets for keep-alive.
6. GitHub Pages; DNS: CNAME `csirnet` → the GitHub Pages host.
7. Upload the PDFs from the Handouts page (admin).

## Access rules (summary)
- Students: sections, classes, calendar, syllabus; files marked "students". Never answer keys, tasks, workbook or other people.
- Teachers: everything students see + answer keys, tasks (tick), workbook; may change status/notes of their own classes only.
- Admin: everything; adds people; uploads files.

## Private
Account details, the starting data (supabase/seed.sql) and preview data (js/demo-data.js) are kept only on the admin's computer (folder `private/`, and both data files are git-ignored).
