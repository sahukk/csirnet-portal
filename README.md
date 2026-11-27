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

## Step 2: email-code login + UPI fee (added 27 Nov 2026)
- `supabase/payments.sql` (run once): role "applicant", auto profile for new sign-ups, table `payments`, private bucket "payments" for screenshots.
- `supabase/functions/payments/index.ts`: submit (student) and approve/reject (admin) + emails (Resend: secrets RESEND_API_KEY, MAIL_FROM).
- Supabase Auth: sign-up ON (new people become applicants only); Email template "Magic Link" must show `{{ .Token }}`; custom SMTP (Resend) so codes are not limited to a few per hour.
- `js/config.js` → PAYMENT: UPI ID, payee name, fee plans.
- Flow: student joins with email code → pays by UPI QR → sends UTR (+ screenshot) → gets "thank you, confirmed within 24 hours" email → admin approves on Payments page → becomes student, handouts open, gets "admission confirmed" email.

## Step 3: four levels (added 27 Nov 2026)
- `supabase/levels.sql` (run once): students have a tier free / reserved / full; files have a level (min_tier) public / free / reserved / full (or teachers only).
- Visitors (no login) see the course plan, syllabus, calendar and files marked "public"; every locked file is listed with a 🔒 and a "Join free" / "Reserve seat" prompt (function doc_catalog gives titles only).
- Admin: Handouts page has a "who can see" menu on every file; People page has a level menu for every student. Approving a payment raises the student's level (₹25 → seat reserved).
- Texts for the levels, the ₹25 terms and the Founding Member line are in `js/config.js`.

## Access rules (summary)
- Students: sections, classes, calendar, syllabus; files marked "students". Never answer keys, tasks, workbook or other people.
- Teachers: everything students see + answer keys, tasks (tick), workbook; may change status/notes of their own classes only.
- Admin: everything; adds people; uploads files.

## Private
Account details, the starting data (supabase/seed.sql) and preview data (js/demo-data.js) are kept only on the admin's computer (folder `private/`, and both data files are git-ignored).
