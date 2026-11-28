// csirnet.ankurx.in — portal pages. Plain JavaScript; every value is shown with textContent (never as HTML).
(function () {
  const STATUSES = ["Not started", "Drafted", "Teacher review", "Final", "Handed out", "Taught"];
  const READY = ["Final", "Handed out", "Taught"];
  const STATUS_COLOR = {
    "Not started": "var(--line)", Drafted: "var(--turmeric)", "Teacher review": "#8A6FD1",
    Final: "#5FAF7F", "Handed out": "var(--leaf)", Taught: "#0E5A31",
  };
  const RANK = { public: 0, free: 1, reserved: 2, full: 3 };
  const LEVELS = [["public", "Everyone, even without login"], ["free", "Free members and above"], ["reserved", "Seat reserved (₹25) and above"],
    ["full", "Full students only"], ["teachers", "Teachers only"]];
  const LEVEL_SHORT = { public: "open to all", free: "free members", reserved: "seat reserved", full: "full students", teachers: "teachers only" };
  const TIER_NAME = { free: "Free member", reserved: "Seat reserved", full: "Full student" };
  const KINDS = ["Class handout", "Answer key", "Syllabus", "Reference", "Workbook", "Test", "Other"];
  const cfg = window.PORTAL_CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);

  // h("tag.class", {attrs}, ...children) — children are strings (as text) or nodes.
  function h(tag, attrs, ...kids) {
    const [name, ...cls] = tag.split(".");
    const el = document.createElement(name || "div");
    if (cls.length) el.className = cls.join(" ");
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className += (el.className ? " " : "") + v;
      else if (k === "value") el.value = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const fmtDate = (d) => {
    if (!d) return "—";
    const x = new Date(String(d).length <= 10 ? d + "T00:00:00" : d);
    return isNaN(x) ? String(d) : x.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  };
  const fmtSize = (b) => (b == null ? "" : b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
  const statusChip = (s) => h("span.chip", { class: READY.includes(s) ? "ok" : s === "Not started" ? "" : "warn" }, s || "—");
  const safeLink = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);

  const VIEWS = {};
  // ---------------- State ----------------
  const S = { me: null, data: {}, filters: { teacher: "", sec: "", status: "", q: "" } };
  const isAdmin = () => S.me && S.me.role === "admin";
  const isStaff = () => S.me && (S.me.role === "admin" || S.me.role === "teacher");
  const isVisitor = () => !S.me || S.me.role === "visitor";
  const myTier = () => (isVisitor() ? "public" : isStaff() ? "staff" : S.me.tier || "free");
  const levelOf = (d) => (d.audience === "teachers" || d.kind === "Answer key" ? "teachers" : d.min_tier || "full");
  const canSee = (d) => isStaff() || (levelOf(d) !== "teachers" && RANK[levelOf(d)] <= RANK[myTier()]);

  const PAGES = [
    { id: "home", label: "Home", roles: ["admin", "teacher", "student", "visitor"] },
    { id: "pay", label: "Reserve seat", roles: ["student", "admin"], when: () => myTier() === "free" || (myTier() === "reserved" && upgradePlans().length > 0) },
    { id: "classes", label: "Classes", roles: ["admin", "teacher", "student", "visitor"] },
    { id: "handouts", label: "Handouts", roles: ["admin", "teacher", "student", "visitor"] },
    { id: "syllabus", label: "Syllabus", roles: ["admin", "teacher", "student", "visitor"] },
    { id: "teachers", label: "Teachers", roles: ["admin", "teacher"] },
    { id: "calendar", label: "Calendar", roles: ["admin", "teacher", "student", "visitor"] },
    { id: "payments", label: "Payments", roles: ["admin"] },
    { id: "tasks", label: "Tasks", roles: ["admin", "teacher"] },
    { id: "workbook", label: "Workbook", roles: ["admin", "teacher"] },
    { id: "people", label: "People", roles: ["admin"] },
    { id: "account", label: "My account", roles: ["admin", "teacher", "student"] },
    { id: "login", label: "Log in / Join free", roles: ["visitor"] },
  ];

  async function loadAll() {
    const tables = ["sections", "classes", "calendar_phases", "not_covered", "documents"];
    if (isStaff()) tables.push("tasks", "workbook");
    const cols = { classes: isVisitor() ? "code,week,week_of,sec,topic,csir,teacher,status" : "*" };
    const res = await Promise.all(tables.map((t) => Api.load(t, cols[t]).catch((e) => { console.error(t, e); return []; })));
    tables.forEach((t, i) => (S.data[t] = res[i]));
    S.data.catalog = isStaff() ? S.data.documents.filter((d) => levelOf(d) !== "teachers")
      : await Api.catalog().catch((e) => { console.error("catalog", e); return []; });
    if (!isVisitor()) {
      // The UPI ID lives in the private database (logged-in people only), not in the public files.
      const st = await Api.settings().catch((e) => { console.error("settings", e); return {}; });
      if (st.upi) cfg.PAYMENT = { ...(cfg.PAYMENT || {}), ...st.upi };
    }
    S.data.payments = isAdmin() || S.me.role === "student" ? await Api.loadPayments().catch((e) => { console.error("payments", e); return []; }) : [];
    if (!isStaff()) { S.data.tasks = []; S.data.workbook = []; }
  }

  // ---------------- Shell ----------------
  function renderShell() {
    const app = $("#app");
    app.replaceChildren();
    if (!Api.live) app.append(h("div.banner", null, h("div", null,
      h("b", null, "Preview mode. "), "Sample data from the course folder; nothing you change is saved. Real logins start after Supabase is connected.")));
    const top = h("header.top", null,
      h("div.top-in", null,
        h("a.brand", { href: "#home" }, h("img", { src: "assets/ankurx_books_symbol.png", alt: "" }),
          h("div", null, h("b", null, "CSIR NET · Botany"), h("span", null, "AnkurX Books course portal"))),
        isVisitor() ? h("div.who", null, h("a.btn.primary.sm", { href: "#login" }, "Log in / Join free")) :
        S.me ? h("div.who", null,
          h("span", null, S.me.full_name || S.me.email),
          h("span.role-chip", { class: S.me.role === "student" ? "tier-" + myTier() : S.me.role },
            S.me.role === "student" ? TIER_NAME[myTier()] : S.me.role + (S.me.teacher_code ? " " + S.me.teacher_code : "")),
          h("button.btn.sm", { onclick: logout }, "Log out")) : null),
      S.me ? h("nav.nav", { id: "nav" }, PAGES.filter((p) => p.roles.includes(S.me.role) && (!p.when || p.when())).map((p) =>
        h("a", { href: "#" + p.id, "data-page": p.id }, p.label))) : null);
    const main = h("main", { id: "main" });
    const foot = h("footer", null, h("div", null,
      h("img", { src: "assets/ankurx_books_logo.png", alt: "AnkurX Books" }),
      h("span", null, "Sponsored by AnkurX Books · "), h("a", { href: "https://ankurx.in/books/", target: "_blank", rel: "noopener" }, "ankurx.in/books"),
      h("span", { style: "margin-left:auto" }, cfg.COURSE_NAME || "")));
    app.append(top, main, foot);
  }

  function route() {
    if (!S.me) return;
    let id = (location.hash || "#home").slice(1).split("/")[0];
    const page = PAGES.find((p) => p.id === id && p.roles.includes(S.me.role)) ||
      (isVisitor() && ["account", "pay", "payments", "people", "tasks", "workbook", "teachers"].includes(id) ? PAGES.find((p) => p.id === "login") : PAGES[0]);
    if (S.me.must_change_password && Api.live) id = "account"; else id = page.id;
    document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.page === id));
    const main = $("#main");
    main.replaceChildren();
    const fn = VIEWS[id];
    try { fn(main); } catch (e) { console.error(e); main.append(h("p.msg.bad", null, "Something went wrong on this page: " + e.message)); }
    window.scrollTo(0, 0);
  }

  async function logout() { await Api.signOut(); S.me = null; S.data = {}; location.hash = ""; start(); }
  const VISITOR = { role: "visitor", full_name: "" };

  // ---------------- Login ----------------
  function loginCard(message) {
    const card = h("div.card");
    card.append(h("img.logo", { src: "assets/ankurx_books_logo.png", alt: "AnkurX Books" }),
      h("h1", { style: "text-align:center" }, "Log in or join free"),
      h("p.muted.small", { style: "text-align:center;margin:0" }, "Free members read more handouts and practise questions. Joining takes one minute."));
    if (message) card.append(h("p.msg.bad", null, message));
    if (Api.live) { card.append(codeLogin(), passwordLogin()); }
    else {
      card.append(h("div.demo-roles", null,
        [["admin", "admin"], ["teacher", "teacher"], ["student", "full student"], ["member", "free member"]].map(([r, label]) =>
          h("button.btn", { class: r === "admin" ? "primary" : "", onclick: async () => { S.me = await Api.signIn(r); location.hash = "#home"; await enter(); } },
            "Look around as " + label))));
    }
    return h("div.login", { style: "margin-top:0" }, card);
  }
  VIEWS.login = (main) => main.append(loginCard(S.loginMsg)); 

  // Students: log in or join with a 6-digit code sent to their email (no password needed).
  function codeLogin() {
    const wrap = h("div", { style: "display:flex;flex-direction:column;gap:12px" });
    const step1 = () => {
      const name = h("input.input", { autocomplete: "name", placeholder: "Only if you are new" });
      const email = h("input.input", { type: "email", autocomplete: "email", required: true, placeholder: "yourname@gmail.com" });
      const btn = h("button.btn.primary", { type: "submit" }, "Send me a login code");
      const out = h("p.small", { role: "status" });
      wrap.replaceChildren(h("form", { style: "display:flex;flex-direction:column;gap:12px", onsubmit: async (e) => {
        e.preventDefault(); btn.disabled = true; out.className = "small"; out.textContent = "Sending…";
        const em = email.value.trim().toLowerCase();
        try { await Api.sendCode(em, name.value.trim()); step2(em); }
        catch (err) {
          out.className = "msg bad";
          out.textContent = /rate|security purposes|seconds/i.test(err.message) ? "Too many codes asked. Please wait a minute and try again." :
            /signups not allowed/i.test(err.message) ? "New joining is not open yet. Please contact the admin." : err.message;
        } finally { btn.disabled = false; }
      } },
        h("h2", { style: "font-size:1.05rem" }, "Log in or join with your email"),
        h("label", null, "Email", email), h("label", null, "Your full name (new students)", name), btn, out,
        h("p.muted.small", { style: "margin:0" }, "We email you a 6-digit code. No password to remember.")));
    };
    const step2 = (em) => {
      const code = h("input.input", { inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]{6,8}", maxlength: 8, required: true,
        style: "font-size:1.4rem;letter-spacing:.3em;text-align:center" });
      const btn = h("button.btn.primary", { type: "submit" }, "Log in");
      const out = h("p.small", { role: "status" });
      wrap.replaceChildren(h("form", { style: "display:flex;flex-direction:column;gap:12px", onsubmit: async (e) => {
        e.preventDefault(); btn.disabled = true; out.className = "small"; out.textContent = "Checking…";
        try {
          const me = await Api.verifyCode(em, code.value.trim());
          if (!me) throw new Error("This account is not ready yet. Please try again in a minute.");
          if (me.inactive) { await Api.signOut(); throw new Error("This account is switched off. Please contact the admin."); }
          S.me = me; location.hash = "#home"; await enter();
        } catch (err) {
          out.className = "msg bad"; out.textContent = /expired|invalid/i.test(err.message) ? "This code is wrong or too old. Ask for a new code." : err.message;
        } finally { btn.disabled = false; }
      } },
        h("p.msg.ok", { style: "margin:0" }, "We sent an email to " + em + ". Type the code from it below, or simply tap the login link in that email. Check Spam too."),
        h("label", null, "Code from the email", code), btn, out,
        h("button.btn.sm", { type: "button", onclick: step1, style: "align-self:flex-start" }, "← Use another email / send again")));
      code.focus();
    };
    step1();
    return wrap;
  }

  // Teachers and admin (and anyone who set a password): email + password.
  function passwordLogin() {
    const email = h("input.input", { type: "email", autocomplete: "username", required: true });
    const pw = h("input.input", { type: "password", autocomplete: "current-password", required: true });
    const btn = h("button.btn", { type: "submit" }, "Log in with password");
    const out = h("p.small", { role: "status" });
    const form = h("form", { style: "display:flex;flex-direction:column;gap:12px;margin-top:8px", onsubmit: async (e) => {
      e.preventDefault(); btn.disabled = true; out.textContent = "Checking…"; out.className = "small";
      try {
        const me = await Api.signIn(email.value.trim(), pw.value);
        if (!me) throw new Error("This account is not set up yet. Please contact the admin.");
        if (me.inactive) { await Api.signOut(); throw new Error("This account is switched off. Please contact the admin."); }
        S.me = me; location.hash = "#home"; await enter();
      } catch (err) {
        out.className = "msg bad"; out.textContent = /invalid/i.test(err.message) ? "Email or password is wrong." : err.message;
      } finally { btn.disabled = false; }
    } }, h("label", null, "Email", email), h("label", null, "Password", pw), btn, out);
    return h("details", { style: "border-top:1px solid var(--line);padding-top:10px" },
      h("summary", { class: "small", style: "cursor:pointer;color:var(--ink2)" }, "Teachers and admin: log in with password"), form);
  }

  async function enter() {
    renderShell();
    $("#main").append(h("p.muted", null, "Loading…"));
    await loadAll();
    route();
  }

  // ---------------- Views ----------------

  VIEWS.home = (main) => {
    const C = S.data.classes || [];
    const docs = S.data.documents || [];
    const today = new Date().toISOString().slice(0, 10);
    const first = C.map((c) => c.week_of).filter(Boolean).sort()[0];
    if (isVisitor()) {
      main.append(h("section.sec", null,
        h("h1", null, "CSIR NET Life Sciences — Botany track"),
        h("p", { style: "margin:0;max-width:720px" }, "A complete self-study course in easy English: " + (C.length || 93) +
          " class handouts in teaching order, previous-year questions (PYQs) with answers, and practice that is checked for you. Explore freely; join free to read more."),
        h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, h("a.btn.primary", { href: "#login" }, "Join free"),
          h("a.btn", { href: "#handouts" }, "Read the sample handout"), h("a.btn", { href: "#syllabus" }, "See the syllabus"))));
      main.append(levelsCard());
    } else {
      main.append(h("section.sec", null,
        h("h1", null, "Welcome, " + (S.me.full_name || "").split(" ").slice(0, 3).join(" ")),
        h("p.muted", { style: "margin:0" }, S.me.role === "student"
          ? "Your handouts and syllabus are here. Download a handout before each class."
          : "The whole course at a glance: classes, handouts, teachers and tasks.")));
      const up = S.me.role === "student" ? upgradeCard() : null;
      if (up) main.append(up);
    }

    const tiles = h("div.grid");
    const handouts = docs.filter((d) => d.kind === "Class handout");
    if (isStaff()) {
      const drafted = C.filter((c) => c.status !== "Not started").length;
      const ready = C.filter((c) => READY.includes(c.status)).length;
      const taught = C.filter((c) => c.status === "Taught").length;
      const open = (S.data.tasks || []).filter((t) => !t.done).length;
      tiles.append(
        tile("Classes planned", C.length, "C01–C" + String(C.length).padStart(2, "0")),
        tile("Handouts started", drafted, "drafted or further"),
        tile("Handouts ready", ready, "final, handed out or taught"),
        tile("Classes taught", taught, ""),
        tile("Open tasks", open, h("a", { href: "#tasks" }, "see tasks")),
        tile("Teaching starts", first ? fmtDate(first) : "—", "Week 0"));
    } else {
      const cat = (S.data.catalog || []).filter((d) => d.kind === "Class handout");
      tiles.append(
        tile("Handouts open for you", handouts.length, h("a", { href: "#handouts" }, cat.length > handouts.length ? `${cat.length - handouts.length} more after joining` : "open handouts")),
        tile("Classes in the course", C.length, "27 sections"),
        tile("Teaching starts", first ? fmtDate(first) : "—", "Week 0"));
    }
    main.append(tiles);

    if (isAdmin()) {
      const waiting = (S.data.payments || []).filter((p) => p.status === "pending").length;
      if (waiting) main.append(h("p.msg.bad", { style: "margin:0" }, h("b", null, `${waiting} payment${waiting > 1 ? "s" : ""} waiting to be checked. `),
        h("a", { href: "#payments" }, "Check now →")));
    }
    if (isStaff()) {
      main.append(h("section.sec", null, h("h2", null, "Handout progress"), progressBar(C), legend()));
    }

    const upcoming = C.filter((c) => c.week_of && c.week_of >= today).sort((a, b) => (a.week_of + a.code).localeCompare(b.week_of + b.code)).slice(0, 6);
    main.append(h("section.sec", null, h("h2", null, "Coming up"),
      upcoming.length ? classTable(upcoming, false) : h("p.muted", null, "No dated classes ahead.")));

    if (isVisitor()) return;
    const recent = docs.slice().sort((a, b) => String(b.uploaded_at || "").localeCompare(String(a.uploaded_at || ""))).slice(0, 5);
    main.append(h("section.sec", null, h("div.sec-head", null, h("h2", null, "Latest files"), h("a", { href: "#handouts", class: "small" }, "all files →")),
      recent.length ? h("div.card", null, h("div.files", null, recent.map(fileRow))) : h("p.muted", null, "No files yet.")));
  };

  function tile(label, num, note) {
    return h("div.card.tile", null, h("div.label", null, label), h("div.num", null, String(num)), h("div.note", null, note || ""));
  }
  function progressBar(C) {
    const n = C.length || 1;
    return h("div.card", null, h("div.bar", { style: "height:16px", role: "img", "aria-label": "Handout status of all classes" },
      STATUSES.map((s) => {
        const k = C.filter((c) => c.status === s).length;
        return k ? h("i", { style: `width:${(100 * k) / n}%;background:${STATUS_COLOR[s]}`, title: `${s}: ${k}` }) : null;
      })));
  }
  function legend() {
    const C = S.data.classes || [];
    return h("div.legend", null, STATUSES.map((s) => h("span", null, h("i", { style: "background:" + STATUS_COLOR[s] }), `${s} ${C.filter((c) => c.status === s).length}`)));
  }

  function canEditClass(c) {
    return isAdmin() || (S.me.role === "teacher" && S.me.teacher_code && c.teacher === S.me.teacher_code);
  }
  function docFor(code, kind) { return (S.data.documents || []).find((d) => d.class_code === code && d.kind === kind); }

  function classTable(rows, editable) {
    const secTitle = Object.fromEntries((S.data.sections || []).map((s) => [s.sec, s.title]));
    const tb = h("tbody");
    for (const c of rows) {
      let statusCell;
      if (editable && canEditClass(c)) {
        const sel = h("select.input", { "aria-label": "Status of " + c.code, onchange: async () => {
          sel.disabled = true;
          try { const r = await Api.updateClass(c.code, { status: sel.value }); Object.assign(c, r || { status: sel.value }); }
          catch (e) { alert("Not saved: " + e.message); sel.value = c.status; }
          finally { sel.disabled = false; }
        } }, STATUSES.map((s) => h("option", { value: s, selected: s === c.status }, s)));
        statusCell = sel;
      } else statusCell = statusChip(c.status);
      const hd = docFor(c.code, "Class handout");
      const key = isStaff() ? docFor(c.code, "Answer key") : null;
      tb.append(h("tr", null,
        h("td.num", null, h("b", null, c.code)),
        h("td.num", null, fmtDate(c.week_of)),
        h("td", null, h("div", null, c.topic), h("div.small.muted", null, `S${c.sec} · ${secTitle[c.sec] || ""}${c.csir ? " · CSIR " + c.csir : ""}`)),
        h("td.num", null, c.teacher || "—"),
        h("td", null, statusCell),
        h("td", null, hd ? h("button.btn.sm", { onclick: () => openFile(hd) }, "Handout")
          : (S.data.catalog || []).some((d) => d.class_code === c.code && d.kind === "Class handout")
            ? h("a.chip", { href: isVisitor() ? "#login" : "#pay", title: "Join to open this handout" }, "🔒 handout") : h("span.muted.small", null, "—"),
          key ? h("button.btn.sm", { style: "margin-left:4px", onclick: () => openFile(key) }, "Key") : null)));
    }
    return h("div.tablewrap", null, h("table", null,
      h("thead", null, h("tr", null, ["Class", "Week of", "Topic", "Teacher", "Status", "Files"].map((x) => h("th", null, x)))), tb));
  }

  VIEWS.classes = (main) => {
    const C = S.data.classes || [];
    const f = S.filters;
    const secs = S.data.sections || [];
    const list = h("div");
    const count = h("span.count");
    const draw = () => {
      const q = f.q.toLowerCase();
      const rows = C.filter((c) => (!f.teacher || c.teacher === f.teacher) && (!f.sec || String(c.sec) === f.sec) &&
        (!f.status || c.status === f.status) && (!q || (c.code + " " + c.topic + " " + (c.csir || "")).toLowerCase().includes(q)));
      count.textContent = `${rows.length} of ${C.length} classes`;
      list.replaceChildren(rows.length ? classTable(rows, true) : h("p.muted", null, "No class matches these filters."));
    };
    const sel = (label, key, opts) => h("select.input", { "aria-label": label, onchange: (e) => { f[key] = e.target.value; draw(); } },
      h("option", { value: "" }, label), opts.map(([v, t]) => h("option", { value: v, selected: f[key] === v }, t)));
    main.append(h("section.sec", null,
      h("h1", null, "Classes"),
      h("p.muted", { style: "margin:0" }, isAdmin() ? "All 93 classes. Change a status in the list; it is saved at once."
        : S.me.role === "teacher" ? `You can change the status of your own classes (${S.me.teacher_code || "no teacher code yet"}).`
        : "The order of classes and the week each is planned for."),
      h("div.controls", null,
        sel("All teachers", "teacher", ["T1", "T2", "T3"].map((t) => [t, t])),
        sel("All sections", "sec", secs.map((s) => [String(s.sec), `S${s.sec} ${s.title}`])),
        sel("Any status", "status", STATUSES.map((s) => [s, s])),
        h("input.input", { type: "search", placeholder: "Search topic or code", value: f.q, oninput: (e) => { f.q = e.target.value; draw(); } }),
        count),
      list));
    draw();
  };

  VIEWS.teachers = (main) => {
    const C = S.data.classes || [];
    const secs = S.data.sections || [];
    main.append(h("section.sec", null, h("h1", null, "Teachers"),
      h("p.muted", { style: "margin:0" }, "Class load and handout progress for T1, T2 and T3. The real names will be matched to codes once decided.")));
    const grid = h("div.grid.wide");
    for (const t of ["T1", "T2", "T3"]) {
      const mine = C.filter((c) => c.teacher === t);
      const ready = mine.filter((c) => READY.includes(c.status)).length;
      const started = mine.filter((c) => c.status !== "Not started").length;
      const mySecs = secs.filter((s) => s.teacher === t);
      grid.append(h("div.card", null,
        h("h2", null, t), h("p.small.muted", { style: "margin:2px 0 10px" }, `${mine.length} classes · ${mySecs.length} sections`),
        progressBar(mine),
        h("p.small", null, `${started} handouts started, ${ready} ready`),
        h("ul.small", { style: "margin:6px 0 0;padding-left:18px" }, mySecs.map((s) => h("li", null, `S${s.sec} ${s.title} (${s.class_range})`)))));
    }
    main.append(grid, legend());
  };

  VIEWS.calendar = (main) => {
    const P = S.data.calendar_phases || [];
    const C = S.data.classes || [];
    main.append(h("section.sec", null, h("h1", null, "Calendar"),
      h("div.card", null, P.length ? P.map((p) => h("div.phase", null,
        h("div", null, h("b", null, p.phase), h("div.small.muted", null, `${fmtDate(p.from_date)} – ${fmtDate(p.to_date)}`)),
        h("div.small", null, p.what || ""))) : h("p.muted", null, "No calendar yet."))));
    const weeks = {};
    for (const c of C) if (c.week_of) (weeks[c.week_of] = weeks[c.week_of] || []).push(c);
    const keys = Object.keys(weeks).sort();
    main.append(h("section.sec", null, h("h2", null, "Week by week"),
      h("div.tablewrap", null, h("table", null, h("thead", null, h("tr", null, h("th", null, "Week of"), h("th", null, "Classes"))),
        h("tbody", null, keys.map((k) => h("tr", null, h("td.num", null, fmtDate(k)),
          h("td", null, weeks[k].map((c) => h("div", null, h("b", null, c.code + " "), c.topic, h("span.muted.small", null, " · " + (c.teacher || ""))))))))))));
  };

  VIEWS.tasks = (main) => {
    const T = S.data.tasks || [];
    const list = h("div");
    const draw = () => {
      const open = T.filter((t) => !t.done), done = T.filter((t) => t.done);
      const row = (t) => {
        const cb = h("input", { type: "checkbox", checked: t.done, "aria-label": "Done: " + t.title, onchange: async () => {
          cb.disabled = true;
          try { const r = await Api.setTask(t.id, { done: cb.checked }); Object.assign(t, r || { done: cb.checked }); draw(); }
          catch (e) { alert("Not saved: " + e.message); cb.checked = t.done; cb.disabled = false; }
        } });
        return h("tr", null, h("td", null, cb), h("td", null, h("div", { style: t.done ? "text-decoration:line-through;opacity:.7" : "" }, t.title)),
          h("td.small", null, t.owner || ""), h("td.num.small", null, fmtDate(t.added_at)),
          isAdmin() ? h("td", null, h("button.btn.sm.danger", { onclick: async () => {
            if (!confirm("Delete this task?")) return;
            try { await Api.deleteTask(t.id); S.data.tasks = S.data.tasks.filter((x) => x.id !== t.id); route(); } catch (e) { alert(e.message); }
          } }, "Delete")) : null);
      };
      const table = (rows) => h("div.tablewrap", null, h("table", null,
        h("thead", null, h("tr", null, h("th", null, ""), h("th", null, "Task"), h("th", null, "Who"), h("th", null, "Added"), isAdmin() ? h("th", null, "") : null)),
        h("tbody", null, rows.map(row))));
      list.replaceChildren(h("h2", null, `Open (${open.length})`), open.length ? table(open) : h("p.muted", null, "Nothing open."),
        h("h2", { style: "margin-top:12px" }, `Done (${done.length})`), done.length ? table(done) : h("p.muted", null, "None yet."));
    };
    main.append(h("section.sec", null, h("h1", null, "Decisions and tasks"),
      h("p.muted", { style: "margin:0" }, "Tick a task when it is done."), list));
    if (isAdmin()) {
      const title = h("input.input", { placeholder: "New task", required: true });
      const owner = h("input.input", { placeholder: "Who (e.g. All three)", value: "All three" });
      main.append(h("form.card.form", { onsubmit: async (e) => {
        e.preventDefault();
        try { const t = await Api.addTask(title.value.trim(), owner.value.trim()); S.data.tasks.push(t); title.value = ""; draw(); }
        catch (err) { alert(err.message); }
      } }, h("label", null, "Task", title), h("label", null, "Who", owner), h("button.btn.primary", { type: "submit" }, "Add task")));
    }
    draw();
  };

  VIEWS.workbook = (main) => {
    const W = S.data.workbook || [];
    main.append(h("section.sec", null, h("h1", null, "PYQ Workbook"),
      h("p.muted", { style: "margin:0" }, "One chapter per course section, built from genuine previous-year questions."),
      h("div.tablewrap", null, h("table", null, h("thead", null, h("tr", null, ["Ch", "Section", "CSIR units", "PYQ source", "Status"].map((x) => h("th", null, x)))),
        h("tbody", null, W.map((w) => h("tr", null, h("td.num", null, w.ch), h("td", null, w.title), h("td.small", null, w.csir || ""),
          h("td.small", null, w.pyq_source || ""), h("td", null, statusChip(w.status)))))))));
  };

  // ---------------- Files ----------------
  // Open: show the PDF in a new tab (opened at the click, so Safari does not block it).
  async function openFile(doc) {
    const win = window.open("about:blank", "_blank");
    try {
      const url = await Api.fileUrl(doc, false);
      if (win) win.location.replace(url); else location.href = url;
    } catch (e) { if (win) win.close(); alert(e.message); }
  }
  // Download: save the file without opening an empty tab.
  async function downloadFile(doc) {
    try {
      const url = await Api.fileUrl(doc, true);
      const a = document.createElement("a");
      a.href = url; a.rel = "noopener";
      if (doc.file_name) a.download = doc.file_name;
      document.body.append(a); a.click(); a.remove();
    } catch (e) { alert(e.message); }
  }
  function fileRow(d) {
    const isKey = d.kind === "Answer key";
    return h("div.file", { class: isKey ? "key" : "" },
      h("div.ico", { "aria-hidden": "true" }, "PDF"),
      h("div.meta", null, h("b", null, d.title),
        h("span.small.muted", null, [d.kind, d.class_code, d.status, fmtSize(d.size_bytes), isStaff() ? "for " + LEVEL_SHORT[levelOf(d)] : null].filter(Boolean).join(" · "))),
      isAdmin() && Api.live && !isKey ? h("select.input", { "aria-label": "Who can see " + d.title, style: "padding:3px 6px;font-size:.8rem", onchange: async (e) => {
        const v = e.target.value; e.target.disabled = true;
        const patch = v === "teachers" ? { audience: "teachers" } : { audience: "students", min_tier: v };
        try { Object.assign(d, await Api.updateDoc(d.id, patch)); } catch (err) { alert("Not saved: " + err.message); e.target.value = levelOf(d); }
        finally { e.target.disabled = false; }
      } }, LEVELS.map(([v, t]) => h("option", { value: v, selected: levelOf(d) === v }, t))) : null,
      h("button.btn.sm.primary", { onclick: () => openFile(d) }, "Open"),
      h("button.btn.sm", { onclick: () => downloadFile(d) }, "Download"),
      isAdmin() && Api.live ? h("button.btn.sm.danger", { onclick: async () => {
        if (!confirm(`Delete "${d.title}"? Students and teachers will no longer see it.`)) return;
        try { await Api.deleteDoc(d); S.data.documents = S.data.documents.filter((x) => x.id !== d.id); route(); } catch (e) { alert(e.message); }
      } }, "Delete") : null);
  }

  VIEWS.handouts = (main) => {
    // Staff see every file; students and visitors see the full list, with locks on what opens at a higher level.
    const D = isStaff() ? (S.data.documents || []) : (S.data.catalog || []).map((c) => (S.data.documents || []).find((d) => d.id === c.id) || { ...c, _locked: true });
    const row = (d) => (d._locked ? lockedRow(d) : fileRow(d));
    const byCode = (a, b) => String(a.class_code).localeCompare(String(b.class_code));
    const groups = [
      ["Class handouts", D.filter((d) => d.kind === "Class handout").sort(byCode)],
      ["Answer keys (teachers only)", isStaff() ? D.filter((d) => d.kind === "Answer key").sort(byCode) : []],
      ["Syllabus and official documents", D.filter((d) => ["Syllabus", "Reference"].includes(d.kind))],
      ["Workbook and tests", D.filter((d) => ["Workbook", "Test"].includes(d.kind))],
      ["Other", D.filter((d) => d.kind === "Other")],
    ];
    const locked = D.filter((d) => d._locked).length;
    main.append(h("section.sec", null, h("h1", null, "Handouts and files"),
      h("p.muted", { style: "margin:0" }, isStaff() ? "Admin sets who can see each file: everyone, free members, seat reserved, full students, or teachers only. Answer keys are always teachers only."
        : "Open a file to read it, or save it to your phone." + (locked ? ` 🔒 ${locked} more open at the next level.` : ""))));
    if (!isStaff()) { const up = isVisitor() ? h("p.msg.ok", { style: "margin:0" }, "Join free with your email to open more handouts. ", h("a", { href: "#login" }, "Join free →")) : upgradeCard(); if (up && locked) main.append(up); }
    if (isAdmin()) main.append(uploadForm());
    for (const [name, rows] of groups) {
      if (!rows.length && !(name.startsWith("Class") || (name.startsWith("Answer") && isStaff()))) continue;
      main.append(h("section.sec", null, h("h2", null, `${name} (${rows.length})`),
        rows.length ? h("div.card", null, h("div.files", null, rows.map(row))) : h("p.muted", null, "None yet.")));
    }
  };

  function uploadForm() {
    const file = h("input.input", { type: "file", accept: "application/pdf,.pdf", required: true });
    const title = h("input.input", { placeholder: "e.g. C43 C3, C4 and CAM", required: true });
    const kind = h("select.input", null, KINDS.map((k) => h("option", { value: k }, k)));
    const code = h("select.input", null, h("option", { value: "" }, "— none —"), (S.data.classes || []).map((c) => h("option", { value: c.code }, `${c.code} ${c.topic.slice(0, 40)}`)));
    const status = h("select.input", null, ["Draft", "Final", "Handed out"].map((s) => h("option", { value: s }, s)));
    const aud = h("select.input", null, LEVELS.map(([v, t]) => h("option", { value: v, selected: v === "full" }, t)));
    kind.addEventListener("change", () => { if (kind.value === "Answer key") aud.value = "teachers"; aud.disabled = kind.value === "Answer key"; });
    file.addEventListener("change", () => {
      const f = file.files[0]; if (!f || title.value) return;
      const m = f.name.match(/^(C\d{2})/i);
      if (m) code.value = m[1].toUpperCase();
      if (/answer/i.test(f.name)) { kind.value = "Answer key"; kind.dispatchEvent(new Event("change")); }
      title.value = f.name.replace(/\.pdf$/i, "").replace(/_/g, " ");
    });
    const btn = h("button.btn.primary", { type: "submit" }, "Upload");
    const out = h("div");
    const form = h("form.card", { onsubmit: async (e) => {
      e.preventDefault();
      const f = file.files[0];
      if (!f) return;
      if (f.size > 50 * 1048576) { out.replaceChildren(h("p.msg.bad", null, "This file is over 50 MB. Please compress it first.")); return; }
      btn.disabled = true; out.replaceChildren(h("p.small.muted", null, "Uploading…"));
      try {
        const row = await Api.uploadDoc(f, { title: title.value.trim(), kind: kind.value, class_code: code.value || null,
          audience: kind.value === "Answer key" || aud.value === "teachers" ? "teachers" : "students",
          min_tier: aud.value === "teachers" ? "full" : aud.value, status: status.value });
        S.data.documents.unshift(row); route();
      } catch (err) { out.replaceChildren(h("p.msg.bad", null, "Not uploaded: " + err.message)); }
      finally { btn.disabled = false; }
    } },
      h("h2", null, "Upload a file"),
      h("div.form", { style: "margin-top:10px" },
        h("label", null, "PDF file", file), h("label", null, "Title", title), h("label", null, "Kind", kind),
        h("label", null, "Class", code), h("label", null, "Status", status), h("label", null, "Who can see it", aud), btn),
      out);
    return form;
  }

  VIEWS.syllabus = (main) => {
    const secs = S.data.sections || [];
    const D = (S.data.documents || []).filter((d) => ["Syllabus", "Reference"].includes(d.kind));
    main.append(h("section.sec", null, h("h1", null, "Syllabus"),
      h("p.muted", { style: "margin:0" }, "Our Botany-track course: 27 sections in teaching order, with the matching CSIR LS-BT units.")));
    if (D.length) main.append(h("div.card", null, h("div.files", null, D.map(fileRow))));
    main.append(h("div.tablewrap", null, h("table", null,
      h("thead", null, h("tr", null, ["Sec", "Section", "CSIR units", "Classes", "Teacher"].map((x) => h("th", null, x)))),
      h("tbody", null, secs.map((s) => h("tr", null, h("td.num", null, s.sec), h("td", null, s.title), h("td.small", null, s.csir || ""),
        h("td.num", null, `${s.class_range || ""} (${s.classes || 0})`), h("td.num", null, s.teacher || "")))))));
    const nc = S.data.not_covered || [];
    if (nc.length) main.append(h("section.sec", null, h("h2", null, "Not in the Botany course"),
      h("p.muted.small", { style: "margin:0" }, "Zoology and engineering parts of the CSIR syllabus, left out for now."),
      h("div.tablewrap", null, h("table", null, h("thead", null, h("tr", null, h("th", null, "CSIR"), h("th", null, "Topic"))),
        h("tbody", null, nc.map((n) => h("tr", null, h("td.num", null, n.csir), h("td", null, n.topic))))))));
  };

  // ---------------- People (admin) ----------------
  VIEWS.people = (main) => {
    const listBox = h("div", null, h("p.muted", null, "Loading…"));
    const out = h("div");
    main.append(h("section.sec", null, h("h1", null, "People"),
      h("p.muted", { style: "margin:0" }, "Add teachers and students here. Each new person gets a temporary password; send it to them (for example on WhatsApp). They must change it at first login.")));

    const name = h("input.input", { placeholder: "Full name", required: true });
    const email = h("input.input", { type: "email", placeholder: "name@gmail.com", required: true });
    const role = h("select.input", null, ["student", "teacher", "admin"].map((r) => h("option", { value: r }, r)));
    const tcode = h("select.input", { disabled: true }, h("option", { value: "" }, "—"), ["T1", "T2", "T3"].map((t) => h("option", { value: t }, t)));
    const roll = h("input.input", { placeholder: "Roll no. (students)" });
    role.addEventListener("change", () => { tcode.disabled = role.value !== "teacher"; roll.disabled = role.value !== "student"; });
    const addBtn = h("button.btn.primary", { type: "submit" }, "Add person");
    main.append(h("form.card", { onsubmit: async (e) => {
      e.preventDefault(); addBtn.disabled = true;
      await createAndShow([{ full_name: name.value.trim(), email: email.value.trim(), role: role.value,
        teacher_code: tcode.value || null, roll_no: roll.value.trim() || null }], out);
      addBtn.disabled = false; name.value = ""; email.value = ""; roll.value = ""; drawList();
    } }, h("h2", null, "Add one person"),
      h("div.form", { style: "margin-top:10px" }, h("label", null, "Name", name), h("label", null, "Email", email),
        h("label", null, "Role", role), h("label", null, "Teacher code", tcode), h("label", null, "Roll no.", roll), addBtn)));

    const bulk = h("textarea.input", { rows: 5, style: "width:100%", placeholder: "One student per line:  Name, email, roll no.\nRiya Kumari, riya@gmail.com, 01\nAman Raj, aman@gmail.com, 02" });
    const bulkBtn = h("button.btn.primary", { type: "submit" }, "Add all students");
    main.append(h("form.card", { onsubmit: async (e) => {
      e.preventDefault();
      const people = bulk.value.split(/\n+/).map((l) => l.split(",").map((x) => x.trim())).filter((p) => p[0] && p[1])
        .map(([full_name, em, roll_no]) => ({ full_name, email: em, roll_no: roll_no || null, role: "student" }));
      if (!people.length) return;
      bulkBtn.disabled = true; await createAndShow(people, out); bulkBtn.disabled = false; bulk.value = ""; drawList();
    } }, h("h2", null, "Add many students at once"),
      h("p.small.muted", null, "Paste from Excel or type: name, email, roll number — one student per line (up to 200)."),
      bulk, h("div", { style: "margin-top:8px" }, bulkBtn)));
    main.append(out, h("section.sec", null, h("h2", null, "Everyone"), listBox));

    async function drawList() {
      let P;
      try { P = await Api.listPeople(); } catch (e) { listBox.replaceChildren(h("p.msg.bad", null, e.message)); return; }
      const counts = ["admin", "teacher", "student"].map((r) => `${P.filter((p) => p.role === r).length} ${r}s`).join(" · ");
      listBox.replaceChildren(h("p.small.muted", null, counts), h("div.tablewrap", null, h("table", null,
        h("thead", null, h("tr", null, ["Name", "Email", "Role", "Roll / code", "Status", ""].map((x) => h("th", null, x)))),
        h("tbody", null, P.map((p) => h("tr", null, h("td", null, p.full_name), h("td.small", null, p.email),
          h("td", null, h("span.role-chip", { class: p.role }, p.role),
            p.role === "student" ? h("select.input", { "aria-label": "Level of " + p.full_name, style: "margin-left:6px;padding:2px 6px;font-size:.8rem",
              onchange: async (e) => { try { await Api.setTier(p.id, e.target.value); p.tier = e.target.value; } catch (err) { alert(err.message); e.target.value = p.tier; } } },
              Object.entries(TIER_NAME).map(([v, t]) => h("option", { value: v, selected: (p.tier || "free") === v }, t))) : null),
          h("td.num", null, p.teacher_code || p.roll_no || "—"),
          h("td", null, p.active ? h("span.chip.ok", null, "active") : h("span.chip.bad", null, "switched off")),
          h("td", null, p.id === S.me.id ? h("span.small.muted", null, "you") : [
            h("button.btn.sm", { onclick: async () => {
              if (!confirm(`Make a new temporary password for ${p.full_name}?`)) return;
              try { const pw = await Api.resetPassword(p.id); showPasswords([{ full_name: p.full_name, email: p.email, ok: true, password: pw }], out); }
              catch (e) { alert(e.message); }
            } }, "New password"), " ",
            h("button.btn.sm", { class: p.active ? "danger" : "", onclick: async () => {
              try { await Api.setActive(p.id, !p.active); drawList(); } catch (e) { alert(e.message); }
            } }, p.active ? "Switch off" : "Switch on")])))))));
    }
    drawList();
  };

  async function createAndShow(people, out) {
    out.replaceChildren(h("p.small.muted", null, "Adding…"));
    try { showPasswords(await Api.createPeople(people), out); }
    catch (e) { out.replaceChildren(h("p.msg.bad", null, e.message)); }
  }
  function showPasswords(newResults, out) {
    // Keep every login made on this visit (newest first), so one reset never hides another.
    out._all = [...newResults, ...(out._all || []).filter((o) => !newResults.some((n) => n.email === o.email))];
    const results = out._all;
    const ok = results.filter((r) => r.ok);
    const text = ok.map((r) => `${r.full_name || r.email}\nLogin: https://csirnet.ankurx.in\nEmail: ${r.email}\nTemporary password: ${r.password}`).join("\n\n");
    out.replaceChildren(h("div.card", null,
      h("h2", null, "Send these logins"),
      h("p.small.muted", null, "Copy and send each person their details. The password is shown only now."),
      h("div.tablewrap", null, h("table", null, h("thead", null, h("tr", null, ["Name", "Email", "Temporary password"].map((x) => h("th", null, x)))),
        h("tbody", null, results.map((r) => h("tr", null, h("td", null, r.full_name || ""), h("td.small", null, r.email),
          h("td", null, r.ok ? h("span.pw", null, r.password) : h("span.chip.bad", null, r.error || "failed"))))))),
      ok.length ? h("button.btn.primary", { style: "margin-top:10px", onclick: async (e) => {
        try { await navigator.clipboard.writeText(text); e.target.textContent = "Copied ✓"; } catch (err) { alert(text); }
      } }, "Copy all login messages") : null));
    out.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------------- Payments ----------------
  const P = () => cfg.PAYMENT || {};
  const rupees = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
  const payChip = (st) => h("span.chip", { class: st === "approved" ? "ok" : st === "rejected" ? "bad" : "warn" },
    st === "approved" ? "confirmed" : st === "rejected" ? "not confirmed" : "waiting for check");

  const upgradePlans = () => (P().PLANS || []).filter((p) => p.amount > 0 && RANK[p.tier] > RANK[isStaff() ? "free" : myTier()]);
  const payOpen = () => !!P().UPI_ID && upgradePlans().length > 0;

  // The four levels, for visitors.
  function levelsCard() {
    const L = cfg.LEVELS_TEXT || {};
    const col = (title, price, items, cta) => h("div.card", { style: "display:flex;flex-direction:column;gap:6px" },
      h("h3", null, title), h("div.small.muted", null, price),
      h("ul.small", { style: "margin:0;padding-left:18px" }, items.map((x) => h("li", null, x))), cta || null);
    return h("section.sec", null, h("h2", null, "How you can study with us"), h("div.grid", null,
      col("Visitor", "No login", L.public || [], null),
      col("Free member", "Free · join with your email", L.free || [], h("a.btn.primary.sm", { href: "#login", style: "align-self:flex-start" }, "Join free")),
      col("Seat reserved", "₹25 · Founding Member", L.reserved || [], null),
      col("Full student", "From January 2027", L.full || [], null)));
  }

  // What a student sees about the next level.
  function upgradeCard() {
    const mine = S.data.payments || [];
    const pend = mine.find((p) => p.status === "pending");
    const rej = mine.find((p) => p.status === "rejected" && !mine.some((q) => q.status !== "rejected" && q.created_at > p.created_at));
    if (pend) return h("div.card", { style: "border-color:var(--turmeric)" },
      h("h2", null, "Thank you! Your payment is being checked"),
      h("p", { style: "margin:6px 0 0" }, `${rupees(pend.amount)} · ${pend.plan} · UTR ${pend.utr} · sent ${fmtDate(pend.created_at)}`),
      h("p.small.muted", { style: "margin:6px 0 0" }, "It will be confirmed within 24 hours. We will email you, and more will open here."));
    const t = myTier();
    if (t === "free") return h("div.card", { style: "border-color:var(--leaf)" },
      h("h2", null, "Reserve your seat for the January batch — ₹25"),
      rej ? h("p.msg.bad", { style: "margin:8px 0 0" }, `Your last payment (UTR ${rej.utr}) could not be confirmed${rej.admin_note ? ": " + rej.admin_note : "."} Please check and send again.`) : null,
      h("ul.small", { style: "margin:8px 0;padding-left:18px" }, ((cfg.LEVELS_TEXT || {}).reserved || []).map((x) => h("li", null, x))),
      h("p.small.muted", { style: "margin:0 0 10px" }, cfg.RESERVE_TERMS || ""),
      payOpen() ? h("a.btn.primary", { href: "#pay" }, "Reserve my seat →") : h("span.chip.warn", null, "Seat reservation opens soon"));
    if (t === "reserved") return h("div.card", { style: "border-color:var(--leaf)" },
      h("h2", null, "✓ Your seat is reserved — you are a Founding Member"),
      h("p", { style: "margin:6px 0 0" }, cfg.FOUNDING_TEXT || "Admission opens in January 2027. We will email you."),
      payOpen() ? h("a.btn.primary", { href: "#pay", style: "margin-top:10px" }, "Take admission →") : null);
    return null;
  }
  function lockedRow(d) {
    const lvl = levelOf(d);
    const cta = isVisitor() ? h("a.btn.sm.primary", { href: "#login" }, lvl === "free" ? "Join free to open" : "Join free")
      : myTier() === "free" && payOpen() ? h("a.btn.sm.primary", { href: "#pay" }, "Reserve seat ₹25") : null;
    return h("div.file.locked", null,
      h("div.ico", { "aria-hidden": "true" }, "🔒"),
      h("div.meta", null, h("b", null, d.title),
        h("span.small.muted", null, [d.kind, d.class_code, "for " + LEVEL_SHORT[lvl]].filter(Boolean).join(" · "))),
      cta);
  }

  function upiLink(plan) {
    const q = new URLSearchParams({ pa: P().UPI_ID, pn: P().PAYEE_NAME || "AnkurX Books", am: String(plan.amount), cu: "INR",
      tn: ("CSIRNET " + plan.name).replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 30) });
    return "upi://pay?" + q.toString().replace(/\+/g, "%20");
  }
  function qrImg(text) {
    if (!window.qrcode) return h("p.small.muted", null, "QR code could not load. Use the UPI ID below.");
    const q = window.qrcode(0, "M"); q.addData(text); q.make();
    return h("img", { src: q.createDataURL(6, 12), alt: "UPI QR code", width: 220, height: 220,
      style: "width:220px;height:220px;background:#fff;border-radius:10px;image-rendering:pixelated" });
  }

  VIEWS.pay = (main) => {
    if (isAdmin()) main.append(h("p.msg.ok", { style: "margin:0" }, "Admin preview: this is the page a free member sees. Scan the QR from another phone to test it. (The form at the bottom is hidden for you.)"));
    main.append(h("section.sec", null, h("h1", null, myTier() === "reserved" ? "Take admission" : "Reserve your seat"),
      h("p.muted", { style: "margin:0" }, "Three easy steps. We confirm within 24 hours.")));
    const mine = S.data.payments || [];
    if (mine.some((p) => p.status === "pending")) { main.append(upgradeCard()); return; }
    const plans = upgradePlans();
    if (!payOpen()) {
      main.append(h("div.card", null, h("p", { style: "margin:0" }, "Online payment opens soon. Please check again in a few days.")));
      return;
    }
    let plan = plans[0];
    const qrBox = h("div", { style: "display:flex;flex-direction:column;align-items:center;gap:8px" });
    const drawQr = () => qrBox.replaceChildren(qrImg(upiLink(plan)),
      h("div", { style: "font-size:1.6rem;font-family:var(--display)" }, rupees(plan.amount)),
      h("a.btn.primary", { href: upiLink(plan) }, "Open my UPI app (on phone)"));
    const planSel = h("div", { style: "display:flex;flex-direction:column;gap:6px" }, plans.map((p, i) =>
      h("label", { style: "display:flex;gap:8px;align-items:center;cursor:pointer" },
        h("input", { type: "radio", name: "plan", checked: i === 0, onchange: () => { plan = p; drawQr(); } }),
        h("span", null, h("b", null, p.name), " — " + rupees(p.amount), p.note ? h("span.small.muted", null, " · " + p.note) : null))));
    const copyBtn = h("button.btn.sm", { type: "button", onclick: async (e) => {
      try { await navigator.clipboard.writeText(P().UPI_ID); e.target.textContent = "Copied ✓"; } catch (err) { alert(P().UPI_ID); }
    } }, "Copy");
    main.append(h("div.card", null,
      h("h2", null, "1. Choose"), h("div", { style: "margin-top:8px" }, planSel)));
    main.append(h("div.card", null, h("h2", null, "2. Pay by UPI"),
      h("p.small.muted", null, "Scan the QR with any UPI app (PhonePe, Google Pay, Paytm, BHIM), or pay to the UPI ID."),
      qrBox,
      h("p", { style: "text-align:center;margin:10px 0 0" }, "UPI ID: ", h("b.pw", null, P().UPI_ID), " ", copyBtn,
        h("br"), h("span.small.muted", null, "Name shown: " + (P().PAYEE_NAME || "")))));
    drawQr();

    // 3. Send details
    const name = h("input.input", { required: true, autocomplete: "name", value: S.me.full_name || "" });
    const phone = h("input.input", { type: "tel", autocomplete: "tel", inputmode: "tel", placeholder: "WhatsApp number", value: S.me.phone || "" });
    const utr = h("input.input", { required: true, inputmode: "numeric", placeholder: "12-digit UTR / UPI Ref. No.", minlength: 10, maxlength: 22 });
    const day = h("input.input", { type: "date", value: new Date().toISOString().slice(0, 10) });
    const shot = h("input.input", { type: "file", accept: "image/*,application/pdf" });
    const btn = h("button.btn.primary", { type: "submit" }, "Send payment details");
    const out = h("div", { role: "status" });
    if (isAdmin()) return;
    main.append(h("form.card", { onsubmit: async (e) => {
      e.preventDefault(); btn.disabled = true;
      out.replaceChildren(h("p.small.muted", null, "Sending…"));
      try {
        let path = null;
        const f = shot.files[0];
        if (f) {
          if (f.size > 5 * 1048576) throw new Error("The screenshot is over 5 MB. Please send a smaller picture.");
          path = await Api.uploadShot(f);
        }
        const r = await Api.submitPayment({ full_name: name.value.trim(), phone: phone.value.trim(), plan: plan.name, amount: plan.amount, tier: plan.tier,
          utr: utr.value.trim(), paid_on: day.value, screenshot_path: path });
        S.data.payments = [r.payment, ...(S.data.payments || [])];
        main.replaceChildren(h("section.sec", null, h("div.card", { style: "border-color:var(--leaf);text-align:center;padding:28px 16px" },
          h("div", { style: "font-size:2.4rem" }, "🙏"),
          h("h1", null, "Thank you, " + name.value.trim().split(" ")[0] + "!"),
          h("p", null, `We received your payment details: ${rupees(plan.amount)}, UTR ${r.payment.utr}.`),
          h("p", null, h("b", null, "It will be confirmed within 24 hours.")),
          h("p.small.muted", null, r.emailed ? "We have also sent this to " + S.me.email + ". You will get another email when it is confirmed."
            : "You will get an email at " + S.me.email + " when it is confirmed."),
          h("a.btn", { href: "#home" }, "Back to home"))));
        window.scrollTo(0, 0);
      } catch (err) { out.replaceChildren(h("p.msg.bad", null, err.message)); }
      finally { btn.disabled = false; }
    } }, h("h2", null, "3. Send us the payment details"),
      h("p.small.muted", null, "After paying, find the UTR / UPI Ref. No. in your UPI app (open the payment in history). It is usually 12 digits."),
      h("div.form", { style: "margin-top:10px" },
        h("label", null, "Full name", name), h("label", null, "Mobile (WhatsApp)", phone),
        h("label", null, "UTR / UPI Ref. No.", utr), h("label", null, "Paid on", day),
        h("label", null, "Screenshot (optional)", shot), btn), out));
  };

  VIEWS.payments = (main) => {
    const all = S.data.payments || [];
    const box = h("div");
    let tab = "pending";
    main.append(h("section.sec", null, h("h1", null, "Payments"),
      h("p.muted", { style: "margin:0" }, "Only you see this page. Match each UTR and amount with your bank app, then approve. The student gets an email at once."),
      h("p", { style: "margin:8px 0 0" }, h("a.btn.primary.sm", { href: "#pay" }, "Preview pay page (QR) →"))));
    const tabs = h("div.controls");
    main.append(tabs, box);
    const draw = () => {
      tabs.replaceChildren(...["pending", "approved", "rejected"].map((t) => h("button.btn.sm", { class: t === tab ? "primary" : "", onclick: () => { tab = t; draw(); } },
        `${t === "pending" ? "Waiting" : t === "approved" ? "Approved" : "Rejected"} (${all.filter((p) => p.status === t).length})`)),
        h("span.count", null, "Total approved: " + rupees(all.filter((p) => p.status === "approved").reduce((a, p) => a + p.amount, 0))));
      const rows = all.filter((p) => p.status === tab);
      if (!rows.length) { box.replaceChildren(h("p.muted", null, tab === "pending" ? "Nothing waiting. 🎉" : "None.")); return; }
      box.replaceChildren(h("div.grid.wide", null, rows.map((p) => {
        const note = h("input.input", { placeholder: "Note to student (optional)", style: "width:100%" });
        const res = h("div");
        const act = async (decision) => {
          if (decision === "rejected" && !note.value.trim() && !confirm("Reject without a reason? (The student will be asked to check the UTR.)")) return;
          if (decision === "approved" && !confirm(`Approve ${rupees(p.amount)} from ${p.full_name}? Their handouts will open and they get an email.`)) return;
          res.replaceChildren(h("p.small.muted", null, "Saving…"));
          try {
            const r = await Api.decidePayment(p.id, decision, note.value.trim());
            Object.assign(p, r.payment || { status: decision });
            draw();
          } catch (e) { res.replaceChildren(h("p.msg.bad", null, e.message)); }
        };
        return h("div.card", null,
          h("div", { style: "display:flex;justify-content:space-between;gap:8px;align-items:start" },
            h("div", null, h("b", null, p.full_name), h("div.small.muted", null, p.email), p.phone ? h("div.small.muted", null, p.phone) : null),
            payChip(p.status)),
          h("div", { style: "font-size:1.5rem;font-family:var(--display);margin-top:6px" }, rupees(p.amount)),
          h("div.small", null, p.plan),
          h("div", { style: "margin-top:6px" }, "UTR: ", h("b.pw", null, p.utr)),
          h("div.small.muted", null, `Paid on ${fmtDate(p.paid_on)} · sent ${fmtDate(p.created_at)}`),
          p.screenshot_path ? h("button.btn.sm", { style: "margin-top:6px", onclick: async () => {
            const win = window.open("about:blank", "_blank");
            try { const u = await Api.shotUrl(p.screenshot_path); if (win) win.location.replace(u); } catch (e) { if (win) win.close(); alert(e.message); }
          } }, "See screenshot") : h("div.small.muted", null, "No screenshot"),
          p.admin_note ? h("div.small", { style: "margin-top:6px" }, "Note: " + p.admin_note) : null,
          p.status === "pending" ? h("div", { style: "display:flex;flex-direction:column;gap:6px;margin-top:10px" }, note,
            h("div", { style: "display:flex;gap:8px" },
              h("button.btn.primary", { onclick: () => act("approved") }, "✓ Approve"),
              h("button.btn.danger", { onclick: () => act("rejected") }, "✗ Reject"))) : null,
          res);
      })));
    };
    draw();
  };

  // ---------------- Account ----------------
  VIEWS.account = (main) => {
    const pw1 = h("input.input", { type: "password", autocomplete: "new-password", minlength: 8, required: true });
    const pw2 = h("input.input", { type: "password", autocomplete: "new-password", minlength: 8, required: true });
    const out = h("p.small", { role: "status" });
    const btn = h("button.btn.primary", { type: "submit" }, "Save new password");
    main.append(h("section.sec", null, h("h1", null, "My account"),
      S.me.must_change_password && Api.live ? h("p.msg.bad", null, "Please choose your own password before you continue.") : null,
      h("div.card", null,
        h("p", { style: "margin:0" }, h("b", null, S.me.full_name), h("br"), h("span.muted", null, S.me.email)),
        h("p.small.muted", null, `Role: ${S.me.role}${S.me.teacher_code ? " (" + S.me.teacher_code + ")" : ""}${S.me.roll_no ? " · Roll no. " + S.me.roll_no : ""}`)),
      S.me.role === "student" ? h("p.small.muted", { style: "margin:0" },
        "You log in with a code sent to your email, so a password is not needed. You may set one below if you like.") : null,
      S.me.role === "student" ? upgradeCard() : null,
      h("form.card.form", { onsubmit: async (e) => {
        e.preventDefault();
        if (pw1.value !== pw2.value) { out.className = "msg bad"; out.textContent = "The two passwords are not the same."; return; }
        if (pw1.value.length < 8) { out.className = "msg bad"; out.textContent = "Use at least 8 characters."; return; }
        btn.disabled = true;
        try {
          await Api.changePassword(pw1.value); pw1.value = pw2.value = "";
          out.className = "msg ok"; out.textContent = "Password changed.";
          if (S.me) { S.me.must_change_password = false; setTimeout(() => { location.hash = "#home"; route(); }, 800); }
        } catch (err) { out.className = "msg bad"; out.textContent = err.message; }
        finally { btn.disabled = false; }
      } }, h("label", null, "New password", pw1), h("label", null, "Type it again", pw2), btn, out)));
    if (isAdmin()) {
      const used = (S.data.documents || []).reduce((a, d) => a + (d.size_bytes || 0), 0);
      const lim = (cfg.STORAGE_LIMIT_MB || 1024) * 1048576;
      main.append(h("section.sec", null, h("h2", null, "Space used (files)"),
        h("div.card", null, h("div.bar", null, h("i", { style: `width:${Math.min(100, (100 * used) / lim)}%;background:var(--leaf)` })),
          h("p.small", null, `${fmtSize(used) || "0 KB"} of ${cfg.STORAGE_LIMIT_MB || 1024} MB (Supabase free plan)`))));
    }
  };

  // ---------------- Start ----------------
  async function start() {
    $("#app").replaceChildren(h("p", { style: "padding:24px" }, "Loading…"));
    let me = null;
    S.loginMsg = "";
    try { me = await Api.session(); } catch (e) { console.error(e); }
    if (me && me.inactive) { await Api.signOut(); me = null; S.loginMsg = "This account is switched off. Please contact the admin."; location.hash = "#login"; }
    S.me = me || VISITOR;
    await enter();
  }
  window.addEventListener("hashchange", route);
  start();
})();
