"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PenLine, UserRound, X } from "lucide-react";
import SignaturePad from "./SignaturePad.jsx";

/**
 * Shows the real agreement PDF page by page and places the signer's fields on the signature page,
 * exactly where the PDF has its blanks (positions come from the server). Nothing is saved here:
 * the parent sends the name and signature when the signer presses Finish.
 */
export default function PdfSigner({ pdfUrl, fields, first, last, onName, sig, onSig, onReady }) {
  const wrap = useRef(null);
  const [pages, setPages] = useState([]); // [{ url, w, h }]
  const [failed, setFailed] = useState("");
  const [open, setOpen] = useState(""); // "" | "name" | "signature"
  const [draftFirst, setDraftFirst] = useState(first);
  const [draftLast, setDraftLast] = useState(last);
  const [draftSig, setDraftSig] = useState(null);
  const nameRef = useRef(null);
  const sigRef = useRef(null);
  const name = `${first} ${last}`.trim().replace(/\s+/g, " ");
  const nameDone = /\p{L}/u.test(first) && /\p{L}/u.test(last);
  const sigDone = Boolean(sig);

  // Render every page once to an image. pdf.js loads only on this page.
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/build/pdf.min.js");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.js", import.meta.url).toString();
        // isEvalSupported: false closes the known font-eval issue in this pdf.js version.
        const doc = await pdfjs.getDocument({ url: pdfUrl, withCredentials: true, isEvalSupported: false }).promise;
        const width = Math.min(wrap.current?.clientWidth || 800, 900);
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const out = [];
        for (let i = 1; i <= doc.numPages; i += 1) {
          const page = await doc.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (width / base.width) * ratio });
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
          out.push({ url: canvas.toDataURL("image/png"), w: base.width, h: base.height });
          if (off) return;
          setPages([...out]);
        }
        onReady?.();
      } catch {
        if (!off) setFailed("The agreement could not be shown here.");
      }
    })();
    return () => { off = true; };
  }, [pdfUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const box = (r, page) => ({ left: `${(r.x / page.w) * 100}%`, top: `${((page.h - r.y - r.h) / page.h) * 100}%`, width: `${(r.w / page.w) * 100}%`, height: `${(r.h / page.h) * 100}%` });
  const goTo = useCallback((which) => {
    const el = which === "name" ? nameRef.current : sigRef.current;
    el?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  }, []);
  const next = !nameDone ? "name" : !sigDone ? "signature" : "";

  const openName = () => { setDraftFirst(first); setDraftLast(last); setOpen("name"); };
  const openSig = () => { if (!nameDone) { openName(); return; } setDraftSig(null); setOpen("signature"); };
  const saveName = () => { onName(draftFirst.trim(), draftLast.trim()); setOpen(""); if (sig?.method === "type") onSig({ method: "type" }); };
  const saveSig = () => { onSig(draftSig); setOpen(""); };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setOpen(""); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const sigPage = pages[fields?.pageIndex];
  const draftNameOk = /\p{L}/u.test(draftFirst) && /\p{L}/u.test(draftLast);

  return (
    <div className="pv">
      <div className="pv-bar" role="status">
        <span><b>{(nameDone ? 1 : 0) + (sigDone ? 1 : 0)} of 2</b> fields done</span>
        {next ? (
          <button type="button" className="ms-btn is-primary pv-bar-btn" onClick={() => (pages.length > fields.pageIndex ? goTo(next) : null)} disabled={pages.length <= fields?.pageIndex}>
            {pages.length <= fields?.pageIndex ? "Loading…" : next === "name" ? "Go to: your name" : "Go to: sign here"}
          </button>
        ) : <span className="pv-ready">Ready to finish below</span>}
      </div>

      <div className="pv-pages" ref={wrap}>
        {failed && <p className="ms-alert is-error">{failed}</p>}
        {!pages.length && !failed && <div className="pv-loading">Loading the agreement…</div>}
        {pages.map((p, i) => (
          <div className="pv-page" key={i} style={{ aspectRatio: `${p.w} / ${p.h}` }}>
            <img src={p.url} alt={`Agreement page ${i + 1} of ${pages.length}`} draggable={false} />
            {i === fields?.pageIndex && sigPage && (
              <>
                <button type="button" ref={nameRef} className={`pv-field is-name ${nameDone ? "is-filled" : ""}`} style={box(fields.name, sigPage)} onClick={openName} aria-label={nameDone ? `Your name: ${name}. Change` : "Add your full legal name"}>
                  {nameDone ? <span className="pv-name">{name}</span> : <span className="pv-tag"><UserRound size={13} aria-hidden="true" /> Your full name</span>}
                </button>
                <button type="button" ref={sigRef} className={`pv-field is-sig ${sigDone ? "is-filled" : ""}`} style={box(fields.signature, sigPage)} onClick={openSig} aria-label={sigDone ? "Your signature. Change" : "Sign here"}>
                  {sig?.method === "draw" ? <img src={sig.dataUrl} alt="" className="pv-sig-img" /> : sig?.method === "type" ? <span className="pv-sig-typed">{name}</span> : <span className="pv-tag"><PenLine size={13} aria-hidden="true" /> Sign here</span>}
                </button>
                <div className="pv-field is-date" style={box(fields.date, sigPage)} aria-hidden="true"><span>Added when you finish</span></div>
              </>
            )}
          </div>
        ))}
      </div>

      {open && (
        <div className="pv-modal" role="dialog" aria-modal="true" aria-labelledby="pv-modal-title" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(""); }}>
          <div className="pv-sheet">
            <div className="pv-sheet-head">
              <h2 id="pv-modal-title">{open === "name" ? "Your full legal name" : "Add your signature"}</h2>
              <button type="button" className="pv-close" onClick={() => setOpen("")} aria-label="Close"><X size={18} /></button>
            </div>
            {open === "name" ? (
              <>
                <p>Check your first and last name and correct them if needed. This is the name printed on the agreement.</p>
                <div className="ms-name-grid">
                  <label className="ms-field"><span>First name(s)</span><input className="ms-input" value={draftFirst} onChange={(e) => setDraftFirst(e.target.value)} autoComplete="given-name" maxLength={60} autoFocus /></label>
                  <label className="ms-field"><span>Last name</span><input className="ms-input" value={draftLast} onChange={(e) => setDraftLast(e.target.value)} autoComplete="family-name" maxLength={60} /></label>
                </div>
                {!draftNameOk && <p className="ms-hint">Both your first name and your last name are needed.</p>}
                <div className="ms-row"><button type="button" className="ms-btn is-primary" disabled={!draftNameOk} onClick={saveName}>Save name</button><button type="button" className="ms-btn" onClick={() => setOpen("")}>Cancel</button></div>
              </>
            ) : (
              <>
                <p>Signing as <b>{name}</b>. Draw your signature or use your typed name.</p>
                <SignaturePad typedName={name} onChange={setDraftSig} />
                <div className="ms-row"><button type="button" className="ms-btn is-primary" disabled={!draftSig} onClick={saveSig}>Place signature</button><button type="button" className="ms-btn" onClick={() => setOpen("")}>Cancel</button></div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
