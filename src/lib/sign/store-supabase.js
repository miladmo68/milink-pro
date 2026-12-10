import { createClient } from "@supabase/supabase-js";
import { ADMIN_EMAILS } from "../../config/admins.js";
import { eventHash } from "./chain.js";

const BUCKET = "sign-documents";
const fail = (what, error) => {
  const e = new Error(`${what}: ${error.message || error}`);
  e.code = error.code;
  throw e;
};

/** Supabase-backed store with the same interface as MemoryStore. Uses the service role: only ever import this on the server. */
export class SupabaseStore {
  constructor(client) {
    this.db = client;
  }

  static fromEnv() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Milink Sign is not configured: Supabase service credentials are missing.");
    return new SupabaseStore(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
  }

  _where(query, where = {}) {
    for (const [k, v] of Object.entries(where)) {
      if (Array.isArray(v)) query = query.in(k, v);
      else if (v === null) query = query.is(k, null);
      else if (v && typeof v === "object" && "lt" in v) query = query.lt(k, v.lt);
      else if (v && typeof v === "object" && "not" in v) query = query.neq(k, v.not);
      else query = query.eq(k, v);
    }
    return query;
  }

  async getSettings() {
    const { data, error } = await this.db.from("sign_settings").select("data").eq("id", 1).maybeSingle();
    if (error) fail("settings", error);
    return data?.data || {};
  }
  async saveSettings(data) {
    const { error } = await this.db.from("sign_settings").upsert({ id: 1, data, updated_at: new Date().toISOString() });
    if (error) fail("settings", error);
    return data;
  }

  async nextReference() {
    const { data, error } = await this.db.rpc("sign_next_reference");
    if (error) fail("reference", error);
    return data;
  }

  async insert(table, row) {
    const { data, error } = await this.db.from(table).insert(row).select().single();
    if (error) fail(`insert ${table}`, error);
    return data;
  }
  async get(table, id) {
    const { data, error } = await this.db.from(table).select("*").eq("id", id).maybeSingle();
    if (error) fail(`get ${table}`, error);
    return data;
  }
  async find(table, where) {
    const { data, error } = await this._where(this.db.from(table).select("*"), where).limit(1).maybeSingle();
    if (error) fail(`find ${table}`, error);
    return data;
  }
  async list(table, where = {}, { orderBy = "created_at", desc = true, limit = 1000 } = {}) {
    const { data, error } = await this._where(this.db.from(table).select("*"), where).order(orderBy, { ascending: !desc }).limit(limit);
    if (error) fail(`list ${table}`, error);
    return data || [];
  }
  /** Compare-and-set: updates only while `where` still matches. Returns the new row or null. */
  async update(table, id, patch, where = {}) {
    const { data, error } = await this._where(this.db.from(table).update(patch).eq("id", id), where).select();
    if (error) fail(`update ${table}`, error);
    return data?.[0] || null;
  }
  async remove(table, id, where = {}) {
    const { data, error } = await this._where(this.db.from(table).delete().eq("id", id), where).select("id");
    if (error) fail(`remove ${table}`, error);
    return Boolean(data?.length);
  }
  async count(table, where = {}) {
    const { count, error } = await this._where(this.db.from(table).select("id", { count: "exact", head: true }), where);
    if (error) fail(`count ${table}`, error);
    return count || 0;
  }

  async appendEvent(agreementId, { event_type, actor_type, actor_label = "", detail = {} }) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const { data: last, error } = await this.db.from("sign_events").select("seq,hash").eq("agreement_id", agreementId).order("seq", { ascending: false }).limit(1).maybeSingle();
      if (error) fail("events", error);
      const seq = (last?.seq || 0) + 1;
      const prev_hash = last?.hash || "";
      const created_at = new Date().toISOString();
      const row = { agreement_id: agreementId, seq, event_type, actor_type, actor_label, detail, prev_hash, hash: eventHash(prev_hash, { agreement_id: agreementId, seq, event_type, actor_type, actor_label, detail, created_at }), created_at };
      const res = await this.db.from("sign_events").insert(row).select().single();
      if (!res.error) return res.data;
      if (res.error.code !== "23505") fail("events", res.error); // 23505 = another event took this seq; read again and retry
    }
    throw new Error("events: could not append after several attempts");
  }
  async listEvents(agreementId) {
    const { data, error } = await this.db.from("sign_events").select("*").eq("agreement_id", agreementId).order("seq", { ascending: true });
    if (error) fail("events", error);
    return data || [];
  }

  async logEmail(row) {
    if (!row.dedupe_key) return { created: true, row: await this.insert("sign_email_log", { status: "queued", attempts: 0, ...row }) };
    const { data, error } = await this.db.from("sign_email_log").upsert({ status: "queued", attempts: 0, ...row }, { onConflict: "dedupe_key", ignoreDuplicates: true }).select();
    if (error) fail("email log", error);
    if (data?.length) return { created: true, row: data[0] };
    return { created: false, row: await this.find("sign_email_log", { dedupe_key: row.dedupe_key }) };
  }

  async putFile(path, bytes) {
    const type = path.endsWith(".png") ? "image/png" : "application/pdf";
    const { error } = await this.db.storage.from(BUCKET).upload(path, Buffer.from(bytes), { contentType: type, upsert: true });
    if (error) fail("storage upload", error);
  }
  async getFile(path) {
    const { data, error } = await this.db.storage.from(BUCKET).download(path);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  }
  async removeFile(path) {
    await this.db.storage.from(BUCKET).remove([path]);
  }
  async signedUrl(path, seconds = 120) {
    const { data, error } = await this.db.storage.from(BUCKET).createSignedUrl(path, seconds);
    if (error) fail("signed url", error);
    return data.signedUrl;
  }

  async notify(userIds, note) {
    if (!userIds.length) return;
    const rows = userIds.map((id) => ({ user_id: id, recipient_id: id, title: note.title, body: note.message, message: note.message, href: note.href, link: note.href, type: note.type || "agreement" }));
    const { error } = await this.db.from("notifications").insert(rows);
    if (error) console.error("Sign notification failed", error.message); // a missed in-app notice must never block signing
  }
  async adminUserIds() {
    const { data, error } = await this.db.from("profiles").select("id,email,role");
    if (error) return [];
    return data.filter((p) => ["admin", "super_admin"].includes(p.role) || ADMIN_EMAILS.includes(String(p.email || "").toLowerCase())).map((p) => p.id);
  }
  async profileByEmail(email) {
    const { data } = await this.db.from("profiles").select("id,email,role,full_name").eq("email", String(email).trim().toLowerCase()).maybeSingle();
    return data || null;
  }
}
