"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Replaces a submit button: opens a modal, and only submits the parent form on confirm.
export default function Confirm({ children, name, value, title, message, confirmLabel = "Confirm", className = "btn sm danger", danger = true }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null), cancel = useRef(null), submit = useRef(null);

  useEffect(() => {
    if (!open) return;
    cancel.current?.focus();
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; trigger.current?.focus(); };
  }, [open]);

  const go = () => { setOpen(false); trigger.current?.form?.requestSubmit(submit.current || undefined); };

  return (
    <>
      {name && <button type="submit" ref={submit} name={name} value={value} hidden />}
      <button type="button" ref={trigger} className={className} onClick={() => setOpen(true)}>{children}</button>
      {open && createPortal(
        <div className="modal-bg" onMouseDown={() => setOpen(false)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="m-t" aria-describedby="m-d" onMouseDown={(e) => e.stopPropagation()}>
            <div className={`modal-ic ${danger ? "" : "info"}`}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
            </div>
            <h3 id="m-t">{title}</h3>
            <p id="m-d" className="muted">{message}</p>
            <div className="modal-act">
              <button type="button" ref={cancel} className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
              <button type="button" className={`btn ${danger ? "red" : ""}`} onClick={go}>{confirmLabel}</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
