// Supabase Edge Function "admin-users" for csirnet.ankurx.in
// Lets ONLY the admin create people, reset passwords and switch accounts on/off.
// Deploy: Supabase dashboard -> Edge Functions -> Deploy a new function -> name "admin-users" -> paste this file.
// Supabase provides the URL and keys automatically (old and new key types are both handled).
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Easy-to-read temporary password, e.g. "Leaf-4827-Sun"
const WORDS = ["Leaf", "Seed", "Root", "Sun", "Rain", "Moss", "Fern", "Pine", "Lotus", "Rice", "Mango", "Neem"];
function tempPassword(): string {
  const a = new Uint32Array(3);
  crypto.getRandomValues(a);
  return `${WORDS[a[0] % WORDS.length]}-${1000 + (a[1] % 9000)}-${WORDS[a[2] % WORDS.length]}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const envJson = (name: string) => { try { return JSON.parse(Deno.env.get(name) ?? "{}").default ?? ""; } catch { return ""; } };
  // Server key: only for the Auth admin API (create user, reset password, ban).
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJson("SUPABASE_SECRET_KEYS");
  // Public key: database work runs as the calling admin, so the access rules (admin may write profiles) apply.
  const publicKey = envJson("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!service || !publicKey) return json({ error: "Server keys missing" }, 500);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  // Who is calling? Must be an active admin.
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = token ? await admin.auth.getUser(token) : { data: null };
  if (!who?.user) return json({ error: "Please log in again" }, 401);
  const db = createClient(url, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: me } = await db.from("profiles").select("role, active").eq("id", who.user.id).single();
  if (!me || me.role !== "admin" || !me.active) return json({ error: "Only the admin can do this" }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const action = body?.action;

  if (action === "create") {
    // body.people: [{full_name, email, role, teacher_code?, roll_no?, phone?}]
    const people = Array.isArray(body.people) ? body.people.slice(0, 200) : [];
    const results = [];
    for (const p of people) {
      const email = String(p.email ?? "").trim().toLowerCase();
      const full_name = String(p.full_name ?? "").trim();
      const role = ["admin", "teacher", "student"].includes(p.role) ? p.role : "student";
      const teacher_code = role === "teacher" && ["T1", "T2", "T3"].includes(p.teacher_code) ? p.teacher_code : null;
      if (!email.includes("@") || !full_name) { results.push({ email, ok: false, error: "Name and email needed" }); continue; }
      const password = tempPassword();
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name } });
      if (error || !data.user) { results.push({ email, ok: false, error: error?.message ?? "Could not create" }); continue; }
      const { error: pe } = await db.from("profiles").upsert({
        id: data.user.id, email, full_name, role, teacher_code,
        roll_no: p.roll_no ? String(p.roll_no) : null, phone: p.phone ? String(p.phone) : null,
        tier: ["free", "reserved", "full"].includes(p.tier) ? p.tier : "full",
        active: true, must_change_password: true,
      });
      if (pe) { await admin.auth.admin.deleteUser(data.user.id); results.push({ email, ok: false, error: pe.message }); continue; }
      results.push({ email, full_name, role, ok: true, password });
    }
    return json({ results });
  }

  if (action === "reset_password") {
    const password = tempPassword();
    const { error } = await admin.auth.admin.updateUserById(String(body.id), { password });
    if (error) return json({ error: error.message }, 400);
    await db.from("profiles").update({ must_change_password: true }).eq("id", body.id);
    return json({ ok: true, password });
  }

  if (action === "set_active") {
    if (body.id === who.user.id) return json({ error: "You cannot switch off your own account" }, 400);
    const active = !!body.active;
    const { error } = await db.from("profiles").update({ active }).eq("id", body.id);
    if (error) return json({ error: error.message }, 400);
    await admin.auth.admin.updateUserById(String(body.id), { ban_duration: active ? "none" : "876000h" });
    return json({ ok: true });
  }

  return json({ error: "Unknown action" }, 400);
});
