import test from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../../src/lib/sign/store-memory.js";
import { createWorkflow } from "../../src/lib/sign/workflow.js";
import { sha256Hex } from "../../src/lib/sign/tokens.js";

process.env.SIGN_TOKEN_PEPPER = "test-pepper";
// 1x1 transparent PNG padded past the 100-byte minimum with a text chunk
const PNG = "data:image/png;base64," + Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082", "hex"), Buffer.alloc(120, 1)]).toString("base64");

const CLIENT = { client_legal_name: "Jane Doe", client_email: "jane@example.com", client_company: "Doe Bakery Inc.", project_name: "Doe Bakery Website", package: "professional", development_price: "699.00", features: "Contact form\nGoogle Maps", hosting_mode: "milink_hosting_domain", hosting_price: "100", payment_methods: ["etransfer"] };
const PARTNER = { partner_legal_name: "Sam Partner", partner_company: "Kinsamora Digital", partner_email: "sam@example.com", effective_date: "2026-12-09", payment_method: "etransfer" };

function setup() {
  const store = new MemoryStore();
  store.profiles.push({ id: "admin-1", email: "info@milink.ca", role: "admin" });
  const sent = [];
  let clock = new Date("2026-12-10T15:00:00Z");
  const mailer = { fail: false, async send(m) { if (mailer.fail) throw new Error("smtp down"); sent.push(m); } };
  const wf = createWorkflow({ store, mailer, appUrl: "https://milink.ca", now: () => clock });
  return { store, sent, mailer, wf, tick: (ms) => (clock = new Date(clock.getTime() + ms)) };
}
const tokenFrom = (sent) => /\/sign\/([\w-]+)/.exec(sent.filter((m) => /Signature Required/.test(m.subject)).pop().text)[1];
const codeFrom = (sent) => /code is (\d{6})/.exec(sent.filter((m) => /verification code/.test(m.subject)).pop().text)[1];

async function toSigned(ctx, inputs = CLIENT, kind = "client_website") {
  const { wf, sent } = ctx;
  const d = await wf.createDraft({ kind, inputs, actor: { label: "Admin" } });
  assert.ok(d.ok, d.message);
  const s = await wf.send(d.agreement.id, { label: "Admin" });
  assert.ok(s.ok, s.message);
  const raw = tokenFrom(sent);
  assert.ok((await wf.requestOtp(raw)).ok);
  const v = await wf.verifyOtp(raw, codeFrom(sent));
  assert.ok(v.ok);
  return { id: d.agreement.id, raw, session: v.session };
}

test("full flow: client signs, Milink countersigns, final PDF + certificate + emails", async () => {
  const ctx = setup();
  const { wf, sent, store } = ctx;
  const { id, raw, session } = await toSigned(ctx);
  const doc = await wf.getDocument(raw, session);
  assert.ok(doc.ok && doc.pdf.length > 5000);
  const r = await wf.signAsRecipient(raw, session, { typedName: "Jane Doe", signature: { method: "draw", dataUrl: PNG }, consent: true, depositAck: true, ip: "1.2.3.4", userAgent: "test" });
  assert.ok(r.ok, r.message);
  assert.equal((await store.get("sign_agreements", id)).status, "awaiting_milink");
  assert.ok(sent.some((m) => m.to === "jane@example.com" && /You signed/.test(m.subject)));
  assert.ok(sent.some((m) => m.to === "info@milink.ca" && /Milink signature required/.test(m.subject)));
  const c = await wf.countersign(id, { actor: { id: "admin-1", label: "Admin" }, signature: { method: "type" }, name: "Milink Digital Agency" });
  assert.ok(c.ok, c.message);
  const a = await store.get("sign_agreements", id);
  assert.equal(a.status, "completed");
  const final = await store.getFile(a.final_pdf_path);
  assert.equal(sha256Hex(Buffer.from(final)), a.final_sha256);
  const done = sent.filter((m) => /Completed/.test(m.subject));
  assert.equal(done.length, 2);
  assert.ok(done.every((m) => m.attachments.length === 1 && /signed-agreement\.pdf$/.test(m.attachments[0].filename)));
  assert.equal((await wf.verifyPdf(final)).match, true);
  const tampered = Buffer.from(final); tampered[tampered.length - 20] ^= 0xff;
  assert.equal((await wf.verifyPdf(tampered)).match, false);
  const events = await store.listEvents(id);
  assert.ok(events.length >= 8);
  assert.equal(new Set(events.map((e) => e.seq)).size, events.length);
});

test("partner agreement works end to end", async () => {
  const ctx = setup();
  const { id, raw, session } = await toSigned(ctx, PARTNER, "partner_sales");
  const { wf } = ctx;
  assert.ok((await wf.signAsRecipient(raw, session, { typedName: "Sam Partner", consent: true, depositAck: true })).ok);
  assert.ok((await wf.countersign(id, { actor: { id: "admin-1" }, name: "Milink Digital Agency" })).ok);
  assert.equal((await wf.dashboard()).completed, 1);
});

test("signing needs OTP session, consent and a name; double signing is blocked", async () => {
  const ctx = setup();
  const { wf } = ctx;
  const { raw, session } = await toSigned(ctx);
  assert.equal((await wf.signAsRecipient(raw, "forged-session", { typedName: "Jane Doe", consent: true, depositAck: true })).code, "unverified");
  assert.equal((await wf.signAsRecipient(raw, session, { typedName: "Jane Doe", consent: false })).code, "consent");
  assert.equal((await wf.signAsRecipient(raw, session, { typedName: "J", consent: true, depositAck: true })).code, "name");
  assert.equal((await wf.signAsRecipient(raw, session, { typedName: "Jane Doe", signature: { method: "draw", dataUrl: "data:image/png;base64,AAAA" }, consent: true, depositAck: true })).code, "signature");
  const results = await Promise.all([1, 2, 3].map(() => wf.signAsRecipient(raw, session, { typedName: "Jane Doe", consent: true, depositAck: true })));
  assert.equal(results.filter((x) => x.ok).length, 1);
});

test("OTP: wrong codes lock out, old codes expire, links expire and can be revoked", async () => {
  const ctx = setup();
  const { wf, sent, tick, store } = ctx;
  const d = await wf.createDraft({ kind: "client_website", inputs: CLIENT });
  await wf.send(d.agreement.id);
  const raw = tokenFrom(sent);
  await wf.requestOtp(raw);
  const good = codeFrom(sent);
  const bad = good === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) assert.equal((await wf.verifyOtp(raw, bad)).code, "bad_code");
  assert.equal((await wf.verifyOtp(raw, good)).code, "locked");
  tick(11 * 60000);
  assert.equal((await wf.verifyOtp(raw, good)).code, "no_code");
  assert.equal((await wf.resolveToken("x".repeat(43))).code, "invalid_link");
  // resend revokes the old link
  await wf.resend(d.agreement.id);
  assert.equal((await wf.resolveToken(raw)).code, "invalid_link");
  // after the expiry date the sweep expires it
  tick(15 * 86400000);
  const sw = await wf.sweep();
  assert.equal(sw.expired, 1);
  assert.equal((await store.get("sign_agreements", d.agreement.id)).status, "expired");
});

test("sent agreements are frozen; cancel blocks the link; decline notifies", async () => {
  const ctx = setup();
  const { wf, sent, store } = ctx;
  const d = await wf.createDraft({ kind: "client_website", inputs: CLIENT });
  assert.ok((await wf.updateDraft(d.agreement.id, { inputs: { ...CLIENT, development_price: "799.00" } })).ok);
  await wf.send(d.agreement.id);
  assert.equal((await wf.updateDraft(d.agreement.id, { inputs: CLIENT })).code, "frozen");
  const raw = tokenFrom(sent);
  await wf.requestOtp(raw);
  const { session } = await wf.verifyOtp(raw, codeFrom(sent));
  assert.ok((await wf.decline(raw, session, "Too expensive")).ok);
  assert.ok(sent.some((m) => /declined/i.test(m.subject)));
  const d2 = await wf.createDraft({ kind: "client_website", inputs: CLIENT });
  await wf.send(d2.agreement.id);
  const raw2 = tokenFrom(sent);
  await wf.cancel(d2.agreement.id, { label: "Admin" });
  assert.equal((await wf.resolveToken(raw2)).code, "invalid_link");
  assert.equal((await store.get("sign_agreements", d2.agreement.id)).status, "cancelled");
});

test("portal member gets a notification; non-member gets email only", async () => {
  const ctx = setup();
  ctx.store.profiles.push({ id: "member-1", email: "jane@example.com", role: "client" });
  const d = await ctx.wf.createDraft({ kind: "client_website", inputs: CLIENT });
  const s = await ctx.wf.send(d.agreement.id);
  assert.equal(s.portalMember, true);
  assert.ok(ctx.store.notifications.some((n) => n.user_id === "member-1"));
  assert.equal((await ctx.wf.listForMember("member-1", "jane@example.com")).length, 1);
  assert.equal((await ctx.wf.listForMember("other", "other@example.com")).length, 0);
  const d2 = await ctx.wf.createDraft({ kind: "client_website", inputs: { ...CLIENT, client_email: "nobody@example.com" } });
  assert.equal((await ctx.wf.send(d2.agreement.id)).portalMember, false);
});

test("failed emails are logged and retried; a repeated send never duplicates", async () => {
  const ctx = setup();
  const { wf, mailer, sent, store } = ctx;
  mailer.fail = true;
  const d = await wf.createDraft({ kind: "client_website", inputs: CLIENT });
  assert.ok((await wf.send(d.agreement.id)).ok);
  assert.equal((await store.list("sign_email_log", { status: "failed" })).length, 1);
  mailer.fail = false;
  assert.equal((await wf.send(d.agreement.id)).code, "invalid_state");
  assert.equal(sent.length, 0);
});

test("uploaded PDF flow", async () => {
  const ctx = setup();
  const { wf, sent, store } = ctx;
  const { renderAgreementPdf } = await import("../../src/lib/sign/pdf.js");
  const pdf = await renderAgreementPdf({ content: { title: "Custom Doc", kind: "x", sections: [{ title: "One", blocks: [{ t: "p", text: "Hello" }] }] }, reference: "X", parties: { recipient: { name: "A", email: "a@b.co", heading: "Client" }, milink: { name: "", email: "i@m.ca" } }, createdAt: "2026-01-01T00:00:00Z", docHash: "h" });
  const up = await wf.createFromUpload({ title: "Custom Doc", category: "client", pdfBytes: pdf, recipient: { name: "Ann", email: "ann@example.com" } });
  assert.ok(up.ok, up.message);
  assert.equal((await wf.createFromUpload({ title: "x", pdfBytes: Buffer.from("not a pdf"), recipient: { name: "A", email: "a@b.co" } })).code, "invalid");
  await wf.send(up.agreement.id);
  const raw = tokenFrom(sent);
  await wf.requestOtp(raw);
  const { session } = await wf.verifyOtp(raw, codeFrom(sent));
  await wf.signAsRecipient(raw, session, { typedName: "Ann Example", consent: true, depositAck: true });
  const c = await wf.countersign(up.agreement.id, { actor: { id: "admin-1" } });
  assert.ok(c.ok, c.message);
  const a = await store.get("sign_agreements", up.agreement.id);
  assert.ok((await store.getFile(a.final_pdf_path)).length > pdf.length);
});

test("the 30% tier is optional per agreement", async () => {
  const ctx = setup();
  const off = await ctx.wf.createDraft({ kind: "partner_sales", inputs: PARTNER });
  const on = await ctx.wf.createDraft({ kind: "partner_sales", inputs: { ...PARTNER, top_tier: "yes" } });
  const txt = (a) => JSON.stringify(a.agreement.content);
  assert.ok(!txt(off).includes("30%"));
  assert.ok(txt(on).includes("30%"));
});

test("20% is the default ceiling and 25% is a separate optional tick", async () => {
  const ctx = setup();
  const txt = (a) => JSON.stringify(a.agreement.content);
  const off = await ctx.wf.createDraft({ kind: "partner_sales", inputs: PARTNER });
  assert.ok(txt(off).includes("20%"));
  assert.ok(!txt(off).includes("25%") && !txt(off).includes("30%"));
  const only25 = await ctx.wf.createDraft({ kind: "partner_sales", inputs: { ...PARTNER, tier_25: "yes" } });
  assert.ok(txt(only25).includes("25%") && !txt(only25).includes("30%"));
  const only30 = await ctx.wf.createDraft({ kind: "partner_sales", inputs: { ...PARTNER, top_tier: "yes" } });
  assert.ok(txt(only30).includes("30%") && !txt(only30).includes("25%"));
  const both = await ctx.wf.createDraft({ kind: "partner_sales", inputs: { ...PARTNER, tier_25: "yes", top_tier: "yes" } });
  assert.ok(txt(both).includes("25%") && txt(both).includes("30%"));
});

test("signing links work for 7 days and stop working after that", async () => {
  const { wf, sent, tick, store } = setup();
  const d = await wf.createDraft({ kind: "client_website", inputs: CLIENT });
  await wf.send(d.agreement.id);
  const raw = tokenFrom(sent);
  tick(6 * 86400000 + 23 * 3600000);
  assert.ok((await wf.resolveToken(raw)).ok, "still valid just before day 7");
  tick(2 * 3600000);
  assert.equal((await wf.resolveToken(raw)).code, "expired");
  assert.equal((await wf.sweep()).expired, 1);
  assert.equal((await store.get("sign_agreements", d.agreement.id)).status, "expired");
});

test("delete: only unused or finished agreements; signed ones need the number typed; deleted ones disappear", async () => {
  const ctx = setup();
  const { wf, store } = ctx;
  // an agreement that is out for signature cannot be deleted until it is cancelled
  const { id, raw } = await toSigned(ctx);
  assert.equal((await wf.remove(id, { label: "Admin" })).code, "invalid_state");
  assert.ok((await wf.cancel(id, { label: "Admin" })).ok);
  assert.ok((await wf.remove(id, { label: "Admin" })).ok);
  assert.equal((await wf.list({})).some((r) => r.id === id), false);
  assert.equal(await wf.detail(id), null);
  assert.equal((await wf.resolveToken(raw)).ok, false);
  assert.equal((await wf.remove(id, { label: "Admin" })).code, "not_found");
  assert.ok((await store.get("sign_agreements", id)).deleted_at, "the record is kept, just hidden");
  // a draft can be deleted straight away
  const d = await wf.createDraft({ kind: "client_website", inputs: CLIENT });
  assert.ok((await wf.remove(d.agreement.id, { label: "Admin" })).ok);
  // a signed agreement needs the reference typed
  const ctx2 = setup();
  const t = await toSigned(ctx2);
  await ctx2.wf.signAsRecipient(t.raw, t.session, { typedName: "Jane Doe", consent: true, depositAck: true });
  await ctx2.wf.countersign(t.id, { actor: { id: "a" }, name: "Milink Digital Agency" });
  assert.equal((await ctx2.wf.remove(t.id, { label: "Admin" })).code, "confirm_required");
  const ref = (await ctx2.store.get("sign_agreements", t.id)).reference.toLowerCase();
  assert.ok((await ctx2.wf.remove(t.id, { label: "Admin" }, { confirmReference: ` ${ref} ` })).ok);
  assert.equal((await ctx2.wf.dashboard()).completed, 0);
  assert.equal((await ctx2.wf.listForMember("any", "jane@example.com")).length, 0);
});

test("no personal email address appears in contracts or in any email; mail is sent from info@milink.ca", async () => {
  const ctx = setup();
  const { id, raw, session } = await toSigned(ctx);
  await ctx.wf.signAsRecipient(raw, session, { typedName: "Jane Doe", consent: true, depositAck: true });
  await ctx.wf.countersign(id, { actor: { id: "a" }, name: "Milink Digital Agency" });
  const partner = await ctx.wf.createDraft({ kind: "partner_sales", inputs: PARTNER });
  const everything = JSON.stringify([ctx.sent.map((m) => [m.subject, m.text, m.html, m.fromEmail]), (await ctx.store.get("sign_agreements", id)).content, partner.agreement.content]);
  assert.ok(!/miladmo68|miladmhd89|milinkagency|miladweb\.com|@gmail\./i.test(everything), "a personal address leaked");
  assert.ok(ctx.sent.length >= 5 && ctx.sent.every((m) => m.fromEmail === "info@milink.ca"));
});

test("Preview PDF shows signatures as they happen and the saved signed copy once complete", async () => {
  const ctx = setup();
  const { wf, store } = ctx;
  const { id, raw, session } = await toSigned(ctx);
  const text = async (bytes) => { const { PDFDocument } = await import("pdf-lib"); const doc = await PDFDocument.load(bytes); return doc.getPageCount(); };
  const blank = await wf.previewPdf(id);
  await wf.signAsRecipient(raw, session, { typedName: "Jane Doe", signature: { method: "draw", dataUrl: PNG }, consent: true, depositAck: true });
  const afterRecipient = await wf.previewPdf(id);
  assert.notDeepEqual(Buffer.from(afterRecipient), Buffer.from(blank), "recipient signature must appear in the preview");
  assert.ok(afterRecipient.length > blank.length);
  await wf.countersign(id, { actor: { id: "a" }, signature: { method: "type" }, name: "Milink Digital Agency" });
  const a = await store.get("sign_agreements", id);
  assert.deepEqual(Buffer.from(await wf.previewPdf(id)), Buffer.from(await store.getFile(a.final_pdf_path)));
  assert.ok((await text(blank)) >= 1);
});

test("signing needs a full name; the live preview shows the signature page without recording anything", async () => {
  const ctx = setup();
  const { wf, store } = ctx;
  const { id, raw, session } = await toSigned(ctx);
  assert.equal((await wf.signAsRecipient(raw, session, { typedName: "Jane", consent: true, depositAck: true })).code, "name");
  assert.equal((await wf.signaturePreview(raw, session, { typedName: "Jane" })).code, "name");
  assert.equal((await wf.signaturePreview(raw, "forged", { typedName: "Jane Doe" })).code, "unverified");
  const pv = await wf.signaturePreview(raw, session, { typedName: "Jane Doe", signature: { method: "draw", dataUrl: PNG } });
  assert.ok(pv.ok, pv.message);
  const { PDFDocument } = await import("pdf-lib");
  assert.equal((await PDFDocument.load(pv.pdf)).getPageCount(), 1, "only the signature page");
  const signer = (await store.list("sign_signers", { agreement_id: id })).find((s) => s.role === "recipient");
  assert.equal(signer.signed_at ?? null, null, "a preview must not record a signature");
  assert.ok((await wf.signAsRecipient(raw, session, { typedName: "Jane Doe", signature: { method: "draw", dataUrl: PNG }, consent: true, depositAck: true })).ok);
});

test("partner agreement: official lead email only, returning-client rules, client terms and a simple payment confirmation", async () => {
  const { wf } = setup();
  const d = await wf.createDraft({ kind: "partner_sales", inputs: { ...PARTNER, lead_email: "someone@gmail.com", tier_25: "yes", top_tier: "yes" } });
  assert.ok(d.ok, d.message);
  const txt = JSON.stringify(d.agreement.content);
  assert.ok(!txt.includes("gmail"), "lead email is always the official address");
  assert.ok(txt.includes("info@milink.ca") && txt.includes("one business day"));
  for (const phrase of ["never increase the cumulative client count", "current qualified rate", "domain renewals", "50% of the website price is paid upfront", "Extended instalment plans are not offered", "about CAD $100 per year", "Project reference", "Gross commission amount", "Final commission payment", "No commission is paid on deposits, advance payments, incomplete projects or outstanding client balances", "15 calendar days", "14 calendar days"]) assert.ok(txt.includes(phrase), phrase);
  assert.ok(!txt.includes("estimated cost basis") && !txt.includes("Direct project expenses\""), "no duty to disclose internal cost records");
  for (const pct of ["15%", "20%", "25%", "30%"]) assert.ok(txt.includes(pct), pct);
});

test("client discount by percent or dollars, and optional Ontario HST 13%", async () => {
  const { wf } = setup();
  const q = async (extra) => { const d = await wf.createDraft({ kind: "client_website", inputs: { ...CLIENT, hosting_price: "100", ...extra } }); assert.ok(d.ok, d.message); return d.agreement; };
  const txt = (a) => JSON.stringify(a.content);
  const none = await q({});
  assert.ok(txt(none).includes("None applied to this quote"));
  const pct = await q({ discount_type: "percent", discount_percent: "10" });
  assert.ok(txt(pct).includes("Discount (10%)") && txt(pct).includes("69.90"));
  const amt = await q({ discount_type: "amount", discount: "99" });
  assert.ok(txt(amt).includes("99.00"));
  const hst = await q({ tax_mode: "on_hst", tax_number: "123456789RT0001" });
  // (699 + 100) x 13% = 103.87
  assert.ok(txt(hst).includes("Ontario HST (13%)") && txt(hst).includes("103.87") && txt(hst).includes("123456789RT0001"));
  const both = await q({ discount_type: "percent", discount_percent: "10", tax_mode: "on_hst" });
  // (699 - 69.90 + 100) x 13% = 94.78
  assert.ok(txt(both).includes("94.78"), "tax is calculated after the discount");
  assert.equal((await wf.createDraft({ kind: "client_website", inputs: { ...CLIENT, discount_type: "percent", discount_percent: "150" } })).ok, false);
});

test("hosting and domain: one price or separate prices, both in the contract", async () => {
  const { wf } = setup();
  const one = await wf.createDraft({ kind: "client_website", inputs: { ...CLIENT, hosting_price: "120" } });
  assert.ok(JSON.stringify(one.agreement.content).includes("120.00"));
  const split = await wf.createDraft({ kind: "client_website", inputs: { ...CLIENT, hosting_price_style: "separate", hosting_part: "80", domain_part: "25" } });
  assert.ok(split.ok, split.message);
  const t = JSON.stringify(split.agreement.content);
  assert.ok(t.includes("Hosting, first year") && t.includes("80.00") && t.includes("Domain registration, first year") && t.includes("25.00") && t.includes("105.00"));
  assert.ok(t.includes("hosting $80.00 and domain $25.00"));
});

test("partner: additional services are off by default and appear only when switched on", async () => {
  const { wf } = setup();
  const off = await wf.createDraft({ kind: "partner_sales", inputs: PARTNER });
  const t = JSON.stringify(off.agreement.content);
  assert.ok(!t.includes("Additional service collaboration") && !t.includes("Separate technical work"));
  const sections = off.agreement.content.sections.map((x) => x.id);
  assert.ok(!sections.includes("technical"), "the section is removed, so numbering closes up");
  const on = await wf.createDraft({ kind: "partner_sales", inputs: { ...PARTNER, services_enabled: "yes", services: ["SEO", "GEO"], services_custom: "Video editing" } });
  const u = JSON.stringify(on.agreement.content);
  assert.ok(u.includes("Additional service collaboration") && u.includes("SEO, GEO, Video editing") && u.includes("does not guarantee the Partner any technical projects"));
  assert.equal((await wf.createDraft({ kind: "partner_sales", inputs: { ...PARTNER, services_enabled: "yes" } })).ok, false, "switched on with nothing picked is rejected");
});

test("partner: taxes excluded, 14-day lead protection, cancellations and refunds", async () => {
  const { wf } = setup();
  const d = await wf.createDraft({ kind: "partner_sales", inputs: PARTNER });
  const t = JSON.stringify(d.agreement.content);
  for (const phrase of ["Sales taxes are not revenue", "CAD $1,130", "CAD $1,000 is the revenue used for commission", "is not deducted again", "protected for only **14 calendar days**", "no commission is owed for that project", "non-refundable client deposit that Milink keeps after a cancellation does not earn commission", "recalculated on the eligible net profit", "deducting it from future commission payments", "asking the Partner to repay it", "does not cancel commission legitimately earned", "mandatory applicable law", "7 calendar days"]) assert.ok(t.includes(phrase), phrase);
  assert.equal(d.agreement.content.template_version, "partner-2026-12-10d");
});

test("client: non-refundable deposit clause is shown, must be confirmed when signing, and can be switched off", async () => {
  const ctx = setup();
  const { wf } = ctx;
  const { raw, session } = await toSigned(ctx);
  const doc = await wf.getDocument(raw, session);
  assert.ok(doc.depositTerms.includes("non-refundable to the extent permitted by applicable law"));
  assert.ok(doc.depositTerms.includes("does not limit any mandatory statutory cancellation or refund rights"));
  assert.equal((await wf.signAsRecipient(raw, session, { typedName: "Jane Doe", consent: true })).code, "deposit_ack");
  assert.ok((await wf.signAsRecipient(raw, session, { typedName: "Jane Doe", consent: true, depositAck: true })).ok);
  const off = await wf.createDraft({ kind: "client_website", inputs: { ...CLIENT, deposit_nonrefundable: "no" } });
  const t = JSON.stringify(off.agreement.content);
  assert.ok(!t.includes("non-refundable to the extent permitted") && t.includes("Cancellation and refunds"));
});

test("client: 50/50 split and hosting are calculated correctly", async () => {
  const { wf } = setup();
  const d = await wf.createDraft({ kind: "client_website", inputs: { ...CLIENT, development_price: "1000", hosting_price: "100", hosting_timing: "initial" } });
  const t = JSON.stringify(d.agreement.content);
  // 500 + 100 hosting up front, 500 at the end, 1,100 total
  assert.ok(t.includes("600.00") && t.includes("500.00") && t.includes("1,100.00"), "deposit, final and total");
  assert.ok(t.includes("can change with the domain extension and hosting needs"));
});

test("partner commission: qualification sets the rate only; earning and payment follow Section 8", async () => {
  const { wf } = setup();
  for (const extra of [{}, { services_enabled: "yes", services: ["SEO"] }]) {
    const d = await wf.createDraft({ kind: "partner_sales", inputs: { ...PARTNER, ...extra } });
    const secs = d.agreement.content.sections;
    const num = (id) => secs.findIndex((s) => s.id === id) + 1;
    assert.equal(num("commission"), 7); assert.equal(num("payment"), 8); assert.equal(num("cancellations"), 9);
    const t = JSON.stringify(secs);
    assert.ok(t.includes("qualifies toward the Partner's cumulative commission tier once the client's initial contract has been signed by both Milink and the client"));
    assert.ok(t.includes("determines the applicable commission rate only and does not establish an entitlement to immediate commission payment"));
    assert.ok(t.includes("Commission is earned and becomes payable only when all conditions specified in Section 8 have been satisfied"));
    assert.ok(!t.includes("Commission is earned on each"), "old wording removed");
    assert.ok(!/qualifies for commission once/.test(t), "returning clients no longer read as payable on approval");
    for (const phrase of ["No commission is paid on deposits, advance payments, incomplete projects or outstanding client balances", "no commission is owed for that project", "**15 calendar days**", "**14 calendar days**", "earned and payable only under Section 8"]) assert.ok(t.includes(phrase), phrase);
  }
});

test("partner Section 12: qualified projects survive termination; 14 days is for lead qualification only", async () => {
  const { wf } = setup();
  const d = await wf.createDraft({ kind: "partner_sales", inputs: PARTNER });
  const secs = d.agreement.content.sections;
  assert.equal(secs.findIndex((s) => s.id === "ending") + 1, 12);
  const t = JSON.stringify(secs.find((s) => s.id === "ending"));
  for (const phrase of ["remains eligible for commission even if it is completed after the partnership ends", "earned and payable only when the conditions in Section 8 are met", "protected for only **14 calendar days**", "it is not a deadline for completing projects that have already qualified", "Cancelled, incomplete, unpaid, fully refunded or unprofitable projects do not generate commission", "not commissionable unless separately agreed in writing, except for qualifying protected leads", "7 calendar days' written notice"]) assert.ok(t.includes(phrase), phrase);
  const all = JSON.stringify(secs);
  assert.ok(all.includes("**15 calendar days**"));
  for (const pct of ["15%", "20%"]) assert.ok(all.includes(pct));
});
