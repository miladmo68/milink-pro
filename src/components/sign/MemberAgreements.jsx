"use client";

import { useEffect, useState } from "react";
import { Download, FileSignature } from "lucide-react";
import { STATUS, fmtDate, openInNewTab, signCall } from "./signApi.js";

const cx = (...v) => v.filter(Boolean).join(" ");

/** "My agreements" for a signed-in client: only their own, with a button that opens the signing page or the signed PDF. */
export default function MemberAgreements({ embedded = false, hideEmpty = false, emptyText = "" }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { signCall("me", "list").then((r) => (r.ok ? setItems(r.items) : setError(r.error))); }, []);

  const [busy, setBusy] = useState("");
  // Opens the signing page in this tab (it is a full page, not a file).
  const open = async (id) => {
    setBusy(`sign-${id}`); setError("");
    const r = await signCall("me", "link", { id });
    if (r.ok && r.link) { window.location.href = r.link; return; }
    setBusy(""); setError(r.error || r.message || "This agreement is not available.");
  };
  const download = async (id, kind) => {
    setBusy(`${kind}-${id}`); setError("");
    try {
      const opened = await openInNewTab(async () => { const r = await signCall("me", "download", { id, kind }); if (!r.ok) throw new Error(r.error || "That file is not available yet."); return r.url; });
      if (!opened) setError("That file is not available yet.");
    } catch (e) { setError(e.message || "That file is not available yet."); }
    setBusy("");
  };

  return (
    <div className={embedded ? "d-stack" : "d-page"}>
      {!embedded && <div className="d-page-head"><h2>Agreements</h2><p>Agreements MiLink has sent you to review and sign.</p></div>}
      {error && <div className="d-notice is-stop" role="alert">{error}</div>}
      {!(hideEmpty && items !== null && !items.length) && <section className="d-panel" aria-label="Your agreements">
        {items === null ? <div className="d-panel-body"><p>Loading…</p></div> : items.length ? (
          <ul className="d-list">{items.map((a) => {
            const [label, tone] = STATUS[a.status] || [a.status, "is-plain"];
            return (
              <li key={a.id} className="d-agree-row">
                <span className="d-row-icon is-brand"><FileSignature size={18} /></span>
                <span className="d-row-main"><b>{a.title}</b><small>{a.reference} · sent {fmtDate(a.sent_at)}</small></span>
                <span className={cx("d-pill", tone)}>{a.status === "awaiting_milink" ? "Signed by you, waiting for MiLink" : label}</span>
                <span className="d-agree-actions">
                {["sent", "viewed"].includes(a.status) && <button type="button" className="d-btn is-sm is-primary" disabled={Boolean(busy)} onClick={() => open(a.id)}>{busy === `sign-${a.id}` ? "Opening…" : "Review and sign"}</button>}
                {a.status === "completed" && <><button type="button" className="d-btn is-sm" disabled={Boolean(busy)} onClick={() => download(a.id, "final")}><Download size={14} /> {busy === `final-${a.id}` ? "Opening…" : "Signed PDF"}</button><button type="button" className="d-btn is-sm" disabled={Boolean(busy)} onClick={() => download(a.id, "certificate")}>{busy === `certificate-${a.id}` ? "Opening…" : "Certificate"}</button></>}
                </span>
              </li>
            );
          })}</ul>
        ) : <div className="d-empty"><FileSignature size={28} aria-hidden="true" /><p>{emptyText || "No agreements yet. When MiLink sends you one, it appears here and in your email."}</p></div>}
      </section>}
    </div>
  );
}
