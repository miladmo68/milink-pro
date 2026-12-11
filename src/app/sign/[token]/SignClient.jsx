"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, FileText, Lock, Mail, ShieldCheck, XCircle } from "lucide-react";
import PdfSigner from "../../../components/sign/PdfSigner.jsx";
import "../../../styles/sign.css";

const api = (token, action, body) => fetch(`/api/sign/public/${encodeURIComponent(token)}/${action}`, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
const bold = (text) => String(text).split("**").map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>));

/** Six boxes for the one-time code. Typing moves forward, Backspace moves back, and pasting or phone autofill fills all six. */
function CodeBoxes({ value, onChange, onComplete, disabled }) {
  const refs = useRef([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || "");
  const setAll = (next) => { const clean = next.replace(/\D/g, "").slice(0, 6); onChange(clean); if (clean.length === 6) onComplete?.(clean); return clean; };
  const put = (i, raw) => {
    const typed = raw.replace(/\D/g, "");
    if (!typed) return;
    if (typed.length > 1) { const clean = setAll(typed); refs.current[Math.min(clean.length, 5)]?.focus(); return; }
    const arr = digits.slice(); arr[i] = typed; const joined = arr.join("");
    setAll(joined.length > i ? joined : value);
    refs.current[Math.min(i + 1, 5)]?.focus();
  };
  const key = (i, e) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      const arr = digits.slice();
      if (arr[i]) { arr[i] = ""; onChange(arr.join("")); } else if (i > 0) { arr[i - 1] = ""; onChange(arr.join("")); refs.current[i - 1]?.focus(); }
    } else if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
    else if (e.key === "ArrowRight" && i < 5) refs.current[i + 1]?.focus();
  };
  return (
    <div className="ms-otp" role="group" aria-label="6-digit verification code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          className={`ms-otp-box ${d ? "is-filled" : ""}`}
          value={d}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={i === 0 ? 6 : 1}
          aria-label={`Digit ${i + 1}`}
          disabled={disabled}
          autoFocus={i === 0}
          onChange={(e) => put(i, e.target.value)}
          onKeyDown={(e) => key(i, e)}
          onPaste={(e) => { e.preventDefault(); const clean = setAll(e.clipboardData.getData("text")); refs.current[Math.min(clean.length, 5)]?.focus(); }}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}

function Steps({ step }) {
  const steps = [["verify", "Verify email"], ["review", "Review and sign"], ["done", "Done"]];
  const at = steps.findIndex(([k]) => k === step);
  return (
    <ol className="ms-stepper" aria-label="Progress">
      {steps.map(([k, label], i) => (
        <li key={k} className={i < at ? "is-done" : i === at ? "is-on" : ""} aria-current={i === at ? "step" : undefined}>
          <span className="ms-stepper-dot" aria-hidden="true">{i < at ? <Check size={14} /> : i + 1}</span>
          <span className="ms-stepper-label">{label}</span>
        </li>
      ))}
    </ol>
  );
}

function Footer() {
  return <footer className="ms-foot">Questions about this agreement? Write to <a href="mailto:info@milink.ca">info@milink.ca</a>. Secured by Milink Sign.</footer>;
}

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
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [sig, setSig] = useState(null);
  const [consent, setConsent] = useState(false);
  const [depositAck, setDepositAck] = useState(false);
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
    if (r.ok) { setDoc(r); const parts = String(r.signerName || "").trim().split(/\s+/).filter(Boolean); setFirst(parts[0] || ""); setLast(parts.slice(1).join(" ")); setName(parts.join(" ")); setStep(r.alreadySigned ? "done" : "review"); if (r.alreadySigned) setOutcome("signed"); }
    else if (r.code === "unverified") setStep("verify");
    else setError(r.message || "This link is not available.");
  }, [token]);

  const run = async (fn) => { setBusy(true); setError(""); try { await fn(); } catch { setError("The connection failed. Please try again."); } finally { setBusy(false); } };

  const [wait, setWait] = useState(0);
  useEffect(() => { if (!wait) return undefined; const t = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(t); }, [wait]);
  const sendCode = () => run(async () => {
    const r = await api(token, "otp", {});
    if (r.ok) { setCodeSent(true); setCode(""); setWait(30); } else setError(r.message || "We could not send the code.");
  });
  const verify = (value = code) => run(async () => {
    const r = await api(token, "verify", { code: value });
    if (r.ok) { setCode(""); await loadDoc(); } else setError(r.message || "That code is not correct.");
  });
  const sign = () => run(async () => {
    const r = await api(token, "sign", { typedName: name, signature: sig, consent, depositAck });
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
      <span className="ms-secure"><Lock size={13} aria-hidden="true" /> Secure signing</span>
    </header>
  );

  if (!info) return <main className="ms-page">{header}<div className="ms-wrap is-narrow"><div className="ms-card ms-center-card"><span className="ms-spinner" aria-hidden="true" /><p>Loading your agreement…</p></div></div></main>;
  if (unavailable) return (
    <main className="ms-page">{header}
      <div className="ms-wrap is-narrow"><div className="ms-card ms-center-card" role="alert"><span className="ms-badge is-stop" aria-hidden="true"><XCircle size={26} /></span><h1>This link can&apos;t be used</h1><p>{info.message}</p><p>If you think this is a mistake, reply to the email you received or write to <a href="mailto:info@milink.ca">info@milink.ca</a>.</p></div><Footer /></div>
    </main>
  );

  return (
    <main className="ms-page">
      {header}
      <div className={`ms-wrap ${step === "review" ? "" : "is-narrow"}`}>
        <Steps step={step} />
        <div className="ms-card ms-doc-head">
          <span className="ms-doc-icon" aria-hidden="true"><FileText size={22} /></span>
          <div>
            <h1>{info.title}</h1>
            <div className="ms-chips"><span>Ref. <b>{info.reference}</b></span><span><Mail size={13} aria-hidden="true" /> {info.maskedEmail}</span></div>
          </div>
        </div>

        {step === "verify" && (
          <div className="ms-card ms-center-card ms-verify">
            <span className="ms-badge" aria-hidden="true"><ShieldCheck size={26} /></span>
            <h2>Confirm it&apos;s you</h2>
            {info.status === "signed" ? <div className="ms-alert is-info">This agreement has already been signed. Verify your email to view it.</div> : null}
            {!codeSent ? (
              <>
                <p>To keep this agreement private, we&apos;ll email a 6-digit code to <b>{info.maskedEmail}</b>.</p>
                <button type="button" className="ms-btn is-primary ms-wide" onClick={sendCode} disabled={busy}>{busy ? "Sending…" : "Email me a code"}</button>
              </>
            ) : (
              <>
                <p>Enter the 6-digit code we sent to <b>{info.maskedEmail}</b>. It expires in 10 minutes.</p>
                <CodeBoxes value={code} onChange={setCode} onComplete={(c) => { if (!busy) verify(c); }} disabled={busy} />
                <button type="button" className="ms-btn is-primary ms-wide" onClick={() => verify()} disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Verify and continue"}</button>
                <p className="ms-small">Didn&apos;t get it? Check your spam folder, or{" "}
                  {wait ? <span>send a new code in {wait}s</span> : <button type="button" className="ms-link" onClick={sendCode} disabled={busy}>send a new code</button>}.
                </p>
              </>
            )}
            {error && <div className="ms-alert is-error" role="alert">{error}</div>}
          </div>
        )}

        {step === "review" && doc && (
          <>
            <div className="ms-card ms-intro">
              <h2>Review and sign</h2>
              <p>Read the agreement below. On the last page, tap the yellow boxes to add your name and your signature. Nothing is signed until you press <b>Finish and sign</b>.</p>
            </div>
            <PdfSigner
              pdfUrl={`/api/sign/public/${encodeURIComponent(token)}/pdf`}
              fields={doc.fields}
              first={first}
              last={last}
              onName={(f, l) => { setFirst(f); setLast(l); setName(`${f} ${l}`.trim().replace(/\s+/g, " ")); }}
              sig={sig}
              onSig={setSig}
            />
            <div className="ms-card ms-finish">
              {doc.depositTerms && (
                <div className="ms-terms" role="region" aria-label="Deposit and cancellation terms">
                  <h3>Deposit and cancellation</h3>
                  <p>{doc.depositTerms}</p>
                  <label className="ms-check"><input type="checkbox" checked={depositAck} onChange={(e) => setDepositAck(e.target.checked)} /><span>I understand and accept the deposit and cancellation terms above.</span></label>
                </div>
              )}
              <label className="ms-check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>I have read this agreement and agree to it. I agree to sign it electronically, and I understand my electronic signature has the same effect as a handwritten one.</span></label>
              {error && <div className="ms-alert is-error" role="alert">{error}</div>}
              {(!sig || !/\p{L}/u.test(first) || !/\p{L}/u.test(last)) && <p className="ms-hint">Add your name and signature in the yellow boxes on the last page first.</p>}
              <div className="ms-row ms-center">
                <button type="button" className="ms-btn is-primary ms-big" onClick={sign} disabled={busy || !consent || (doc.depositTerms && !depositAck) || !sig || !/\p{L}/u.test(first) || !/\p{L}/u.test(last)}>{busy ? "Signing…" : "Finish and sign"}</button>
              </div>
              <div className="ms-center"><button type="button" className="ms-link" onClick={() => setDeclining(true)} disabled={busy}>I do not want to sign this agreement</button></div>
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
          <div className="ms-card ms-center-card ms-done" role="status">
            {outcome === "declined" ? (
              <><span className="ms-badge is-plain" aria-hidden="true"><XCircle size={28} /></span><h2>Your choice was recorded</h2><p>MiLink has been told you declined this agreement. Nothing was signed.</p></>
            ) : (
              <><span className="ms-badge is-go" aria-hidden="true"><CheckCircle2 size={30} /></span>
                <h2>{info.completed ? "This agreement is fully signed" : "Thank you, you signed"}</h2>
                <p>{info.completed ? "Both parties have signed. The signed copy was emailed to you." : "MiLink will now countersign. You will receive the signed PDF, with both signatures, by email."}</p></>
            )}
            <p className="ms-small">You can close this page. If you have a MiLink account, the signed PDF also appears in your workspace under <a href="/portal?tab=agreements">Proposal &amp; payment</a>.</p>
          </div>
        )}
        <Footer />
      </div>
    </main>
  );
}
