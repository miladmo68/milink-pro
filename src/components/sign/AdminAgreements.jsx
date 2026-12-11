"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, Ban, Check, Copy, Download, Eye, FilePlus2, FileSignature, Handshake, RefreshCw, Search, Send, Settings, ShieldCheck, Trash2, Upload, Users } from "lucide-react";
import SignaturePad from "./SignaturePad.jsx";
import { STATUS, fmtDate, fmtMoney, signCall, openInNewTab } from "./signApi.js";
import { deriveClientVars } from "../../lib/sign/templates/client-website.js";
import "../../styles/sign.css";

const cx = (...v) => v.filter(Boolean).join(" ");
const Pill = ({ status }) => { const [label, tone] = STATUS[status] || [status, "is-plain"]; return <span className={cx("d-pill", tone)}>{label}</span>; };
const FILTERS = [["all", "All"], ["client", "Client"], ["partner", "Partner"], ["draft", "Drafts"], ["waiting", "Awaiting recipient"], ["needs_me", "Needs my signature"], ["completed", "Completed"], ["closed", "Declined / expired"], ["archived", "Archived"]];

export default function AdminAgreements() {
  const [view, setView] = useState("list"); // list | create | detail | verify | settings
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState(null);
  const [loading, setLoading] = useState(true);

  const say = (text, tone = "go") => setNotice({ text, tone });
  const load = useCallback(async () => {
    // No "Loading…" flash on the background refresh; the first load shows it via the initial state.
    const [list, dash] = await Promise.all([signCall("admin", "list", { archived: filter === "archived" }), signCall("admin", "dashboard")]);
    if (list.ok) setItems(list.items); else say(list.error, "stop");
    if (dash.ok) setStats(dash);
    setLoading(false);
  }, [filter]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (view !== "list") return undefined;
    const tick = () => { if (document.visibilityState === "visible") load(); };
    const timer = setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [view, load]);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (id) { setSelected(id); setView("detail"); }
  }, []);

  const shown = useMemo(() => items.filter((r) => {
    if (query && ![r.reference, r.title, r.recipient_name, r.recipient_email, r.company_name].some((v) => String(v || "").toLowerCase().includes(query.toLowerCase()))) return false;
    return { all: true, archived: true, client: r.category === "client", partner: r.category === "partner", draft: ["draft", "ready_to_send"].includes(r.status), waiting: ["sent", "viewed"].includes(r.status), needs_me: r.status === "awaiting_milink", completed: r.status === "completed", closed: ["declined", "expired", "cancelled"].includes(r.status) }[filter];
  }), [items, filter, query]);

  if (view === "create") return <div className="d-page ag-page"><AgreementForm initial={editing} onCancel={() => { setView("list"); setEditing(null); }} onSaved={(id) => { setEditing(null); setSelected(id); setView("detail"); load(); }} /></div>;
  if (view === "detail") return <div className="d-page ag-page"><AgreementDetail id={selected} onBack={() => { setView("list"); load(); }} onEdit={(a) => { setEditing(a); setView("create"); }} say={say} notice={notice} /></div>;
  if (view === "verify") return <div className="d-page ag-page"><VerifyPdf onBack={() => setView("list")} /></div>;
  if (view === "settings") return <div className="d-page ag-page"><SignSettings onBack={() => setView("list")} /></div>;

  return (
    <div className="d-page ag-page">
      <div className="d-page-head"><h2>Agreements</h2><p>Client and partner agreements, signed electronically inside Milink.</p></div>
      {notice && <div className={cx("d-notice", `is-${notice.tone}`)} role="status">{notice.text}</div>}
      {stats?.isMemory && <div className="d-notice is-wait">Local test mode: data is kept in memory and emails are not sent to a database. This is only available in development.</div>}
      <div className="d-stats is-four">
        <div className="d-panel d-stat"><small>Awaiting recipient</small><b className="d-num">{stats?.awaitingRecipient ?? "…"}</b></div>
        <div className={cx("d-panel", "d-stat", stats?.awaitingMilink && "is-attention")}><small>Needs your signature</small><b className="d-num">{stats?.awaitingMilink ?? "…"}</b></div>
        <div className="d-panel d-stat"><small>Completed</small><b className="d-num">{stats?.completed ?? "…"}</b></div>
        <div className="d-panel d-stat"><small>Drafts</small><b className="d-num">{stats?.drafts ?? "…"}</b></div>
      </div>
      <section className="d-panel">
        <div className="d-panel-head">
          <div><h3>All agreements</h3></div>
          <div className="d-btn-row">
            <button type="button" className="d-btn is-sm" onClick={() => setView("verify")}><ShieldCheck size={15} /> Verify a PDF</button>
            <button type="button" className="d-btn is-sm" onClick={() => setView("settings")}><Settings size={15} /> Settings</button>
            <button type="button" className="d-btn is-sm is-primary" onClick={() => { setEditing(null); setView("create"); }}><FilePlus2 size={15} /> New agreement</button>
          </div>
        </div>
        <div className="d-panel-body">
          <label className="d-field"><span className="sr-only">Search</span><div style={{ position: "relative" }}><Search size={16} style={{ position: "absolute", left: 12, top: 13, opacity: .6 }} aria-hidden="true" /><input style={{ paddingLeft: 36 }} placeholder="Search by name, email, company or reference" value={query} onChange={(e) => setQuery(e.target.value)} /></div></label>
          <div className="d-chips ag-filters">{FILTERS.map(([k, label]) => <button type="button" key={k} className={cx("d-chip", filter === k && "is-on")} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}</div>
          {loading ? <p>Loading…</p> : shown.length ? (
            <div className="d-table-wrap"><table className="d-table">
              <thead><tr>{["Agreement", "Recipient", "Type", "Status", "Value", "Updated"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>{shown.map((r) => (
                <tr key={r.id} onClick={() => { setSelected(r.id); setView("detail"); }} style={{ cursor: "pointer" }}>
                  <td><button type="button" className="d-btn is-quiet is-sm" onClick={() => { setSelected(r.id); setView("detail"); }}><b>{r.reference}</b></button><br /><small>{r.title}</small></td>
                  <td>{r.recipient_name}<br /><small>{r.recipient_email}</small></td>
                  <td>{r.category === "partner" ? "Partner" : "Client"}</td>
                  <td><Pill status={r.status} /></td>
                  <td>{fmtMoney(r.project_value_cents)}</td>
                  <td>{fmtDate(r.updated_at)}</td>
                </tr>))}</tbody>
            </table></div>
          ) : <div className="d-empty"><FileSignature size={28} aria-hidden="true" /><p>No agreements here yet.</p></div>}
        </div>
      </section>
    </div>
  );
}

function Field({ def, value, onChange }) {
  const common = { value: value ?? "", onChange: (e) => onChange(e.target.value) };
  if (def.type === "longtext") return <label className="d-field"><span>{def.label}</span><textarea rows={3} {...common} />{def.help && <small>{def.help}</small>}</label>;
  if (def.type === "plan") return (
    <fieldset className="d-choice ag-plans-field"><legend>{def.label}{def.required && <em>*</em>}</legend>
      <div className="ag-plans" role="radiogroup" aria-label={def.label}>
        {def.options.map((o) => (
          <button type="button" role="radio" key={o.value} aria-checked={value === o.value} className={cx("ag-plan", value === o.value && "is-on")} onClick={() => onChange(o.value)}>
            <span className="ag-plan-check" aria-hidden="true">{value === o.value && <Check size={13} />}</span>
            <span className="ag-plan-name">{o.label}</span>
            <span className="ag-plan-price">{o.priceCents ? fmtMoney(o.priceCents) : "Custom price"}</span>
          </button>
        ))}
      </div>
      {def.help && <small>{def.help}</small>}
    </fieldset>
  );
  if (def.type === "select") return <label className="d-field"><span>{def.label}</span><select {...common}>{def.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>{def.help && <small>{def.help}</small>}</label>;
  if (def.type === "checkbox") return <label className="d-check"><input type="checkbox" checked={value === "yes"} onChange={(e) => onChange(e.target.checked ? "yes" : "no")} /><span><b>{def.label}</b>{def.help && <small style={{ display: "block", opacity: .8 }}>{def.help}</small>}</span></label>;
  if (def.type === "multiselect") { const list = Array.isArray(value) ? value : []; return <fieldset className="d-choice"><legend>{def.label}</legend><div className="d-chips">{def.options.map((o) => <button type="button" key={o.value} className={cx("d-chip", list.includes(o.value) && "is-on")} aria-pressed={list.includes(o.value)} onClick={() => onChange(list.includes(o.value) ? list.filter((v) => v !== o.value) : [...list, o.value])}>{list.includes(o.value) && <Check size={14} />}{o.label}</button>)}</div></fieldset>; }
  return <label className="d-field"><span>{def.label}{def.required && <em>*</em>}</span><input type={def.type === "email" ? "email" : def.type === "date" ? "date" : "text"} inputMode={def.type === "money" || def.type === "number" ? "decimal" : undefined} {...common} />{def.help && <small>{def.help}</small>}</label>;
}

function AgreementForm({ initial, onCancel, onSaved }) {
  const [cfg, setCfg] = useState(null);
  const [mode, setMode] = useState(initial ? "template" : "template"); // template | upload
  const [kind, setKind] = useState(initial?.kind || "client_website");
  const [inputs, setInputs] = useState(initial?.variables || {});
  const [upload, setUpload] = useState({ title: "", category: "client", name: "", email: "", file: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { signCall("admin", "form-config").then((r) => (r.ok ? setCfg(r) : setError(r.error))); }, []);

  const defs = useMemo(() => {
    if (!cfg) return [];
    const list = kind === "client_website" ? cfg.clientVariables : cfg.partnerVariables;
    const hostingDefault = cfg.settings?.hosting_default_cents != null ? (cfg.settings.hosting_default_cents / 100).toFixed(2) : null;
    return list.filter((d) => d.type !== "tiers").map((d) => (hostingDefault && (d.key === "hosting_price" || d.key === "renewal_price") ? { ...d, default: hostingDefault } : d)).map((d) => (d.key === "commission_preset" ? { ...d, options: d.options.filter((o) => o.value !== "custom") } : d));
  }, [cfg, kind]);
  const value = (d) => (d.key in inputs ? inputs[d.key] : d.default ?? (d.type === "multiselect" ? [] : ""));
  const set = (key, v) => setInputs((cur) => {
    const next = { ...cur, [key]: v };
    // Choosing a plan puts its price in the price field; the admin can still edit it afterwards.
    if (key === "package" && v !== cur.package && cfg?.packages[v]?.priceCents) next.development_price = (cfg.packages[v].priceCents / 100).toFixed(2);
    return next;
  });
  const current = (key) => String(key in inputs ? inputs[key] : defs.find((x) => x.key === key)?.default ?? "");
  const visible = (d) => [].concat(d.showIf || []).every((c) => (c.in ? c.in.includes(current(c.key)) : true) && (c.notIn ? !c.notIn.includes(current(c.key)) : true));
  const groups = useMemo(() => defs.filter(visible).reduce((acc, d) => ({ ...acc, [d.group]: [...(acc[d.group] || []), d] }), {}), [defs, inputs]); // eslint-disable-line react-hooks/exhaustive-deps
  // Live price summary for client agreements, calculated with the same code that writes the contract.
  const summary = useMemo(() => {
    if (kind !== "client_website" || !cfg) return null;
    try { const filled = Object.fromEntries(defs.map((d) => [d.key, value(d)])); const r = deriveClientVars(filled, { business: { email: "info@milink.ca" } }); return { q: r.quote, v: r.vars, errors: r.errors }; } catch { return null; }
  }, [kind, cfg, defs, inputs]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true); setError("");
    const filled = Object.fromEntries(defs.map((d) => [d.key, value(d)]));
    const res = initial ? await signCall("admin", "update", { id: initial.id, inputs: filled }) : await signCall("admin", "create", { kind, inputs: filled });
    setBusy(false);
    if (res.ok) onSaved(res.agreement.id); else setError(res.error || res.message);
  };
  const saveUpload = async () => {
    if (!upload.file) return setError("Choose a PDF first.");
    if (upload.file.size > 3 * 1024 * 1024) return setError("Please choose a PDF under 3 MB.");
    setBusy(true); setError("");
    const buf = new Uint8Array(await upload.file.arrayBuffer());
    let bin = ""; buf.forEach((b) => { bin += String.fromCharCode(b); });
    const res = await signCall("admin", "create-upload", { title: upload.title, category: upload.category, recipient: { name: upload.name, email: upload.email }, pdfBase64: btoa(bin) });
    setBusy(false);
    if (res.ok) onSaved(res.agreement.id); else setError(res.error || res.message);
  };

  return (
    <>
      <div className="d-btn-row"><button type="button" className="d-btn is-sm" onClick={onCancel}>← All agreements</button></div>
      <div className="d-page-head ag-form-head"><h2>{initial ? `Edit ${initial.reference}` : "New agreement"}</h2><p>Nothing is sent until you press Send on the next screen.</p></div>
      {error && <div className="d-notice is-stop" role="alert">{error}</div>}
      {!initial && (
        <div className="ag-seg" role="tablist" aria-label="How to create">
          <button type="button" role="tab" aria-selected={mode === "template"} className={cx(mode === "template" && "is-on")} onClick={() => setMode("template")}><FileSignature size={16} aria-hidden="true" /> Use a Milink template</button>
          <button type="button" role="tab" aria-selected={mode === "upload"} className={cx(mode === "upload" && "is-on")} onClick={() => setMode("upload")}><Upload size={16} aria-hidden="true" /> Upload my own PDF</button>
        </div>
      )}
      {mode === "upload" && !initial ? (
        <section className="d-panel"><div className="d-panel-body d-fields">
          <label className="d-field"><span>Title<em>*</em></span><input value={upload.title} onChange={(e) => setUpload({ ...upload, title: e.target.value })} /></label>
          <label className="d-field"><span>Type</span><select value={upload.category} onChange={(e) => setUpload({ ...upload, category: e.target.value })}><option value="client">Client agreement</option><option value="partner">Partner agreement</option></select></label>
          <div className="d-fields d-fields-2">
            <label className="d-field"><span>Recipient name<em>*</em></span><input value={upload.name} onChange={(e) => setUpload({ ...upload, name: e.target.value })} /></label>
            <label className="d-field"><span>Recipient email<em>*</em></span><input type="email" value={upload.email} onChange={(e) => setUpload({ ...upload, email: e.target.value })} /></label>
          </div>
          <label className="d-field"><span>PDF file (up to 3 MB)<em>*</em></span><input type="file" accept="application/pdf" onChange={(e) => setUpload({ ...upload, file: e.target.files?.[0] || null })} /><small>Your pages stay exactly as they are; Milink adds a signature page at the end.</small></label>
        </div><div className="d-panel-foot d-foot-actions"><button type="button" className="d-btn" onClick={onCancel}>Cancel</button><button type="button" className="d-btn is-primary" disabled={busy} onClick={saveUpload}>{busy ? "Saving…" : "Save draft"}</button></div></section>
      ) : !cfg ? <p>Loading…</p> : (
        <>
          {!initial && (
            <div className="ag-kinds" role="radiogroup" aria-label="Who is this agreement for?">
              {[["client_website", "Client agreement", "A website project for a customer: plan, price, hosting and payment terms.", Users], ["partner_sales", "Partner agreement", "A sales partner who refers clients to Milink and earns commission.", Handshake]].map(([k, label, hint, Icon]) => (
                <button type="button" role="radio" key={k} aria-checked={kind === k} className={cx("ag-kind", kind === k && "is-on")} onClick={() => { if (kind !== k) { setKind(k); setInputs({}); } }}>
                  <span className="ag-kind-icon" aria-hidden="true"><Icon size={20} /></span>
                  <span className="ag-kind-text"><b>{label}</b><small>{hint}</small></span>
                  <span className="ag-kind-check" aria-hidden="true">{kind === k && <Check size={14} />}</span>
                </button>
              ))}
            </div>
          )}
          {Object.entries(groups).map(([group, list]) => (
            <section className="d-panel" key={group}>
              <div className="d-panel-head"><div><h3>{group}</h3></div></div>
              <div className="d-panel-body d-fields">{list.map((d) => <Field key={d.key} def={d} value={value(d)} onChange={(v) => set(d.key, v)} />)}</div>
              {group === "Price" && summary && <PriceSummary {...summary} />}
            </section>
          ))}
          <div className="d-btn-row"><button type="button" className="d-btn" onClick={onCancel}>Cancel</button><button type="button" className="d-btn is-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save draft and preview"}</button></div>
        </>
      )}
    </>
  );
}

function PriceSummary({ q, v, errors }) {
  if (!q) return null;
  const row = (label, amount, cls) => <div className={cx("ag-sum-row", cls)}><span>{label}</span><b>{amount}</b></div>;
  return (
    <div className="ag-sum" aria-live="polite">
      <h4>Price summary</h4>
      {row("Website price and services", fmtMoney(q.developmentCents + q.additionalTotalCents))}
      {q.discountCents > 0 && row(v.discount_label, `−${fmtMoney(q.discountCents)}`, "is-off")}
      {q.hostingCents > 0 && row("Hosting and domain, first year", fmtMoney(q.hostingCents))}
      {row(q.taxBps ? v.tax_label : "Sales tax", q.taxBps ? fmtMoney(q.taxCents) : "Not charged")}
      {row("Total the client pays", fmtMoney(q.totalCents), "is-total")}
      <p>Paid in two parts: {fmtMoney(q.initialPaymentCents)} before work starts, then {fmtMoney(q.finalPaymentCents)} at the end.</p>
      {errors?.length > 0 && <p className="ag-sum-err">{errors[0]}</p>}
    </div>
  );
}

const ROLE = (a, s) => (s.role === "milink" ? "Milink" : a.category === "partner" ? "Partner" : "Client");
const WHO = (e, a) => (e.actor_type === "admin" ? "You (Milink)" : e.actor_type === "system" ? "Automatic" : e.actor_type === "recipient" ? (a.recipient_name || "Recipient") : e.actor_label || "");
const shortDate = (v) => (v ? new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto" }).format(new Date(v)) : "");

function Progress({ a }) {
  const other = a.category === "partner" ? "Partner" : "Client";
  const steps = [["Draft", true], ["Sent", Boolean(a.sent_at)], ["Opened", Boolean(a.first_viewed_at)], [`${other} signed`, Boolean(a.recipient_signed_at)], ["Milink signed", a.status === "completed"], ["Completed", a.status === "completed"]];
  const current = steps.findIndex(([, done]) => !done);
  return (
    <ol className="ag-steps" aria-label="Progress">
      {steps.map(([label, done], i) => <li key={label} className={cx(done && "is-done", i === current && "is-now")}><span aria-hidden="true">{done ? <Check size={13} /> : i + 1}</span>{label}</li>)}
    </ol>
  );
}

function AgreementDetail({ id, onBack, onEdit, say, notice }) {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState("");
  const [sign, setSign] = useState(false);
  const [sig, setSig] = useState(null);
  const [link, setLink] = useState("");
  const [msg, setMsg] = useState(null);
  const [ask, setAsk] = useState("");
  const [typed, setTyped] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [signDocUrl, setSignDocUrl] = useState("");
  useEffect(() => {
    if (!sign) return undefined;
    let url = "";
    signCall("admin", "preview-pdf", { id }, { raw: true }).then((r) => { if (r.ok) { url = URL.createObjectURL(r.blob); setSignDocUrl(url); } });
    return () => { if (url) URL.revokeObjectURL(url); setSignDocUrl(""); };
  }, [sign, id]);
  const load = useCallback(async () => { const r = await signCall("admin", "detail", { id }); if (r.ok) setD(r); else setMsg({ text: r.error, tone: "stop" }); }, [id]);
  useEffect(() => { load(); }, [load]);
  // Keep the page live: while the agreement is still moving, check for changes every 8 seconds (only when the tab is visible).
  const status = d?.agreement?.status;
  useEffect(() => {
    if (!status || ["completed", "cancelled", "declined", "expired"].includes(status)) return undefined;
    const tick = () => { if (document.visibilityState === "visible") load(); };
    const timer = setInterval(tick, 8000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [status, load]);

  const act = async (action, body = {}, ok = "Done.") => {
    setBusy(action); setMsg(null);
    const r = await signCall("admin", action, { id, ...body });
    setBusy("");
    if (r.ok) { setMsg({ text: ok, tone: "go" }); if (r.link) setLink(r.link); if (action !== "delete") await load(); } else setMsg({ text: r.error || r.message, tone: "stop" });
    return r;
  };
  const openFile = async (kind) => { try { await openInNewTab(async () => { const r = await signCall("admin", "download-url", { id, kind }); if (!r.ok) throw new Error(r.error || "That file is not available."); return r.url; }); } catch (e) { setMsg({ text: e.message, tone: "stop" }); } };
  const preview = async () => {
    // Open the tab inside the click (so pop-up blockers allow it), then point it at the PDF once it is ready.
    const tab = window.open("", "_blank");
    setBusy("preview"); setMsg(null);
    const r = await signCall("admin", "preview-pdf", { id }, { raw: true });
    setBusy("");
    if (!r.ok) { tab?.close(); setMsg({ text: r.error || "The preview could not be created.", tone: "stop" }); return; }
    const url = URL.createObjectURL(r.blob);
    setPreviewUrl(url);
    if (tab) tab.location.href = url; else setMsg({ text: "Your browser blocked the new tab. Use the Open preview link below.", tone: "wait" });
  };
  const run = async (action, body, ok) => { setAsk(""); setTyped(""); return act(action, body, ok); };

  if (!d) return <><button type="button" className="d-btn is-sm" onClick={onBack}>Back</button><p>{msg?.text || "Loading…"}</p></>;
  const a = d.agreement;
  const can = { edit: ["draft", "ready_to_send"].includes(a.status), send: ["draft", "ready_to_send"].includes(a.status), resend: ["sent", "viewed"].includes(a.status), countersign: a.status === "awaiting_milink", cancel: ["draft", "ready_to_send", "sent", "viewed", "awaiting_milink"].includes(a.status), delete: ["draft", "ready_to_send", "cancelled", "declined", "expired", "completed"].includes(a.status), archive: ["completed", "cancelled", "declined", "expired", "draft"].includes(a.status) && !a.archived_at };
  return (
    <>
      <div className="d-btn-row"><button type="button" className="d-btn is-sm" onClick={onBack}>← All agreements</button></div>
      <section className="d-panel ag-head">
        <div className="ag-head-top">
          <div><small>{a.reference} · {a.category === "partner" ? "Partner agreement" : "Client agreement"}</small><h2>{a.title}</h2><p>{a.recipient_name}{a.company_name ? ` · ${a.company_name}` : ""}</p></div>
          <Pill status={a.status} />
        </div>
        {["declined", "expired", "cancelled"].includes(a.status) ? <div className="d-notice is-stop" style={{ margin: 0 }}>{a.status === "declined" ? "The recipient declined this agreement." : a.status === "expired" ? "The 7-day signing link expired before it was signed." : "This agreement was cancelled. Its link no longer works."}</div> : <Progress a={a} />}
        <div className="ag-actions">
        <button type="button" className="d-btn is-sm" onClick={preview}><Eye size={15} /> Preview PDF</button>
        {can.edit && a.source === "template" && <button type="button" className="d-btn is-sm" onClick={() => onEdit(a)}>Edit draft</button>}
        {can.send && <button type="button" className="d-btn is-sm is-primary" disabled={!!busy} onClick={() => setAsk("send")}><Send size={15} /> Send for signature</button>}
        {can.resend && <><button type="button" className="d-btn is-sm" onClick={() => act("resend", {}, "Invitation resent with a new link.")}><RefreshCw size={15} /> Resend</button><button type="button" className="d-btn is-sm" onClick={() => act("remind", {}, "Reminder sent.")}>Send reminder</button><button type="button" className="d-btn is-sm" onClick={() => act("copy-link", {}, "New link created. The previous link no longer works.")}><Copy size={15} /> New link</button></>}
        {can.countersign && <button type="button" className="d-btn is-sm is-primary" onClick={() => setSign(true)}><FileSignature size={15} /> Review and countersign</button>}
        {a.status === "completed" && <><button type="button" className="d-btn is-sm" onClick={() => openFile("final")}><Download size={15} /> Signed PDF</button><button type="button" className="d-btn is-sm" onClick={() => openFile("certificate")}><Download size={15} /> Certificate</button></>}
        {can.cancel && <button type="button" className="d-btn is-sm is-danger" disabled={!!busy} onClick={() => setAsk("cancel")}><Ban size={15} /> Cancel</button>}
        {can.delete && <button type="button" className="d-btn is-sm is-danger" disabled={!!busy} onClick={() => setAsk("delete")}><Trash2 size={15} /> Delete</button>}
        {can.archive && <button type="button" className="d-btn is-sm" onClick={() => act("archive", {}, "Archived.")}><Archive size={15} /> Archive</button>}
        {a.source === "template" && <button type="button" className="d-btn is-sm" onClick={async () => { const r = await act("duplicate", {}, "A copy was created as a draft."); if (r.ok) onEdit(r.agreement); }}>Duplicate</button>}
        </div>
      </section>
      {(msg || notice) && <div className={cx("d-notice", `is-${(msg || notice).tone}`)} role="status">{(msg || notice).text}</div>}
      {busy && <div className="d-notice is-wait" role="status">Working… please wait.</div>}
      {previewUrl && <div className="d-notice is-plain"><a href={previewUrl} target="_blank" rel="noreferrer">Open preview</a></div>}
      {ask === "send" && <div className="d-notice is-wait" role="alertdialog" aria-label="Confirm sending">Send this agreement to <b>{a.recipient_email}</b>? After sending, its text can no longer be changed. <div className="d-btn-row" style={{ marginTop: 8 }}><button type="button" className="d-btn is-sm is-primary" disabled={!!busy} onClick={() => run("send", {}, "Sent for signature.")}>Yes, send it</button><button type="button" className="d-btn is-sm" onClick={() => setAsk("")}>Not yet</button></div></div>}
      {ask === "cancel" && <div className="d-notice is-stop" role="alertdialog" aria-label="Confirm cancelling">Cancel this agreement? The signing link will stop working. <div className="d-btn-row" style={{ marginTop: 8 }}><button type="button" className="d-btn is-sm is-danger" disabled={!!busy} onClick={() => run("cancel", {}, "Agreement cancelled.")}>Yes, cancel it</button><button type="button" className="d-btn is-sm" onClick={() => setAsk("")}>Keep it</button></div></div>}
      {ask === "delete" && <div className="d-notice is-stop" role="alertdialog" aria-label="Confirm deleting"><b>Delete {a.reference}?</b> {a.status === "completed" ? "This agreement is signed. Deleting it removes it from your lists, the portal and every link, and you will not be able to open it again. The people who signed already have their own copy by email. For legal safety, a hidden record is kept in the database." : "It will disappear from your lists and you will not be able to open it again. A hidden record is kept in the database."}{a.status === "completed" && <label style={{ display: "block", marginTop: 8 }}>To confirm, type <b>{a.reference}</b><input className="d-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" style={{ marginTop: 4 }} /></label>}<div className="d-btn-row" style={{ marginTop: 8 }}><button type="button" className="d-btn is-sm is-danger" disabled={!!busy || (a.status === "completed" && typed.trim().toUpperCase() !== String(a.reference).toUpperCase())} onClick={async () => { const r = await run("delete", { confirmReference: typed }, "Deleted."); if (r.ok) onBack(); }}>Yes, delete it</button><button type="button" className="d-btn is-sm" onClick={() => { setAsk(""); setTyped(""); }}>Keep it</button></div></div>}
      {link && <div className="d-notice is-wait">New signing link (copy it now, it is shown once): <code style={{ wordBreak: "break-all" }}>{link}</code> <button type="button" className="d-btn is-sm" onClick={() => navigator.clipboard?.writeText(link)}><Copy size={14} /> Copy</button></div>}
      {d.chain && !d.chain.ok && <div className="d-notice is-stop" role="alert">The audit trail failed its integrity check at event {d.chain.brokenAt}. Do not rely on this record.</div>}

      {sign && (
        <section className="d-panel"><div className="d-panel-head"><div><h3>Countersign for Milink</h3><p>You are signing as Milink Digital Agency, Authorized Representative. Both signed PDFs go to {a.recipient_email} and to you.</p></div></div>
          <div className="d-panel-body">
            <p style={{ margin: "0 0 8px" }}><b>Step 1:</b> check the agreement and the other party&apos;s signature on the last page.</p>
            {signDocUrl ? <iframe title="Agreement with the other party's signature" src={`${signDocUrl}#view=FitH`} style={{ width: "100%", height: "65vh", minHeight: 420, border: "1px solid var(--d-line, #d9e1ec)", borderRadius: 12, background: "#fff" }} /> : <p>Loading the agreement…</p>}
            <p style={{ margin: "14px 0 8px" }}><b>Step 2:</b> add Milink&apos;s signature. It is placed in the Milink box on the last page.</p>
            <SignaturePad typedName="Milink Digital Agency" onChange={setSig} />
            <div className="d-btn-row" style={{ marginTop: 12 }}><button type="button" className="d-btn is-primary" disabled={!sig || busy === "countersign"} onClick={async () => { const r = await act("countersign", { signature: sig, name: "Milink Digital Agency" }, "Completed. The signed PDF and certificate were emailed."); if (r.ok) setSign(false); }}>{busy === "countersign" ? "Signing…" : "Sign and complete"}</button><button type="button" className="d-btn" onClick={() => setSign(false)}>Cancel</button></div></div></section>
      )}
      <div className="d-split">
        <section className="d-panel">
          <div className="d-panel-head"><h3>Summary</h3></div>
          <dl className="ag-facts">
            <div><dt>{a.category === "partner" ? "Partner" : "Client"}</dt><dd>{a.recipient_name}{a.company_name && <small>{a.company_name}</small>}</dd></div>
            <div><dt>Email</dt><dd>{a.recipient_email}</dd></div>
            {a.project_value_cents != null && <div><dt>Total value</dt><dd>{fmtMoney(a.project_value_cents)}</dd></div>}
            <div><dt>Sent</dt><dd>{fmtDate(a.sent_at) || "Not sent yet"}</dd></div>
            {a.sent_at && a.status !== "completed" && <div><dt>Link valid until</dt><dd>{fmtDate(a.expires_at)}</dd></div>}
            {a.completed_at && <div><dt>Completed</dt><dd>{fmtDate(a.completed_at)}</dd></div>}
            {a.decline_reason && <div><dt>Reason given</dt><dd>{a.decline_reason}</dd></div>}
          </dl>
        </section>
        <section className="d-panel">
          <div className="d-panel-head"><h3>Signatures</h3></div>
          <ul className="ag-signers">
            {d.signers.map((s) => (
              <li key={s.id} className={s.signed_at ? "is-done" : ""}>
                <span className="ag-signer-icon" aria-hidden="true">{s.signed_at ? <Check size={16} /> : <FileSignature size={16} />}</span>
                <div><b>{ROLE(a, s)}</b><span>{s.signed_name || s.name}</span></div>
                <small>{s.signed_at ? `Signed ${shortDate(s.signed_at)}` : s.email_verified_at ? "Opened, not signed" : "Waiting"}</small>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <section className="d-panel">
        <div className="d-panel-head"><h3>Activity</h3></div>
        <ol className="ag-feed">
          {[...d.events].reverse().map((e) => (
            <li key={e.id} className={/declined|cancelled|expired|failed|wrong/i.test(e.event_type) ? "is-warn" : /signed|completed/.test(e.event_type) ? "is-good" : ""}>
              <span className="ag-dot" aria-hidden="true" />
              <div><b>{e.label}</b><small>{WHO(e, a)}</small></div>
              <time dateTime={e.created_at}>{shortDate(e.created_at)}</time>
            </li>
          ))}
        </ol>
      </section>
      <section className="d-panel">
        <div className="d-panel-head"><h3>Emails sent</h3></div>
        {d.emails.length ? (
          <ul className="ag-mails">
            {d.emails.map((e) => (
              <li key={e.id}>
                <div><b>{e.subject}</b><small>To {String(e.to_email).toLowerCase() === "info@milink.ca" ? "Milink (copy)" : e.to_email}</small></div>
                <span className={cx("d-pill", e.status === "sent" ? "is-go" : e.status === "failed" ? "is-stop" : "is-wait")}>{e.status === "sent" ? "Delivered" : e.status === "failed" ? `Failed, retrying (${e.attempts})` : "Sending"}</span>
              </li>
            ))}
          </ul>
        ) : <p className="ag-empty">No emails yet.</p>}
      </section>
      {(a.content_hash || a.final_sha256) && (
        <details className="ag-tech">
          <summary>Technical record (document fingerprints)</summary>
          <p>These codes prove the PDF has not been changed. Use “Verify a PDF” on the Agreements page to check a copy.</p>
          {a.content_hash && <p><b>Agreement text</b><code>{a.content_hash}</code></p>}
          {a.final_sha256 && <p><b>Signed PDF</b><code>{a.final_sha256}</code></p>}
        </details>
      )}
    </>
  );
}

function VerifyPdf({ onBack }) {
  const [res, setRes] = useState(null);
  const check = async (file) => {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return setRes({ error: "Please choose a PDF under 3 MB." });
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = ""; buf.forEach((b) => { bin += String.fromCharCode(b); });
    setRes(await signCall("admin", "verify-pdf", { pdfBase64: btoa(bin) }));
  };
  return (
    <>
      <button type="button" className="d-btn is-sm" onClick={onBack}>← All agreements</button>
      <div className="d-page-head"><h2>Verify a signed PDF</h2><p>Checks that a PDF is byte-for-byte the signed copy or certificate Milink Sign produced. Any change to the file, even one character, makes it fail.</p></div>
      <section className="d-panel"><div className="d-panel-body d-fields">
        <label className="d-field"><span>Choose a PDF</span><input type="file" accept="application/pdf" onChange={(e) => check(e.target.files?.[0])} /></label>
        {res?.error && <div className="d-notice is-stop">{res.error}</div>}
        {res?.ok && (res.match ? <div className="d-notice is-go" role="status">Match. This is the {res.kind === "certificate" ? "certificate of completion" : "signed agreement"} for {res.reference} ({res.title}), status {res.status}.</div> : <div className="d-notice is-stop" role="status">No match. This file is not a copy Milink Sign produced, or it was changed after signing.</div>)}
        {res?.hash && <small style={{ wordBreak: "break-all" }}>SHA-256: {res.hash}</small>}
      </div></section>
    </>
  );
}

function SignSettings({ onBack }) {
  const [s, setS] = useState(null);
  const [msg, setMsg] = useState(null);
  useEffect(() => { signCall("admin", "settings-get").then((r) => r.ok && setS(r.settings)); }, []);
  const save = async () => {
    const r = await signCall("admin", "settings-save", { settings: { display_name: s.display_name, legal_entity: s.legal_entity, rep_title: s.rep_title, milink_email: s.milink_email, initial_percent: s.initial_percent, hosting_default_cents: Math.round(Number(s.hosting_dollars ?? s.hosting_default_cents / 100) * 100), link_expiry_days: s.link_expiry_days, notify_emails: s.notify_text ?? s.notify_emails.join(", ") } });
    setMsg(r.ok ? { text: "Settings saved.", tone: "go" } : { text: r.error, tone: "stop" });
    if (r.ok) setS(r.settings);
  };
  if (!s) return <p>Loading…</p>;
  const f = (key, label, extra = {}) => <label className="d-field"><span>{label}</span><input value={s[key] ?? ""} onChange={(e) => setS({ ...s, [key]: e.target.value })} {...extra} /></label>;
  return (
    <>
      <button type="button" className="d-btn is-sm" onClick={onBack}>← All agreements</button>
      <div className="d-page-head"><h2>Agreement settings</h2><p>Defaults used when you create agreements. Existing agreements are never changed.</p></div>
      {msg && <div className={cx("d-notice", `is-${msg.tone}`)} role="status">{msg.text}</div>}
      <section className="d-panel"><div className="d-panel-body d-fields">
        {f("display_name", "Name shown to recipients")}
        {f("legal_entity", "Legal entity on agreements")}
        {f("rep_title", "Milink signer title")}
        {f("milink_email", "Milink contact email")}
        <div className="d-fields d-fields-2">
          {f("initial_percent", "Default initial payment (%)", { inputMode: "decimal" })}
          <label className="d-field"><span>Default first-year hosting and domain (CAD)</span><input inputMode="decimal" value={s.hosting_dollars ?? (s.hosting_default_cents / 100).toFixed(2)} onChange={(e) => setS({ ...s, hosting_dollars: e.target.value })} /></label>
          {f("link_expiry_days", "Signing link valid for (days)", { inputMode: "numeric" })}
        </div>
        <label className="d-field"><span>Send status emails to (comma separated)</span><input value={s.notify_text ?? s.notify_emails.join(", ")} onChange={(e) => setS({ ...s, notify_text: e.target.value })} /></label>
        <div className="d-btn-row"><button type="button" className="d-btn is-primary" onClick={save}>Save settings</button></div>
      </div></section>
    </>
  );
}
