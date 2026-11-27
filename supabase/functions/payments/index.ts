// Supabase Edge Function "payments" for csirnet.ankurx.in
// - submit  (any logged-in person): saves a UPI payment for checking, emails a thank-you to the payer and an alert to the admin.
// - decide  (admin only): approve (applicant becomes student) or reject, and emails the payer.
// Deploy: Supabase dashboard -> Edge Functions -> Deploy a new function -> name "payments" -> paste this file.
// Email (optional until set): Edge Function secrets RESEND_API_KEY and MAIL_FROM (e.g. "AnkurX Books <noreply@ankurx.in>").
// Without them everything still works; only the emails are skipped.
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const SITE = "https://csirnet.ankurx.in";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const rupees = (n: number) => "₹" + Number(n).toLocaleString("en-IN");

async function sendMail(to: string[], subject: string, lines: string[], replyTo?: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("MAIL_FROM");
  if (!key || !from || !to.length) return { skipped: true };
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#16213A;max-width:560px">
${lines.map((l) => `<p style="margin:0 0 12px">${l}</p>`).join("\n")}
<p style="margin:18px 0 0;color:#4A5468;font-size:13px">CSIR NET Life Sciences course · AnkurX Books<br><a href="${SITE}">${SITE}</a></p></div>`;
  const text = lines.map((l) => l.replace(/<[^>]+>/g, "")).join("\n\n") + `\n\nCSIR NET Life Sciences course · AnkurX Books\n${SITE}`;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
    });
    return { sent: r.ok, status: r.status };
  } catch (e) {
    console.error("mail", e);
    return { sent: false };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const envJson = (name: string) => { try { return JSON.parse(Deno.env.get(name) ?? "{}").default ?? ""; } catch { return ""; } };
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJson("SUPABASE_SECRET_KEYS");
  if (!service) return json({ error: "Server keys missing" }, 500);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = token ? await admin.auth.getUser(token) : { data: null };
  if (!who?.user) return json({ error: "Please log in again" }, 401);
  const { data: me } = await admin.from("profiles").select("*").eq("id", who.user.id).single();
  if (!me || !me.active) return json({ error: "This account is switched off" }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  // Admin email addresses (for alerts and replies) come from the database, never from the page.
  const { data: admins } = await admin.from("profiles").select("email").eq("role", "admin").eq("active", true);
  const adminEmails = (admins ?? []).map((a: any) => a.email).filter(Boolean);

  if (body?.action === "submit") {
    const full_name = String(body.full_name ?? "").trim().slice(0, 120);
    const phone = String(body.phone ?? "").replace(/[^\d+ ]/g, "").slice(0, 16) || null;
    const plan = String(body.plan ?? "").trim().slice(0, 80);
    const tier = body.tier === "full" ? "full" : "reserved";
    const amount = Math.round(Number(body.amount));
    const utr = String(body.utr ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const paid_on = /^\d{4}-\d{2}-\d{2}$/.test(String(body.paid_on ?? "")) ? body.paid_on : null;
    let shot = body.screenshot_path ? String(body.screenshot_path) : null;
    if (shot && !shot.startsWith(me.id + "/")) shot = null;
    if (!full_name) return json({ error: "Please write your full name" }, 400);
    if (!plan || !(amount > 0 && amount < 1000000)) return json({ error: "Please choose what you are paying for" }, 400);
    if (utr.length < 10 || utr.length > 22) return json({ error: "The UTR / transaction number looks wrong. It is usually 12 digits." }, 400);

    const { count } = await admin.from("payments").select("id", { count: "exact", head: true }).eq("user_id", me.id).eq("status", "pending");
    if ((count ?? 0) >= 2) return json({ error: "You already have payments waiting to be checked. Please wait for the reply email." }, 400);
    const { data: dup } = await admin.from("payments").select("id").ilike("utr", utr).maybeSingle();
    if (dup) return json({ error: "This UTR number has already been sent. If this is a mistake, reply to the email you received." }, 400);

    const { data: pay, error } = await admin.from("payments").insert({
      user_id: me.id, full_name, email: me.email, phone, plan, amount, tier, utr, paid_on, screenshot_path: shot,
    }).select().single();
    if (error) return json({ error: /duplicate/i.test(error.message) ? "This UTR number has already been sent." : error.message }, 400);
    if (!me.full_name || (phone && !me.phone)) {
      await admin.from("profiles").update({ full_name: me.full_name || full_name, phone: me.phone || phone }).eq("id", me.id);
    }

    const mail = await sendMail([me.email], "Thank you — we received your payment details", [
      `Dear ${esc(full_name)},`,
      `Thank you for joining the <b>CSIR NET Life Sciences (Botany track)</b> course of AnkurX Books.`,
      `We have received your payment details:<br>Paid for: <b>${esc(plan)}</b><br>Amount: <b>${rupees(amount)}</b><br>UTR / transaction no.: <b>${esc(utr)}</b>`,
      `We will check the payment and <b>confirm it within 24 hours</b>. You will get another email when it is confirmed.`,
      `If you have a question, simply reply to this email.`,
      `With best wishes,<br>Dr K.K. Sahu<br>AnkurX Books`,
    ], adminEmails[0]);
    await sendMail(adminEmails, `New payment to check: ${rupees(amount)} from ${full_name}`, [
      `<b>${esc(full_name)}</b> (${esc(me.email)}${phone ? ", " + esc(phone) : ""}) says they paid <b>${rupees(amount)}</b> for <b>${esc(plan)}</b>.`,
      `UTR: <b>${esc(utr)}</b>${paid_on ? " · paid on " + esc(paid_on) : ""}${shot ? " · screenshot attached on the portal" : ""}`,
      `Check your bank app, then approve or reject: <a href="${SITE}/#payments">${SITE}/#payments</a>`,
    ]);
    return json({ ok: true, payment: pay, emailed: !!mail.sent });
  }

  if (body?.action === "decide") {
    if (me.role !== "admin") return json({ error: "Only the admin can do this" }, 403);
    const decision = body.decision === "approved" ? "approved" : body.decision === "rejected" ? "rejected" : null;
    if (!decision) return json({ error: "Bad decision" }, 400);
    const note = String(body.note ?? "").trim().slice(0, 300) || null;
    const { data: pay } = await admin.from("payments").select("*").eq("id", String(body.id)).single();
    if (!pay) return json({ error: "Payment not found" }, 404);
    const { data: upd, error } = await admin.from("payments")
      .update({ status: decision, admin_note: note, decided_at: new Date().toISOString(), decided_by: me.id })
      .eq("id", pay.id).select().single();
    if (error) return json({ error: error.message }, 400);

    if (decision === "approved") {
      const { data: prof } = await admin.from("profiles").select("role, tier").eq("id", pay.user_id).single();
      const rank: Record<string, number> = { free: 1, reserved: 2, full: 3 };
      if (prof && prof.role === "student" && (rank[pay.tier] ?? 0) > (rank[prof.tier] ?? 0)) {
        await admin.from("profiles").update({ tier: pay.tier }).eq("id", pay.user_id);
      }
    }
    const full = pay.tier === "full";
    const mail = decision === "approved"
      ? await sendMail([pay.email], full ? "Admission confirmed — welcome to the course" : "Your seat is reserved — thank you", [
          `Dear ${esc(pay.full_name)},`,
          full
            ? `Your payment of <b>${rupees(pay.amount)}</b> (UTR ${esc(pay.utr)}) is confirmed. <b>Welcome to the CSIR NET Life Sciences course!</b>`
            : `Your payment of <b>${rupees(pay.amount)}</b> (UTR ${esc(pay.utr)}) is confirmed. <b>Your seat for the January batch is reserved</b>, and you are now a Founding Member.`,
          full
            ? `All your class handouts are now open. Log in with this email address: <a href="${SITE}">${SITE}</a>`
            : `More handouts and practice are now open for you. This amount will be adjusted in the course fee, and it will be refunded if admission does not open by 31 March 2027. Log in: <a href="${SITE}">${SITE}</a>`,
          note ? `Note: ${esc(note)}` : "",
          `With best wishes,<br>Dr K.K. Sahu<br>AnkurX Books`,
        ].filter(Boolean), adminEmails[0])
      : await sendMail([pay.email], "About your payment — please check", [
          `Dear ${esc(pay.full_name)},`,
          `We could not confirm your payment of <b>${rupees(pay.amount)}</b> with UTR <b>${esc(pay.utr)}</b>.`,
          note ? `Reason: ${esc(note)}` : `The amount or the UTR number did not match our bank record.`,
          `Please check the UTR in your UPI app and send it again on the portal, or simply reply to this email.`,
          `Dr K.K. Sahu<br>AnkurX Books`,
        ], adminEmails[0]);
    return json({ ok: true, payment: upd, emailed: !!mail.sent });
  }

  return json({ error: "Unknown action" }, 400);
});
