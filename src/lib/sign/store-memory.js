import { randomUUID } from "node:crypto";
import { canonicalJson } from "./tokens.js";
import { eventHash } from "./chain.js";

/**
 * In-memory store with the same interface as the Supabase store. It exists so the whole signing
 * workflow can be tested end to end without a database, and for a local development mode.
 * It refuses to be used in production.
 */
export class MemoryStore {
  constructor() {
    if (process.env.NODE_ENV === "production" && process.env.SIGN_ALLOW_MEMORY !== "1") throw new Error("MemoryStore must not be used in production.");
    this.tables = {};
    this.files = new Map();
    this.settings = {};
    this.counters = {};
    this.notifications = [];
    this.profiles = [];
    this.nowFn = () => new Date();
  }

  _t(name) {
    return (this.tables[name] ||= []);
  }

  _match(row, where = {}) {
    return Object.entries(where).every(([k, v]) => {
      const cell = row[k] ?? null;
      if (Array.isArray(v)) return v.includes(cell);
      if (v === null) return cell === null;
      if (v && typeof v === "object" && "lt" in v) return cell !== null && cell < v.lt;
      if (v && typeof v === "object" && "not" in v) return cell !== v.not;
      return cell === v;
    });
  }

  async getSettings() {
    return { ...this.settings };
  }
  async saveSettings(data) {
    this.settings = { ...data };
    return this.settings;
  }

  async nextReference(now = new Date()) {
    const year = Number(new Intl.DateTimeFormat("en-CA", { year: "numeric", timeZone: "America/Toronto" }).format(now));
    this.counters[year] = (this.counters[year] || 0) + 1;
    return `MLK-${year}-${String(this.counters[year]).padStart(4, "0")}`;
  }

  async insert(table, row) {
    const t = this._t(table);
    const full = { id: randomUUID(), created_at: this.nowFn().toISOString(), ...row };
    if (table === "sign_signers" && t.some((r) => r.agreement_id === full.agreement_id && r.role === full.role)) throw new Error("duplicate signer");
    if (table === "sign_tokens" && t.some((r) => r.token_hash === full.token_hash)) throw new Error("duplicate token");
    t.push(full);
    return structuredClone(full);
  }
  async get(table, id) {
    const row = this._t(table).find((r) => r.id === id);
    return row ? structuredClone(row) : null;
  }
  async find(table, where) {
    const row = this._t(table).find((r) => this._match(r, where));
    return row ? structuredClone(row) : null;
  }
  async list(table, where = {}, { orderBy = "created_at", desc = true, limit } = {}) {
    let rows = this._t(table).filter((r) => this._match(r, where)).map((r) => structuredClone(r));
    rows.sort((a, b) => (a[orderBy] > b[orderBy] ? 1 : a[orderBy] < b[orderBy] ? -1 : 0) * (desc ? -1 : 1));
    return limit ? rows.slice(0, limit) : rows;
  }
  /** Compare-and-set: updates only when `where` still matches. Returns the new row, or null. */
  async update(table, id, patch, where = {}) {
    const row = this._t(table).find((r) => r.id === id && this._match(r, where));
    if (!row) return null;
    if (table === "sign_signers" && row.signed_at && ["signed_at", "signature_method", "signature_path", "signed_name"].some((k) => k in patch && patch[k] !== row[k])) throw new Error("signature already recorded");
    if (table === "sign_agreements" && !["draft", "ready_to_send"].includes(row.status) && ["content", "content_hash", "variables", "recipient_email", "template_version_id"].some((k) => k in patch && canonicalJson(patch[k]) !== canonicalJson(row[k]))) throw new Error("agreement is frozen");
    Object.assign(row, patch, table === "sign_agreements" ? { updated_at: this.nowFn().toISOString() } : {});
    return structuredClone(row);
  }
  async remove(table, id, where = {}) {
    const t = this._t(table);
    const i = t.findIndex((r) => r.id === id && this._match(r, where));
    if (i < 0) return false;
    t.splice(i, 1);
    return true;
  }
  async count(table, where = {}) {
    return this._t(table).filter((r) => this._match(r, where)).length;
  }

  /** Append-only, hash-chained audit event. */
  async appendEvent(agreementId, { event_type, actor_type, actor_label = "", detail = {} }) {
    const t = this._t("sign_events");
    const last = [...t].reverse().find((e) => e.agreement_id === agreementId);
    const seq = (last?.seq || 0) + 1;
    const prev_hash = last?.hash || "";
    const created_at = this.nowFn().toISOString();
    const hash = eventHash(prev_hash, { agreement_id: agreementId, seq, event_type, actor_type, actor_label, detail, created_at });
    const row = { id: randomUUID(), agreement_id: agreementId, seq, event_type, actor_type, actor_label, detail, prev_hash, hash, created_at };
    t.push(row);
    return structuredClone(row);
  }
  async listEvents(agreementId) {
    return this._t("sign_events").filter((e) => e.agreement_id === agreementId).sort((a, b) => a.seq - b.seq).map((e) => structuredClone(e));
  }

  /** Returns { created, row }. A repeated dedupe key never creates a second row. */
  async logEmail(row) {
    const existing = row.dedupe_key ? this._t("sign_email_log").find((r) => r.dedupe_key === row.dedupe_key) : null;
    if (existing) return { created: false, row: structuredClone(existing) };
    return { created: true, row: await this.insert("sign_email_log", { status: "queued", attempts: 0, ...row }) };
  }

  async putFile(path, bytes) {
    this.files.set(path, Buffer.from(bytes));
  }
  async getFile(path) {
    const f = this.files.get(path);
    return f ? new Uint8Array(f) : null;
  }
  async removeFile(path) {
    this.files.delete(path);
  }
  async signedUrl(path, seconds = 120) {
    return `memory://${path}?expires=${seconds}`;
  }

  async notify(userIds, note) {
    for (const user_id of userIds) this.notifications.push({ user_id, ...note, created_at: this.nowFn().toISOString() });
  }
  async adminUserIds() {
    return this.profiles.filter((p) => ["admin", "super_admin"].includes(p.role)).map((p) => p.id);
  }
  async profileByEmail(email) {
    return this.profiles.find((p) => p.email.toLowerCase() === String(email).toLowerCase()) || null;
  }
}
