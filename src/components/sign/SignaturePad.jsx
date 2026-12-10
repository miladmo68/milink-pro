"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import "../../styles/sign.css";

/**
 * Draw-or-type signature. Reports { method: "draw", dataUrl } / { method: "type" } / null through onChange.
 * A drawn signature is a plain PNG of the strokes: no biometric or pressure data is captured.
 */
export default function SignaturePad({ typedName = "", onChange }) {
  const [mode, setMode] = useState("draw");
  const canvas = useRef(null);
  const drawing = useRef(false);
  const dirty = useRef(false);

  const setup = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = c.getBoundingClientRect();
    c.width = Math.round(width * ratio);
    c.height = Math.round(height * ratio);
    const ctx = c.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0b1b3a";
  }, []);

  useEffect(() => {
    if (mode === "draw") setup();
  }, [mode, setup]);

  useEffect(() => {
    onChange?.(mode === "type" ? { method: "type" } : dirty.current ? { method: "draw", dataUrl: canvas.current?.toDataURL("image/png") } : null);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const point = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const start = (e) => {
    e.preventDefault();
    canvas.current.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    const ctx = canvas.current.getContext("2d");
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.01, p.y + 0.01);
    ctx.stroke();
  };
  const move = (e) => {
    if (!drawing.current) return;
    e.preventDefault();
    const ctx = canvas.current.getContext("2d");
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    dirty.current = true;
    onChange?.({ method: "draw", dataUrl: canvas.current.toDataURL("image/png") });
  };
  const clear = () => {
    dirty.current = false;
    setup();
    onChange?.(null);
  };

  return (
    <div>
      <div className="ms-tabs" role="tablist" aria-label="Signature style">
        <button type="button" role="tab" aria-selected={mode === "draw"} className={`ms-tab ${mode === "draw" ? "is-on" : ""}`} onClick={() => setMode("draw")}>Draw</button>
        <button type="button" role="tab" aria-selected={mode === "type"} className={`ms-tab ${mode === "type" ? "is-on" : ""}`} onClick={() => setMode("type")}>Type</button>
      </div>
      {mode === "draw" ? (
        <>
          <canvas ref={canvas} className="ms-pad" aria-label="Draw your signature here" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerLeave={end} onPointerCancel={end} />
          <div className="ms-row" style={{ marginTop: 8 }}>
            <button type="button" className="ms-link" onClick={clear}>Clear and start again</button>
          </div>
        </>
      ) : (
        <div className="ms-typed" aria-live="polite">{typedName || "Your typed name appears here"}</div>
      )}
    </div>
  );
}
