"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, Lock, ShieldCheck } from "lucide-react";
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
  const [step, setStep] = useState("verify"); // verify | review | done
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [sig, setSig] = useState(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [outcome, setOutcome] = useState("");

  useEffect(() => {
    api(token, "info").then(setInfo);
  }, [token]);

  const loadDoc = useCallback(async () => {
    const r = await api(token, "document");
    if (r.ok) { setDoc(r); setName(r.signerName || ""); setStep(r.alreadySigned ? "done" : "review"); if (r.alreadySigned) setOutcome("signed"); }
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

  const stepNames = [["verify", "Verify email"], ["review", "Review and sign"], ["done", "Done"]];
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

        {step === "review" && doc && (
          <>
            <Document content={doc.content} />
            <div className="ms-row"><a className="ms-btn" href={`/api/sign/public/${encodeURIComponent(token)}/pdf`} target="_blank" rel="noopener noreferrer"><Download size={16} aria-hidden="true" /> Open as PDF</a></div>
            <div className="ms-card">
              <h2>Sign this agreement</h2>
              <p>Type your full legal name to confirm who is signing, then add your signature.</p>
              <label className="ms-field"><span>Full legal name</span><input className="ms-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} /></label>
              <SignaturePad typedName={name} onChange={setSig} />
              <label className="ms-check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>I have read this agreement and agree to it. I agree to sign it electronically, and I understand my electronic signature has the same effect as a handwritten one.</span></label>
              {error && <div className="ms-alert is-error" role="alert">{error}</div>}
              <div className="ms-row">
                <button type="button" className="ms-btn is-primary" onClick={sign} disabled={busy || !consent || name.trim().length < 2 || !sig}>{busy ? "Signing…" : "Sign agreement"}</button>
                <button type="button" className="ms-btn is-danger" onClick={() => setDeclining(true)} disabled={busy}>Decline</button>
              </div>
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
                <p>{info.completed ? "Both parties have signed. The signed copy was emailed to you." : "Milink will review and countersign. You will receive the fully signed PDF and a certificate of completion by email."}</p></>
            )}
            <p>You can close this page.</p>
          </div>
        )}
      </div>
    </main>
  );
}
