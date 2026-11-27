// Data layer. Same calls in preview mode (sample data in memory) and live mode (Supabase).
(function () {
  const cfg = window.PORTAL_CONFIG || {};
  const LIVE = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const TABLE_ORDER = {
    sections: "sec", classes: "code", calendar_phases: "id", workbook: "ch",
    not_covered: "id", tasks: "id", documents: "uploaded_at",
  };

  // ---------------- Preview mode ----------------
  const DEMO_PEOPLE = [
    { id: "demo-admin", full_name: "Dr K.K. Sahu", email: "admin@example.com", role: "admin", teacher_code: null, active: true },
    { id: "demo-t1", full_name: "Teacher One (sample)", email: "t1@example.com", role: "teacher", teacher_code: "T1", active: true },
    { id: "demo-s1", full_name: "Student One (sample)", email: "s1@example.com", role: "student", roll_no: "01", active: true },
  ];
  let demoMe = null;
  const demo = JSON.parse(JSON.stringify(window.DEMO_DATA || {}));
  demo.profiles = DEMO_PEOPLE.slice();

  const Demo = {
    live: false,
    async session() {
      let id = null;
      try { id = sessionStorage.getItem("demoUser"); } catch (e) {}
      demoMe = demo.profiles.find((p) => p.id === id) || null;
      return demoMe;
    },
    async signIn(role) {
      demoMe = demo.profiles.find((p) => p.role === role) || null;
      try { sessionStorage.setItem("demoUser", demoMe ? demoMe.id : ""); } catch (e) {}
      return demoMe;
    },
    async signOut() { demoMe = null; try { sessionStorage.removeItem("demoUser"); } catch (e) {} },
    async changePassword() { return true; },
    async load(table) {
      let rows = (demo[table] || []).slice();
      if (!demoMe) return [];
      if (demoMe.role === "student") {
        if (["tasks", "workbook", "profiles"].includes(table)) return table === "profiles" ? [demoMe] : [];
        if (table === "documents") rows = rows.filter((d) => d.audience === "students");
      }
      return rows;
    },
    async updateClass(code, patch) {
      const c = demo.classes.find((x) => x.code === code);
      if (c) Object.assign(c, patch, { status_at: new Date().toISOString() });
      return c;
    },
    async setTask(id, patch) {
      const t = demo.tasks.find((x) => x.id === id);
      if (t) Object.assign(t, patch, patch.done != null ? { done_at: patch.done ? new Date().toISOString() : null } : {});
      return t;
    },
    async addTask(title, owner) {
      const id = Math.max(0, ...demo.tasks.map((t) => t.id)) + 1;
      const t = { id, title, owner, done: false, added_at: new Date().toISOString(), done_at: null };
      demo.tasks.push(t); return t;
    },
    async deleteTask(id) { demo.tasks = demo.tasks.filter((t) => t.id !== id); },
    async fileUrl(doc) {
      if (doc.demo_link) return doc.demo_link;
      throw new Error("In preview mode this file is not available. It will open after Supabase is connected.");
    },
    async uploadDoc() { throw new Error("Uploading works after Supabase is connected (preview mode saves nothing)."); },
    async deleteDoc() { throw new Error("Preview mode saves nothing."); },
    async updateDoc() { throw new Error("Preview mode saves nothing."); },
    async listPeople() { return demo.profiles.slice(); },
    async createPeople(people) {
      return people.map((p) => ({ ...p, ok: true, password: "Leaf-1234-Sun (sample)" }));
    },
    async resetPassword() { return "Seed-5678-Rain (sample)"; },
    async setActive(id, active) { const p = demo.profiles.find((x) => x.id === id); if (p) p.active = active; },
  };

  // ---------------- Live mode (Supabase) ----------------
  let sb = null;
  let me = null;
  const fail = (error) => { if (error) throw new Error(error.message || String(error)); };

  const Live = {
    live: true,
    client() {
      if (!sb) sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
      return sb;
    },
    async session() {
      const { data } = await this.client().auth.getSession();
      if (!data.session) { me = null; return null; }
      const { data: prof, error } = await sb.from("profiles").select("*").eq("id", data.session.user.id).maybeSingle();
      if (error || !prof || !prof.active) { me = null; return prof && !prof.active ? { inactive: true } : null; }
      me = prof; return me;
    },
    async signIn(email, password) {
      const { error } = await this.client().auth.signInWithPassword({ email, password });
      fail(error);
      return this.session();
    },
    async signOut() { await this.client().auth.signOut(); me = null; },
    async changePassword(pw) {
      const { error } = await sb.auth.updateUser({ password: pw }); fail(error);
      const r = await sb.from("profiles").update({ must_change_password: false }).eq("id", me.id); fail(r.error);
      me.must_change_password = false; return true;
    },
    async load(table) {
      const q = sb.from(table).select("*").order(TABLE_ORDER[table] || "id", { ascending: table !== "documents" });
      const { data, error } = await q; fail(error); return data || [];
    },
    async updateClass(code, patch) {
      const { data, error } = await sb.from("classes").update(patch).eq("code", code).select().single();
      fail(error); return data;
    },
    async setTask(id, patch) {
      const { data, error } = await sb.from("tasks").update(patch).eq("id", id).select().single(); fail(error); return data;
    },
    async addTask(title, owner) {
      const { data, error } = await sb.from("tasks").insert({ title, owner }).select().single(); fail(error); return data;
    },
    async deleteTask(id) { const { error } = await sb.from("tasks").delete().eq("id", id); fail(error); },
    async fileUrl(doc, download) {
      const opts = download ? { download: doc.file_name || true } : undefined;
      const { data, error } = await sb.storage.from("files").createSignedUrl(doc.storage_path, 600, opts);
      fail(error); return data.signedUrl;
    },
    async uploadDoc(file, meta) {
      const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, "_");
      const folder = meta.kind === "Answer key" ? "teachers" : "students";
      const path = `${folder}/${Date.now()}_${safe}`;
      const up = await sb.storage.from("files").upload(path, file, { contentType: file.type || "application/pdf", upsert: false });
      fail(up.error);
      const row = { ...meta, storage_path: path, file_name: file.name, size_bytes: file.size, uploaded_by: me.id };
      const { data, error } = await sb.from("documents").insert(row).select().single();
      if (error) { await sb.storage.from("files").remove([path]); fail(error); }
      return data;
    },
    async updateDoc(id, patch) {
      const { data, error } = await sb.from("documents").update(patch).eq("id", id).select().single(); fail(error); return data;
    },
    async deleteDoc(doc) {
      const r = await sb.storage.from("files").remove([doc.storage_path]); fail(r.error);
      const { error } = await sb.from("documents").delete().eq("id", doc.id); fail(error);
    },
    async listPeople() {
      const { data, error } = await sb.from("profiles").select("*").order("role").order("full_name"); fail(error); return data || [];
    },
    async adminCall(body) {
      const { data, error } = await sb.functions.invoke("admin-users", { body });
      if (error) {
        let msg = error.message;
        try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) {}
        throw new Error(msg);
      }
      if (data && data.error) throw new Error(data.error);
      return data;
    },
    async createPeople(people) { return (await this.adminCall({ action: "create", people })).results; },
    async resetPassword(id) { return (await this.adminCall({ action: "reset_password", id })).password; },
    async setActive(id, active) { await this.adminCall({ action: "set_active", id, active }); },
  };

  window.Api = LIVE ? Live : Demo;
})();
