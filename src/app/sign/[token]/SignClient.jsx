"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Download, Lock, ShieldCheck } from "lucide-react";
import SignaturePad from "../../../components/sign/SignaturePad.jsx";
import "../../../styles/sign.css";

const api = (token, action, body) => fetch(`/api/sign/public/${encodeURIComponent(token)}/${action}`, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
const bold = (text) => String(text).split("**").map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>));

function Document({ content }) {
  if (!content) return null;
  return (
    <div className="ms-doc" tabIndex={0} aria-label="Agreement text">
      {content.subtitle && <p className="ms-sub">{content.subtitle}</p>}
      {content.sections.map((s, i) => (
        <section key={s.id || i}>
          <h3>{i + 1}. {s.title}</h3>
          {s.blocks.map((b, j) => {
            if (b.t === "p") return <p key={j}>{bold(b.text)}</p>;
            if (b.t === "ul") return <ul key={j}>{b.items.map((it, k) => <li key={k}>{bold(it)}</li>)}</ul>;
            if (b.t === "note") return <p key={j} className="ms-note">{bold(b.text)}</p>;
            if (b.t === "kv") return <table key={j} className="ms-kv"><tbody>{b.rows.map((r, k) => <tr key={k}><th>{r[0]}</th><td>{bold(r[1])}</td></tr>)}</tbody></table>;
            if (b.t === "table") return <table key={j}><thead><tr>{b.head.map((h, k) => <th key={k}>{h}</th>)}</tr></thead><tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, m) => <td key={m}>{bold(c)}</td>)}</tr>)}</tbody></table>;
            return null;
          })}
        </section>
      ))}
    </div>
  );
}

export default function SignClient({ token }) {
  const [info, setInfo] = useState(null);
  const [doc, setDoc] = useState(null);
  const [step, setStep] = useState("verify"); // verify | read | name | sign | done
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [sig, setSig] = useState(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [outcome, setOutcome] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewError, setPreviewError] = useState("");
  const previewRef = useRef("");

  // Live preview: the real signature page with the typed name and signature in place. Nothing is saved until "Sign agreement".
  useEffect(() => {
    if (step !== "sign" || !sig) return undefined;
    let off = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/sign/public/${encodeURIComponent(token)}/preview-signature`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ typedName: name, signature: sig }) });
        if (off) return;
        if (!res.ok) { const j = await res.json().catch(() => ({})); setPreviewError(j.message || "The preview could not be created. You can still sign."); return; }
        const url = URL.createObjectURL(await res.blob());
        if (off) { URL.revokeObjectURL(url); return; }
        if (previewRef.current) URL.revokeObjectURL(previewRef.current);
        previewRef.current = url; setPreviewUrl(url); setPreviewError("");
      } catch { if (!off) setPreviewError("The preview could not load. You can still sign."); }
    }, 450);
    return () => { off = true; clearTimeout(timer); };
  }, [step, sig, name, token]);
  useEffect(() => () => { if (previewRef.current) URL.revokeObjectURL(previewRef.current); }, []);

  useEffect(() => {
    api(token, "info").then(setInfo);
  }, [token]);

  const loadDoc = useCallback(async () => {
    const r = await api(token, "document");
    if (r.ok) { setDoc(r); const parts = String(r.signerName || "").trim().split(/\s+/).filter(Boolean); setFirst(parts[0] || ""); setLast(parts.slice(1).join(" ")); setName(parts.join(" ")); setStep(r.alreadySigned ? "done" : "read"); if (r.alreadySigned) setOutcome("signed"); }
    else if (r.code === "unverified") setStep("verify");
    else setError(r.message || "This link is not available.");
  }, [token]);

  const run = async (fn) => { setBusy(true); setError(""); try { await fn(); } catch { setError("The connection failed. Please try again."); } finally { setBusy(false); } };

  const sendCode = () => run(async () => {
    const r = await api(token, "otp", {});
    if (r.ok) setCodeSent(true); else setError(r.message || "We could not send the code.");
  });
  const verify = () => run(async () => {
    const r = await api(token, "verify", { code });
    if (r.ok) { setCode(""); await loadDoc(); } else setError(r.message || "That code is not correct.");
  });
  const sign = () => run(async () => {
    const r = await api(token, "sign", { typedName: name, signature: sig, consent });
    if (r.ok) { setOutcome("signed"); setStep("done"); } else setError(r.message || "Signing failed.");
  });
  const decline = () => run(async () => {
    const r = await api(token, "decline", { reason });
    if (r.ok) { setOutcome("declined"); setStep("done"); } else setError(r.message || "Could not record your choice.");
  });

  const unavailable = info && !info.ok;
  const header = (
    <header className="ms-top">
      <a className="ms-brand" href="https://milink.ca">Mi<b>Link</b></a>
      <span className="ms-secure"><Lock size={14} aria-hidden="true" /> Secure electronic signing</span>
    </header>
  );

  if (!info) return <main className="ms-page">{header}<div className="ms-wrap"><div className="ms-card"><p>Loading your agreement…</p></div></div></main>;
  if (unavailable) return (
    <main className="ms-page">{header}
      <div className="ms-wrap"><div className="ms-card" role="alert"><h1>This link can&apos;t be used</h1><p>{info.message}</p><p>If you think this is a mistake, reply to the email you received or write to <a href="mailto:info@milink.ca">info@milink.ca</a>.</p></div></div>
    </main>
  );

  const stepNames = [["verify", "Verify email"], ["read", "Read"], ["name", "Your name"], ["sign", "Sign"], ["done", "Done"]];
  const order = stepNames.map(([k]) => k);
  return (
    <main className="ms-page">
      {header}
      <div className="ms-wrap">
        <div className="ms-steps" aria-label="Progress">{stepNames.map(([k, label], i) => <span key={k} className={order.indexOf(step) === i ? "is-on" : order.indexOf(step) > i ? "is-done" : ""}>{i + 1}. {label}</span>)}</div>
        <div className="ms-card">
          <h1>{info.title}</h1>
          <div className="ms-meta"><span>Reference <b>{info.reference}</b></span><span>Sent to <b>{info.maskedEmail}</b></span></div>
        </div>

        {step === "verify" && (
          <div className="ms-card">
            <h2><ShieldCheck size={18} style={{ verticalAlign: -3 }} aria-hidden="true" /> Confirm it&apos;s you</h2>
            {info.status === "signed" ? <div className="ms-alert is-info">This agreement has already been signed. Verify your email to view it.</div> : null}
            <p>We will email a 6-digit code to <b>{info.maskedEmail}</b>. Enter it here to open your agreement.</p>
            {!codeSent ? (
              <button type="button" className="ms-btn is-primary" onClick={sendCode} disabled={busy}>{busy ? "Sending…" : "Email me a code"}</button>
            ) : (
              <>
                <label className="ms-field"><span>Verification code</span>
                  <input className="ms-input ms-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} aria-label="6-digit verification code" />
                </label>
                <div className="ms-row">
                  <button type="button" className="ms-btn is-primary" onClick={verify} disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Verify and continue"}</button>
                  <button type="button" className="ms-link" onClick={sendCode} disabled={busy}>Send a new code</button>
                </div>
              </>
            )}
            {error && <div className="ms-alert is-error" role="alert">{error}</div>}
          </div>
        )}

        {(step === "read" || step === "name" || step === "sign") && doc && (
          <>
            {step === "read" && (
              <>
                <div className="ms-card">
                  <h2>Step 2: Read the agreement</h2>
                  <p>This is the actual agreement. Scroll through all of it. The next step asks for your name.</p>
                  <iframe className="ms-pdf" title="The agreement (PDF)" src={`/api/sign/public/${encodeURIComponent(token)}/pdf#toolbar=1&navpanes=0&view=FitH`} />
                  <p className="ms-hint">On a phone and the PDF shows only one page? Tap <b>Open the PDF</b> to read all of it.</p>
                  <div className="ms-row">
                    <a className="ms-btn" href={`/api/sign/public/${encodeURIComponent(token)}/pdf`} target="_blank" rel="noopener noreferrer"><Download size={16} aria-hidden="true" /> Open the PDF</a>
                    <button type="button" className="ms-btn is-primary" onClick={() => setStep("name")}>I have read it, next <ArrowRight size={16} aria-hidden="true" /></button>
                  </div>
                  {doc.source !== "upload" && <details className="ms-details"><summary>Prefer to read it as plain text?</summary><Document content={doc.content} /></details>}
                </div>
              </>
            )}

            {step === "name" && (
              <div className="ms-card">
                <h2>Step 3: Your full legal name</h2>
                <p>Check your first and last name and correct them if needed. This is the name that appears on the signed agreement.</p>
                <div className="ms-name-grid">
                  <label className="ms-field"><span>First name(s)</span><input className="ms-input" value={first} onChange={(e) => { setFirst(e.target.value); setName(`${e.target.value} ${last}`.trim().replace(/\s+/g, " ")); }} autoComplete="given-name" maxLength={60} /></label>
                  <label className="ms-field"><span>Last name</span><input className="ms-input" value={last} onChange={(e) => { setLast(e.target.value); setName(`${first} ${e.target.value}`.trim().replace(/\s+/g, " ")); }} autoComplete="family-name" maxLength={60} /></label>
                </div>
                {(!/\p{L}/u.test(first) || !/\p{L}/u.test(last)) && <p className="ms-hint">Both your first name and your last name are needed.</p>}
                <div className="ms-row">
                  <button type="button" className="ms-btn" onClick={() => setStep("read")}><ArrowLeft size={16} aria-hidden="true" /> Back to the agreement</button>
                  <button type="button" className="ms-btn is-primary" disabled={!/\p{L}/u.test(first) || !/\p{L}/u.test(last)} onClick={() => setStep("sign")}>Next: sign <ArrowRight size={16} aria-hidden="true" /></button>
                </div>
              </div>
            )}

            {step === "sign" && (
              <div className="ms-card">
                <h2>Step 4: Sign</h2>
                <p>Signing as <b>{name.trim()}</b>. Draw or type your signature below. You will see it placed on the agreement before you confirm.</p>
                <SignaturePad typedName={name} onChange={setSig} />
                <h3 className="ms-sub-h">How it will look on the agreement</h3>
                {sig ? (previewUrl ? <iframe className="ms-pdf ms-pdf-sm" title="The signature page as it will be signed" src={`${previewUrl}#toolbar=0&navpanes=0&view=FitH`} /> : <p className="ms-hint">{previewError || "Preparing your preview…"}</p>) : <p className="ms-hint">Add your signature above and it will appear on the agreement here.</p>}
                {previewError && previewUrl && <p className="ms-hint">{previewError}</p>}
                <label className="ms-check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>I have read this agreement and agree to it. I agree to sign it electronically, and I understand my electronic signature has the same effect as a handwritten one.</span></label>
                {error && <div className="ms-alert is-error" role="alert">{error}</div>}
                <div className="ms-row">
                  <button type="button" className="ms-btn" onClick={() => setStep("name")} disabled={busy}><ArrowLeft size={16} aria-hidden="true" /> Back</button>
                  <button type="button" className="ms-btn is-primary" onClick={sign} disabled={busy || !consent || !sig}>{busy ? "Signing…" : "Sign agreement"}</button>
                </div>
              </div>
            )}

            <div className="ms-card">
              <button type="button" className="ms-link" onClick={() => setDeclining(true)} disabled={busy}>I do not want to sign this agreement</button>
              {declining && (
                <div className="ms-alert is-info" style={{ marginTop: 16 }}>
                  <label className="ms-field"><span>Tell Milink why (optional)</span><textarea className="ms-input" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
                  <div className="ms-row"><button type="button" className="ms-btn is-danger" onClick={decline} disabled={busy}>Confirm: decline to sign</button><button type="button" className="ms-link" onClick={() => setDeclining(false)}>Go back</button></div>
                </div>
              )}
            </div>
          </>
        )}

        {step === "done" && (
          <div className="ms-card ms-done" role="status">
            <CheckCircle2 size={48} aria-hidden="true" />
            {outcome === "declined" ? <><h1>Your choice was recorded</h1><p>Milink has been told you declined this agreement. Nothing was signed.</p></> : (
              <><h1>{info.completed ? "This agreement is fully signed" : "Thank you, you signed"}</h1>
                <p>{info.completed ? "Both parties have signed. The signed copy was emailed to you." : "Milink will review and countersign. You will receive the signed PDF, with both signatures, by email."}</p></>
            )}
            <p>You can close this page.</p>
          </div>
        )}
      </div>
    </main>
  );
}
