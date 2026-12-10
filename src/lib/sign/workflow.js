import { renderTemplate } from "./engine.js";
import { clientTemplateBody, clientComputed, deriveClientVars } from "./templates/client-website.js";
import { partnerTemplateBody, partnerComputed, derivePartnerVars } from "./templates/partner-sales.js";
import { renderAgreementPdf, appendSignaturePage, renderCertificatePdf, decodeSignaturePng, lastPageOnly, SIGNATURE_LAYOUT } from "./pdf.js";
import { PDFDocument } from "pdf-lib";
import { newToken, hashSecret, safeEqualHex, newOtp, newSessionId, sha256Hex, maskEmail, isValidEmail } from "./tokens.js";
import { buildEmail } from "./emails.js";
import { loadSettings } from "./settings.js";
import { BUSINESS } from "../../config/business.js";

const KINDS = {
  client_website: { category: "client", body: clientTemplateBody, computed: clientComputed, derive: deriveClientVars, heading: "Client", nameKey: "client_legal_name", emailKey: "client_email", companyKey: "client_company" },
  partner_sales: { category: "partner", body: partnerTemplateBody, computed: partnerComputed, derive: derivePartnerVars, heading: "Partner", nameKey: "partner_legal_name", emailKey: "partner_email", companyKey: "partner_company" },
};
export const AGREEMENT_KINDS = Object.keys(KINDS);

const OPEN = ["sent", "viewed"];
const EVENT_LABELS = {
  created: "Agreement created",
  updated: "Draft updated",
  sent: "Sent for signature",
  resent: "Invitation resent",
  reminder: "Reminder sent",
  link_copied: "Signing link regenerated",
  otp_requested: "Verification code requested",
  otp_failed: "Wrong verification code entered",
  email_verified: "Email address verified",
  viewed: "Document viewed",
  recipient_signed: "Recipient signed",
  milink_signed: "Milink countersigned",
  completed: "Both signatures complete",
  final_generated: "Signed PDF and certificate generated",
  declined: "Recipient declined to sign",
  expired: "Signing link expired",
  cancelled: "Agreement cancelled",
  archived: "Agreement archived",
  deleted: "Agreement deleted (hidden)",
  email_failed: "An email could not be delivered",
};
const fail = (code, message) => ({ ok: false, code, message });
const GENERIC = fail("invalid_link", "This link is not valid. Please ask Milink for a new one.");

export function createWorkflow({ store, mailer, appUrl = BUSINESS.url, now = () => new Date() }) {
  const iso = () => now().toISOString();
  const addDays = (d, n) => new Date(d.getTime() + n * 86400000).toISOString();
  const link = (token) => `${appUrl.replace(/\/$/, "")}/sign/${token}`;
  const adminUrl = (id) => `${appUrl.replace(/\/$/, "")}/admin?tab=agreements&id=${id}`;

  const event = (agreementId, type, actorType, actorLabel = "", detail = {}) => store.appendEvent(agreementId, { event_type: type, actor_type: actorType, actor_label: actorLabel, detail });

  /** Sends one email and records it. A failure is logged and retried later; it never breaks the signing flow. */
  async function mail(agreement, kind, to, data, { attachments = [], dedupe, keepPayload = true } = {}) {
    const settings = await loadSettings(store);
    const built = buildEmail(kind, { title: agreement.title, reference: agreement.reference, recipientName: agreement.recipient_name, recipientEmail: agreement.recipient_email, adminUrl: adminUrl(agreement.id), siteUrl: BUSINESS.url, expiresAt: agreement.expires_at, ...data });
    const { created, row } = await store.logEmail({ agreement_id: agreement.id, template: kind, to_email: to, subject: built.subject, dedupe_key: dedupe, payload: keepPayload ? { html: built.html, text: built.text, attachments: attachments.map((a) => a.path) } : null });
    if (!created) return { ok: true, duplicate: true };
    return deliver(row, built, attachments, settings);
  }
  async function deliver(row, built, attachments, settings) {
    try {
      await mailer.send({ to: row.to_email, subject: built.subject, html: built.html, text: built.text, fromName: settings.display_name, fromEmail: settings.milink_email, attachments: attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.bytes), contentType: "application/pdf" })) });
      await store.update("sign_email_log", row.id, { status: "sent", attempts: (row.attempts || 0) + 1, sent_at: iso(), last_error: null });
      return { ok: true };
    } catch (error) {
      await store.update("sign_email_log", row.id, { status: "failed", attempts: (row.attempts || 0) + 1, last_error: String(error?.message || error).slice(0, 300) });
      if (row.agreement_id) await event(row.agreement_id, "email_failed", "system", "", { template: row.template });
      return { ok: false, error: "email_failed" };
    }
  }

  async function notifyAdmins(agreement, title, message) {
    const ids = await store.adminUserIds();
    if (ids.length) await store.notify(ids, { type: "agreement", title, message, href: `/admin?tab=agreements&id=${agreement.id}`, agreement_id: agreement.id });
  }

  async function issueToken(agreement, signer, days) {
    const settings = await loadSettings(store);
    const existing = await store.list("sign_tokens", { signer_id: signer.id });
    for (const t of existing) if (!t.revoked_at) await store.update("sign_tokens", t.id, { revoked_at: iso() });
    const raw = newToken();
    const expires = agreement.expires_at && new Date(agreement.expires_at) > now() ? agreement.expires_at : addDays(now(), days ?? settings.link_expiry_days);
    const row = await store.insert("sign_tokens", { agreement_id: agreement.id, signer_id: signer.id, token_hash: hashSecret(raw), expires_at: expires });
    return { raw, row, expires };
  }

  function deriveFor(kind, inputs, settings) {
    const def = KINDS[kind];
    if (!def) return { errors: ["Unknown agreement type."] };
    const { vars, errors, quote } = def.derive(inputs, { business: { ...BUSINESS, name: settings.legal_entity, cardExtraPercent: settings.card_extra_percent, initialPercent: settings.initial_percent, hostingCents: settings.hosting_default_cents } });
    if (errors?.length) return { errors };
    const rendered = renderTemplate(def.body, vars, def.computed);
    if (rendered.missing?.length) return { errors: [`Missing details: ${rendered.missing.join(", ")}`] };
    return { def, vars, quote, rendered };
  }

  const recipientOf = (def, inputs) => ({ name: String(inputs[def.nameKey] || "").trim(), email: String(inputs[def.emailKey] || "").trim().toLowerCase(), company: String(inputs[def.companyKey] || "").trim() });

  // ---------- admin: creating and editing ----------
  async function createDraft({ kind, inputs, actor }) {
    const settings = await loadSettings(store);
    const d = deriveFor(kind, inputs, settings);
    if (d.errors) return fail("invalid", d.errors.join(" "));
    const r = recipientOf(d.def, inputs);
    if (!r.name) return fail("invalid", "Recipient name is required.");
    if (!isValidEmail(r.email)) return fail("invalid", "A valid recipient email is required.");
    const reference = await store.nextReference(now());
    const agreement = await store.insert("sign_agreements", {
      reference, category: d.def.category, source: "template", kind, title: d.rendered.content.title, status: "draft", variables: inputs,
      content: d.rendered.content, content_hash: d.rendered.hash, recipient_name: r.name, recipient_email: r.email, company_name: r.company || null,
      project_value_cents: d.quote?.totalCents ?? null, currency: settings.currency, created_by: actor?.id || null, version: 1,
    });
    await event(agreement.id, "created", "admin", actor?.label || "Admin", { template_version: d.rendered.content.template_version || "" });
    return { ok: true, agreement };
  }

  async function updateDraft(id, { inputs, actor }) {
    const a = await store.get("sign_agreements", id);
    if (!a) return fail("not_found", "Agreement not found.");
    if (!["draft", "ready_to_send"].includes(a.status)) return fail("frozen", "This agreement has been sent and can no longer be edited. Cancel it and create a corrected copy instead.");
    const settings = await loadSettings(store);
    const d = deriveFor(a.kind, inputs, settings);
    if (d.errors) return fail("invalid", d.errors.join(" "));
    const r = recipientOf(d.def, inputs);
    if (!r.name || !isValidEmail(r.email)) return fail("invalid", "Recipient name and a valid email are required.");
    const updated = await store.update("sign_agreements", id, { variables: inputs, content: d.rendered.content, content_hash: d.rendered.hash, title: d.rendered.content.title, recipient_name: r.name, recipient_email: r.email, company_name: r.company || null, project_value_cents: d.quote?.totalCents ?? null, version: a.version + 1 }, { status: ["draft", "ready_to_send"] });
    if (!updated) return fail("frozen", "This agreement was sent while you were editing.");
    await event(id, "updated", "admin", actor?.label || "Admin");
    return { ok: true, agreement: updated };
  }

  async function createFromUpload({ title, category, pdfBytes, recipient, actor }) {
    if (!title?.trim()) return fail("invalid", "A title is required.");
    if (!isValidEmail(recipient?.email) || !recipient?.name?.trim()) return fail("invalid", "Recipient name and a valid email are required.");
    const head = Buffer.from(pdfBytes.slice(0, 5)).toString("latin1");
    if (head !== "%PDF-" || pdfBytes.length > 15 * 1024 * 1024) return fail("invalid", "Please upload a PDF file under 15 MB.");
    const reference = await store.nextReference(now());
    const sha = sha256Hex(Buffer.from(pdfBytes));
    const path = `originals/${reference}.pdf`;
    await store.putFile(path, pdfBytes);
    const agreement = await store.insert("sign_agreements", { reference, category: category === "partner" ? "partner" : "client", source: "upload", kind: "upload", title: title.trim(), status: "draft", variables: {}, content: null, content_hash: sha, upload_path: path, upload_sha256: sha, recipient_name: recipient.name.trim(), recipient_email: recipient.email.trim().toLowerCase(), currency: "CAD", created_by: actor?.id || null, version: 1 });
    await store.insert("sign_documents", { agreement_id: agreement.id, kind: "original", storage_path: path, sha256: sha, size_bytes: pdfBytes.length });
    await event(agreement.id, "created", "admin", actor?.label || "Admin", { source: "upload" });
    return { ok: true, agreement };
  }

  async function duplicate(id, actor) {
    const a = await store.get("sign_agreements", id);
    if (!a) return fail("not_found", "Agreement not found.");
    if (a.source !== "template") return fail("invalid", "Only template agreements can be duplicated.");
    return createDraft({ kind: a.kind, inputs: a.variables, actor });
  }

  // ---------- admin: sending ----------
  async function ensureSigners(a, settings) {
    let recipient = await store.find("sign_signers", { agreement_id: a.id, role: "recipient" });
    if (!recipient) recipient = await store.insert("sign_signers", { agreement_id: a.id, role: "recipient", name: a.recipient_name, email: a.recipient_email, title: null });
    let milink = await store.find("sign_signers", { agreement_id: a.id, role: "milink" });
    if (!milink) milink = await store.insert("sign_signers", { agreement_id: a.id, role: "milink", name: settings.display_name, email: settings.milink_email, title: settings.rep_title });
    return { recipient, milink };
  }

  async function send(id, actor) {
    const a = await store.get("sign_agreements", id);
    if (!a) return fail("not_found", "Agreement not found.");
    if (!["draft", "ready_to_send"].includes(a.status)) return fail("invalid_state", "This agreement was already sent.");
    if (!isValidEmail(a.recipient_email)) return fail("invalid", "The recipient email is not valid.");
    const settings = await loadSettings(store);
    let patch = {};
    if (a.source === "template") {
      const d = deriveFor(a.kind, a.variables, settings);
      if (d.errors) return fail("invalid", d.errors.join(" "));
      patch = { content: d.rendered.content, content_hash: d.rendered.hash, title: d.rendered.content.title };
    }
    const expires = addDays(now(), settings.link_expiry_days);
    const sent = await store.update("sign_agreements", id, { ...patch, status: "sent", sent_at: iso(), expires_at: expires }, { status: ["draft", "ready_to_send"] });
    if (!sent) return fail("invalid_state", "This agreement was already sent.");
    const { recipient } = await ensureSigners(sent, settings);
    const member = await store.profileByEmail(sent.recipient_email);
    if (member && sent.category === "client") await store.update("sign_agreements", id, { client_id: member.id }, {});
    const token = await issueToken(sent, recipient, settings.link_expiry_days);
    await event(id, "sent", "admin", actor?.label || "Admin", { to: maskEmail(sent.recipient_email), portal_member: Boolean(member) });
    await mail(sent, "invitation", sent.recipient_email, { link: link(token.raw) }, { dedupe: `invite:${id}:${token.row.id}`, keepPayload: false });
    if (member) await store.notify([member.id], { type: "agreement", title: "Agreement ready to sign", message: sent.title, href: "/portal?tab=agreements", agreement_id: id });
    return { ok: true, agreement: await store.get("sign_agreements", id), portalMember: Boolean(member) };
  }

  async function regenerate(id, actor, kind) {
    const a = await store.get("sign_agreements", id);
    if (!a) return fail("not_found", "Agreement not found.");
    if (!OPEN.includes(a.status)) return fail("invalid_state", "Only agreements waiting for the recipient's signature can be resent.");
    const settings = await loadSettings(store);
    const { recipient } = await ensureSigners(a, settings);
    const fresh = a.expires_at && new Date(a.expires_at) > now() ? a : await store.update("sign_agreements", id, { expires_at: addDays(now(), settings.link_expiry_days) }, {});
    const token = await issueToken(fresh, recipient, settings.link_expiry_days);
    if (kind === "link") {
      await event(id, "link_copied", "admin", actor?.label || "Admin");
      return { ok: true, link: link(token.raw) };
    }
    await event(id, kind === "reminder" ? "reminder" : "resent", "admin", actor?.label || "Admin");
    await mail(fresh, kind === "reminder" ? "reminder" : "invitation", fresh.recipient_email, { link: link(token.raw) }, { dedupe: `${kind}:${id}:${token.row.id}`, keepPayload: false });
    return { ok: true };
  }
  const resend = (id, actor) => regenerate(id, actor, "invitation");
  const remind = (id, actor) => regenerate(id, actor, "reminder");
  const copyLink = (id, actor) => regenerate(id, actor, "link");

  async function revokeAll(agreementId) {
    for (const t of await store.list("sign_tokens", { agreement_id: agreementId })) if (!t.revoked_at) await store.update("sign_tokens", t.id, { revoked_at: iso() });
  }

  async function cancel(id, actor, reason = "") {
    const a = await store.get("sign_agreements", id);
    if (!a) return fail("not_found", "Agreement not found.");
    const cancelled = await store.update("sign_agreements", id, { status: "cancelled", cancelled_at: iso() }, { status: ["draft", "ready_to_send", "sent", "viewed", "awaiting_milink"] });
    if (!cancelled) return fail("invalid_state", "This agreement can no longer be cancelled.");
    await revokeAll(id);
    await event(id, "cancelled", "admin", actor?.label || "Admin", { reason: String(reason).slice(0, 300) });
    if (a.sent_at) await mail(cancelled, "cancelled", cancelled.recipient_email, {}, { dedupe: `cancelled:${id}` });
    return { ok: true, agreement: cancelled };
  }

  const DELETABLE = ["draft", "ready_to_send", "cancelled", "declined", "expired", "completed"];
  /** "Delete" hides the agreement everywhere. The row, its audit trail and its files stay in the database. */
  async function remove(id, actor, { confirmReference } = {}) {
    const a = await store.get("sign_agreements", id);
    if (!a || a.deleted_at) return fail("not_found", "Agreement not found.");
    if (!DELETABLE.includes(a.status)) return fail("invalid_state", "This agreement is still out for signature. Cancel it first, then delete it.");
    if (a.status === "completed" && String(confirmReference || "").trim().toUpperCase() !== String(a.reference).toUpperCase()) return fail("confirm_required", `Type the agreement number (${a.reference}) to delete a signed agreement.`);
    await event(id, "deleted", "admin", actor?.label || "Admin", { status_at_deletion: a.status });
    try {
      await store.update("sign_agreements", id, { deleted_at: iso() }, {});
    } catch (error) {
      if (/deleted_at/.test(String(error?.message))) return fail("setup_needed", "Delete needs a one-time database update (supabase/milink_sign_v2.sql). Run it in Supabase, then try again.");
      throw error;
    }
    return { ok: true };
  }

  async function archive(id, actor) {
    const a = await store.get("sign_agreements", id);
    if (!a) return fail("not_found", "Agreement not found.");
    if (!["completed", "cancelled", "declined", "expired", "draft"].includes(a.status)) return fail("invalid_state", "Only finished or unused agreements can be archived.");
    await store.update("sign_agreements", id, { archived_at: iso() }, {});
    await event(id, "archived", "admin", actor?.label || "Admin");
    return { ok: true };
  }

  // ---------- guest: the signing page ----------
  async function resolveToken(raw) {
    if (typeof raw !== "string" || raw.length < 20 || raw.length > 100) return GENERIC;
    const tokenRow = await store.find("sign_tokens", { token_hash: hashSecret(raw) });
    if (!tokenRow || tokenRow.revoked_at) return GENERIC;
    const agreement = await store.get("sign_agreements", tokenRow.agreement_id);
    const signer = await store.get("sign_signers", tokenRow.signer_id);
    if (!agreement || !signer || agreement.deleted_at) return GENERIC;
    if (agreement.status === "cancelled") return fail("cancelled", "This agreement was cancelled by Milink.");
    if (agreement.status === "declined") return fail("declined", "This agreement was declined.");
    if (agreement.status === "expired" || new Date(tokenRow.expires_at) < now()) return fail("expired", "This signing link has expired. Please ask Milink for a new one.");
    return { ok: true, tokenRow, agreement, signer };
  }

  async function publicInfo(raw) {
    const r = await resolveToken(raw);
    if (!r.ok) return r;
    const { agreement, signer } = r;
    const done = !OPEN.includes(agreement.status);
    return { ok: true, title: agreement.title, reference: agreement.reference, category: agreement.category, maskedEmail: maskEmail(signer.email), status: done ? "signed" : "open", signedAt: signer.signed_at || null, completed: agreement.status === "completed" };
  }

  async function requestOtp(raw) {
    const r = await resolveToken(raw);
    if (!r.ok) return r;
    if (!OPEN.includes(r.agreement.status)) return fail("already_signed", "This agreement has already been signed.");
    const recent = (await store.list("sign_otps", { token_id: r.tokenRow.id })).filter((o) => new Date(o.created_at) > new Date(now().getTime() - 3600000));
    if (recent.length >= 5) return fail("rate_limited", "Too many codes requested. Please wait an hour and try again.");
    const settings = await loadSettings(store);
    const code = newOtp();
    const otp = await store.insert("sign_otps", { token_id: r.tokenRow.id, code_hash: hashSecret(`${r.tokenRow.id}:${code}`), expires_at: new Date(now().getTime() + settings.otp_minutes * 60000).toISOString(), attempts: 0 });
    await event(r.agreement.id, "otp_requested", "recipient", r.signer.name, { to: maskEmail(r.signer.email) });
    await mail(r.agreement, "otp", r.signer.email, { code, link: link(raw) }, { dedupe: `otp:${otp.id}`, keepPayload: false });
    return { ok: true, maskedEmail: maskEmail(r.signer.email) };
  }

  async function verifyOtp(raw, code) {
    const r = await resolveToken(raw);
    if (!r.ok) return r;
    if (!/^\d{6}$/.test(String(code || ""))) return fail("bad_code", "Enter the 6-digit code from your email.");
    const otps = (await store.list("sign_otps", { token_id: r.tokenRow.id })).filter((o) => !o.consumed_at && new Date(o.expires_at) > now());
    const otp = otps[0];
    if (!otp) return fail("no_code", "That code has expired. Request a new one.");
    if (otp.attempts >= 5) return fail("locked", "Too many wrong attempts. Request a new code.");
    await store.update("sign_otps", otp.id, { attempts: otp.attempts + 1 }, {});
    if (!safeEqualHex(otp.code_hash, hashSecret(`${r.tokenRow.id}:${code}`))) {
      await event(r.agreement.id, "otp_failed", "recipient", r.signer.name);
      return fail("bad_code", "That code is not correct.");
    }
    const consumed = await store.update("sign_otps", otp.id, { consumed_at: iso() }, { consumed_at: null });
    if (!consumed) return fail("bad_code", "That code was already used.");
    const settings = await loadSettings(store);
    const sessionId = newSessionId();
    await store.insert("sign_sessions", { token_id: r.tokenRow.id, session_hash: hashSecret(sessionId), expires_at: new Date(now().getTime() + settings.session_hours * 3600000).toISOString() });
    if (!r.signer.email_verified_at) await store.update("sign_signers", r.signer.id, { email_verified_at: iso() }, {});
    await store.update("sign_tokens", r.tokenRow.id, { last_used_at: iso() }, {});
    await event(r.agreement.id, "email_verified", "recipient", r.signer.name);
    return { ok: true, session: sessionId };
  }

  async function requireSession(raw, sessionId) {
    const r = await resolveToken(raw);
    if (!r.ok) return r;
    if (!sessionId) return fail("unverified", "Please verify your email first.");
    const s = await store.find("sign_sessions", { session_hash: hashSecret(sessionId), token_id: r.tokenRow.id });
    if (!s || new Date(s.expires_at) < now()) return fail("unverified", "Your verification expired. Please verify your email again.");
    return r;
  }

  const signatureOf = async (s) => ({ name: s.signed_name || s.name, signedAt: s.signed_at, method: s.signature_method, imageBytes: s.signature_path ? await store.getFile(s.signature_path) : null });

  /** Signatures recorded so far, in the shape the PDF renderer expects. */
  async function signaturesSoFar(agreementId) {
    const signers = await store.list("sign_signers", { agreement_id: agreementId });
    const out = {};
    for (const role of ["recipient", "milink"]) {
      const signer = signers.find((x) => x.role === role);
      if (signer?.signed_at) out[role] = await signatureOf(signer);
    }
    return out;
  }
  /** A real full name: at least two words that each contain letters (initials such as "J. Smith" are fine). */
  const isFullName = (value) => {
    const name = String(value || "").trim();
    return name.length >= 3 && name.length <= 120 && name.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length >= 2;
  };
  const NAME_MESSAGE = "Please type your full legal name: first and last name.";

  /** Agreements with the non-refundable deposit clause need a separate confirmation from the signer. */
  const depositTerms = (a) => a?.content?.sections?.find((x) => x.id === "deposit")?.blocks?.[0]?.text || "";

  async function currentPdf(a, settings, signatures) {
    const parties = { recipient: { name: a.recipient_name, email: a.recipient_email, title_line: a.company_name || "", heading: a.category === "partner" ? "Partner" : "Client" }, milink: { name: "", title_line: settings.rep_title, email: settings.milink_email } };
    if (a.source === "upload") {
      const base = await store.getFile(a.upload_path);
      return appendSignaturePage({ baseBytes: base, title: a.title, reference: a.reference, parties, signatures, createdAt: a.sent_at || a.created_at, docHash: a.content_hash });
    }
    return renderAgreementPdf({ content: a.content, reference: a.reference, parties, signatures, createdAt: a.sent_at || a.created_at, docHash: a.content_hash });
  }

  async function getDocument(raw, sessionId, meta = {}) {
    const r = await requireSession(raw, sessionId);
    if (!r.ok) return r;
    const { agreement, signer } = r;
    const settings = await loadSettings(store);
    if (OPEN.includes(agreement.status)) {
      const first = !agreement.first_viewed_at;
      await store.update("sign_agreements", agreement.id, { last_viewed_at: iso(), ...(first ? { first_viewed_at: iso() } : {}), ...(agreement.status === "sent" ? { status: "viewed" } : {}) }, { status: OPEN });
      const last = (await store.listEvents(agreement.id)).filter((e) => e.event_type === "viewed").pop();
      if (!last || now() - new Date(last.created_at) > 600000) await event(agreement.id, "viewed", "recipient", signer.name, { ip: meta.ip || null });
    }
    const pdf = await currentPdf(agreement, settings, await signaturesSoFar(agreement.id));
    const pageCount = (await PDFDocument.load(pdf)).getPageCount();
    const fields = { pageIndex: pageCount - 1, page: SIGNATURE_LAYOUT.page, ...SIGNATURE_LAYOUT.recipient };
    return { ok: true, fields, depositTerms: depositTerms(agreement), title: agreement.title, reference: agreement.reference, content: agreement.content, source: agreement.source, docHash: agreement.content_hash, signerName: signer.name, signerEmail: signer.email, alreadySigned: Boolean(signer.signed_at), pdf };
  }

  async function saveSignature(a, role, dataUrl) {
    const bytes = decodeSignaturePng(dataUrl);
    if (!bytes) return null;
    await store.putFile(`signatures/${a.id}/${role}.png`, bytes);
    return { bytes, path: `signatures/${a.id}/${role}.png` };
  }

  async function signAsRecipient(raw, sessionId, { typedName, signature, consent, depositAck, ip, userAgent }) {
    const r = await requireSession(raw, sessionId);
    if (!r.ok) return r;
    const { agreement, signer } = r;
    if (!OPEN.includes(agreement.status)) return fail("already_signed", "This agreement has already been signed.");
    if (consent !== true) return fail("consent", "Please confirm that you agree to sign electronically.");
    if (depositTerms(agreement) && depositAck !== true) return fail("deposit_ack", "Please confirm the deposit and cancellation terms before signing.");
    const name = String(typedName || "").trim();
    if (!isFullName(name)) return fail("name", NAME_MESSAGE);
    let method = "type";
    let sig = null;
    if (signature?.method === "draw") {
      sig = await saveSignature(agreement, "recipient", signature.dataUrl);
      if (!sig) return fail("signature", "The drawn signature could not be read. Please draw it again or type it.");
      method = "draw";
    }
    const signed = await store.update("sign_signers", signer.id, { consent_at: iso(), signed_at: iso(), signature_method: method, signature_path: sig?.path || null, signed_name: name, doc_hash_at_signing: agreement.content_hash, ip: ip || null, user_agent: String(userAgent || "").slice(0, 300) }, { signed_at: null });
    if (!signed) return fail("already_signed", "This agreement has already been signed.");
    const moved = await store.update("sign_agreements", agreement.id, { status: "awaiting_milink", recipient_signed_at: signed.signed_at }, { status: OPEN });
    if (!moved) return fail("invalid_state", "This agreement can no longer be signed.");
    await event(agreement.id, "recipient_signed", "recipient", name, { method, deposit_terms_acknowledged: Boolean(depositTerms(agreement)), template_version: agreement.content?.template_version || "" });
    await mail(moved, "recipient_signed", moved.recipient_email, {}, { dedupe: `recipient_signed:${agreement.id}` });
    const settings = await loadSettings(store);
    for (const to of settings.notify_emails) await mail(moved, "milink_signature_required", to, { recipientName: name }, { dedupe: `needs_milink:${agreement.id}:${to}` });
    await notifyAdmins(moved, "Signature required", `${name} signed ${moved.title}. Your countersignature is needed.`);
    return { ok: true };
  }

  /** The signature page exactly as it will look after signing, for the live preview. Nothing is recorded. */
  async function signaturePreview(raw, sessionId, { typedName, signature } = {}) {
    const r = await requireSession(raw, sessionId);
    if (!r.ok) return r;
    const { agreement } = r;
    if (!OPEN.includes(agreement.status)) return fail("already_signed", "This agreement has already been signed.");
    const name = String(typedName || "").trim();
    if (!isFullName(name)) return fail("name", NAME_MESSAGE);
    let method = "type";
    let imageBytes = null;
    if (signature?.method === "draw") {
      imageBytes = decodeSignaturePng(signature.dataUrl);
      if (!imageBytes) return fail("signature", "The drawn signature could not be read. Please draw it again or type it.");
      method = "draw";
    }
    const pdf = await currentPdf(agreement, await loadSettings(store), { recipient: { name, signedAt: iso(), method, imageBytes } });
    return { ok: true, pdf: await lastPageOnly(pdf) };
  }

  async function decline(raw, sessionId, reason = "") {
    const r = await requireSession(raw, sessionId);
    if (!r.ok) return r;
    const settings = await loadSettings(store);
    const done = await store.update("sign_agreements", r.agreement.id, { status: "declined", declined_at: iso(), decline_reason: String(reason).slice(0, 500) }, { status: OPEN });
    if (!done) return fail("invalid_state", "This agreement can no longer be declined.");
    await revokeAll(r.agreement.id);
    await event(r.agreement.id, "declined", "recipient", r.signer.name, { reason: String(reason).slice(0, 500) });
    for (const to of settings.notify_emails) await mail(done, "declined", to, { reason: String(reason).slice(0, 500), recipientName: r.signer.name }, { dedupe: `declined:${done.id}:${to}` });
    await notifyAdmins(done, "Agreement declined", `${r.signer.name} declined ${done.title}.`);
    return { ok: true };
  }

  // ---------- admin: countersign and finalize ----------
  async function countersign(id, { actor, signature, name }) {
    const a = await store.get("sign_agreements", id);
    if (!a) return fail("not_found", "Agreement not found.");
    if (a.status === "completed") return { ok: true, agreement: a, already: true };
    if (a.status !== "awaiting_milink") return fail("invalid_state", "This agreement is not waiting for the Milink signature.");
    const settings = await loadSettings(store);
    const signer = await store.find("sign_signers", { agreement_id: id, role: "milink" });
    if (!signer) return fail("invalid_state", "The agreement has no Milink signer.");
    if (!signer.signed_at) {
      let method = "type";
      let sig = null;
      if (signature?.method === "draw") {
        sig = await saveSignature(a, "milink", signature.dataUrl);
        if (!sig) return fail("signature", "The drawn signature could not be read.");
        method = "draw";
      }
      const signed = await store.update("sign_signers", signer.id, { consent_at: iso(), signed_at: iso(), signature_method: method, signature_path: sig?.path || null, signed_name: String(name || settings.display_name).trim(), doc_hash_at_signing: a.content_hash, user_id: actor?.id || null }, { signed_at: null });
      if (signed) {
        await store.update("sign_agreements", id, { milink_signed_at: signed.signed_at }, {});
        await event(id, "milink_signed", "admin", actor?.label || "Admin", { method });
      }
    }
    return finalize(id);
  }

  async function finalize(id) {
    const a = await store.get("sign_agreements", id);
    if (!a) return fail("not_found", "Agreement not found.");
    if (a.status === "completed") return { ok: true, agreement: a, already: true };
    const settings = await loadSettings(store);
    const signers = await store.list("sign_signers", { agreement_id: id });
    const rec = signers.find((s) => s.role === "recipient");
    const mil = signers.find((s) => s.role === "milink");
    if (!rec?.signed_at || !mil?.signed_at) return fail("invalid_state", "Both signatures are needed first.");
    const finalBytes = await currentPdf(a, settings, { recipient: await signatureOf(rec), milink: await signatureOf(mil) });
    const finalHash = sha256Hex(Buffer.from(finalBytes));
    const events = await store.listEvents(id);
    const certBytes = await renderCertificatePdf({
      reference: a.reference, title: a.title, status: "Completed", docHash: a.content_hash, finalHash,
      signers: [rec, mil].map((s) => ({ role: s.role === "recipient" ? (a.category === "partner" ? "Partner" : "Client") : "Milink", name: s.signed_name || s.name, email: s.email, verifiedAt: s.email_verified_at, signedAt: s.signed_at, method: s.signature_method })),
      events: events.map((e) => ({ seq: e.seq, at: e.created_at, label: EVENT_LABELS[e.event_type] || e.event_type, actor: e.actor_label || e.actor_type })),
      createdAt: a.created_at, generatedAt: iso(),
    });
    const finalPath = `final/${a.reference}.pdf`;
    const certPath = `certificates/${a.reference}-certificate.pdf`;
    await store.putFile(finalPath, finalBytes);
    await store.putFile(certPath, certBytes);
    const completed = await store.update("sign_agreements", id, { status: "completed", completed_at: iso(), final_pdf_path: finalPath, final_sha256: finalHash, certificate_path: certPath }, { status: "awaiting_milink" });
    if (!completed) return fail("invalid_state", "This agreement was already finalized.");
    await store.insert("sign_documents", { agreement_id: id, kind: "final", storage_path: finalPath, sha256: finalHash, size_bytes: finalBytes.length });
    await store.insert("sign_documents", { agreement_id: id, kind: "certificate", storage_path: certPath, sha256: sha256Hex(Buffer.from(certBytes)), size_bytes: certBytes.length });
    await event(id, "completed", "system", "Milink Sign");
    await event(id, "final_generated", "system", "Milink Sign");
    // One attachment only: the agreement with both signatures. The certificate stays available to the admin for download.
    const attachments = [{ filename: `${a.reference}-signed-agreement.pdf`, bytes: finalBytes, path: finalPath }];
    await mail(completed, "completed", completed.recipient_email, { completedAt: completed.completed_at, href: completed.client_id ? `${appUrl}/portal?tab=agreements` : undefined }, { attachments, dedupe: `completed:${id}:recipient`, keepPayload: false });
    for (const to of settings.notify_emails) await mail(completed, "completed", to, { completedAt: completed.completed_at }, { attachments, dedupe: `completed:${id}:${to}`, keepPayload: false });
    await notifyAdmins(completed, "Agreement completed", `${completed.title} is fully signed.`);
    if (completed.client_id) await store.notify([completed.client_id], { type: "agreement", title: "Signed agreement available", message: completed.title, href: "/portal?tab=agreements", agreement_id: id });
    return { ok: true, agreement: completed };
  }

  // ---------- background upkeep ----------
  async function sweep() {
    const settings = await loadSettings(store);
    const open = await store.list("sign_agreements", { status: OPEN });
    const out = { expired: 0, reminded: 0 };
    for (const a of open) {
      if (a.expires_at && new Date(a.expires_at) < now()) {
        const done = await store.update("sign_agreements", a.id, { status: "expired" }, { status: OPEN });
        if (done) {
          await revokeAll(a.id);
          await event(a.id, "expired", "system", "Milink Sign");
          await mail(done, "expired", done.recipient_email, {}, { dedupe: `expired:${a.id}` });
          for (const to of settings.notify_emails) await mail(done, "expired", to, {}, { dedupe: `expired:${a.id}:${to}` });
          out.expired += 1;
        }
        continue;
      }
      for (const day of settings.reminder_days || []) {
        if (a.sent_at && now() >= new Date(new Date(a.sent_at).getTime() + day * 86400000)) {
          const key = `reminder-auto:${a.id}:${day}`;
          const seen = (await store.list("sign_email_log", { agreement_id: a.id, template: "reminder" })).some((e) => e.dedupe_key === key);
          if (!seen) {
            const signer = await store.find("sign_signers", { agreement_id: a.id, role: "recipient" });
            const token = await issueToken(a, signer, settings.link_expiry_days);
            await mail(a, "reminder", a.recipient_email, { link: link(token.raw) }, { dedupe: key, keepPayload: false });
            await event(a.id, "reminder", "system", "Milink Sign", { day });
            out.reminded += 1;
          }
        }
      }
    }
    out.retried = (await retryFailedEmails()).retried;
    return out;
  }

  async function retryFailedEmails() {
    const failed = (await store.list("sign_email_log", { status: "failed" })).filter((e) => (e.attempts || 0) < 5 && e.payload);
    const settings = await loadSettings(store);
    let retried = 0;
    for (const row of failed) {
      const files = [];
      for (const p of row.payload.attachments || []) {
        const bytes = await store.getFile(p);
        if (bytes) files.push({ filename: p.split("/").pop(), bytes, path: p });
      }
      const res = await deliver(row, { subject: row.subject, html: row.payload.html, text: row.payload.text }, files, settings);
      if (res.ok) retried += 1;
    }
    return { retried };
  }

  // ---------- read models ----------
  async function list({ category, status, search, archived = false } = {}) {
    const where = {};
    if (category) where.category = category;
    if (status) where.status = status;
    let rows = await store.list("sign_agreements", where);
    rows = rows.filter((r) => !r.deleted_at && (archived ? Boolean(r.archived_at) : !r.archived_at));
    if (search) {
      const q = String(search).toLowerCase();
      rows = rows.filter((r) => [r.reference, r.title, r.recipient_name, r.recipient_email, r.company_name].some((v) => String(v || "").toLowerCase().includes(q)));
    }
    return rows.map(({ content, ...rest }) => rest);
  }

  async function detail(id) {
    const agreement = await store.get("sign_agreements", id);
    if (!agreement || agreement.deleted_at) return null;
    return {
      agreement,
      signers: (await store.list("sign_signers", { agreement_id: id })).map(({ ip, user_agent, ...s }) => s),
      events: (await store.listEvents(id)).map((e) => ({ ...e, label: EVENT_LABELS[e.event_type] || e.event_type })),
      emails: (await store.list("sign_email_log", { agreement_id: id })).map(({ payload, ...e }) => e),
      documents: await store.list("sign_documents", { agreement_id: id }),
    };
  }

  async function dashboard() {
    const all = (await store.list("sign_agreements", {})).filter((r) => !r.archived_at && !r.deleted_at);
    const count = (...s) => all.filter((r) => s.includes(r.status)).length;
    return { drafts: count("draft", "ready_to_send"), awaitingRecipient: count("sent", "viewed"), awaitingMilink: count("awaiting_milink"), completed: count("completed"), declined: count("declined"), expired: count("expired"), cancelled: count("cancelled"), total: all.length, needsAttention: count("awaiting_milink", "declined", "expired") };
  }

  async function downloadUrl(id, kind) {
    const a = await store.get("sign_agreements", id);
    if (!a) return null;
    const path = { final: a.final_pdf_path, certificate: a.certificate_path, original: a.upload_path }[kind];
    return path ? store.signedUrl(path, 120) : null;
  }

  async function previewPdf(id) {
    const a = await store.get("sign_agreements", id);
    if (!a || a.deleted_at) return null;
    // Fully signed: show the stored signed copy itself.
    if (a.status === "completed" && a.final_pdf_path) { const saved = await store.getFile(a.final_pdf_path); if (saved) return saved; }
    // Otherwise show whatever has been signed so far (name, signature and date), blank lines for the rest.
    const signatures = await signaturesSoFar(id);
    return currentPdf(a, await loadSettings(store), signatures);
  }

  /** Checks an uploaded PDF against the fingerprints Milink Sign recorded when it generated the signed copy. */
  async function verifyPdf(bytes) {
    const hash = sha256Hex(Buffer.from(bytes));
    const doc = await store.find("sign_documents", { sha256: hash });
    if (!doc) return { ok: true, match: false, hash };
    const a = await store.get("sign_agreements", doc.agreement_id);
    return { ok: true, match: true, hash, kind: doc.kind, reference: a?.reference, title: a?.title, status: a?.status, completedAt: a?.completed_at };
  }

  // ---------- portal members ----------
  async function listForMember(userId, email) {
    const rows = await store.list("sign_agreements", {});
    return rows
      .filter((r) => r.status !== "draft" && r.status !== "ready_to_send" && !r.archived_at && !r.deleted_at && (r.client_id === userId || String(r.recipient_email).toLowerCase() === String(email).toLowerCase()))
      .map(({ content, variables, ...r }) => r);
  }
  async function ownedBy(userId, email, id) {
    const a = await store.get("sign_agreements", id);
    if (!a || a.status === "draft" || a.deleted_at) return null;
    return a.client_id === userId || String(a.recipient_email).toLowerCase() === String(email).toLowerCase() ? a : null;
  }
  async function memberLink(userId, email, id) {
    const a = await ownedBy(userId, email, id);
    if (!a || !OPEN.includes(a.status)) return fail("not_available", "This agreement is not waiting for your signature.");
    return regenerate(id, { label: "Portal member" }, "link");
  }
  async function memberDownload(userId, email, id, kind) {
    const a = await ownedBy(userId, email, id);
    if (!a || a.status !== "completed") return null;
    return downloadUrl(id, kind === "certificate" ? "certificate" : "final");
  }

  return { createDraft, updateDraft, createFromUpload, duplicate, send, resend, remind, copyLink, cancel, archive, remove, resolveToken, publicInfo, requestOtp, verifyOtp, getDocument, signAsRecipient, signaturePreview, decline, countersign, finalize, sweep, retryFailedEmails, list, detail, dashboard, downloadUrl, previewPdf, verifyPdf, listForMember, memberLink, memberDownload, EVENT_LABELS };
}
