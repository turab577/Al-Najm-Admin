"use client";
import { useEffect, useRef, useState } from "react";

// Themed dropdown that posts its value through a hidden input, so it works in server-action forms.
// options: string[] | {value,label}[]
export default function Select({ name, options, defaultValue = "", placeholder = "Select…", required, compact }) {
  const opts = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const [value, setValue] = useState(defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState({});
  const wrap = useRef(null), btn = useRef(null);
  const searchable = opts.length > 7;
  const shown = q ? opts.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())) : opts;
  const current = opts.find((o) => o.value === value);

  // The list is position:fixed so it is not clipped by scrolling tables.
  const show = () => {
    const r = btn.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const up = below < 280 && r.top > below;
    setPos({ left: r.left, minWidth: Math.max(r.width, 180), ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
    setQ(""); setHi(Math.max(0, opts.findIndex((o) => o.value === value))); setOpen(true);
  };
  const pick = (o) => { setValue(o.value); setOpen(false); btn.current?.focus(); };

  useEffect(() => {
    const form = btn.current?.form;
    const reset = () => setValue(defaultValue ?? "");
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [defaultValue]);

  useEffect(() => {
    if (!open) return;
    const away = (e) => !wrap.current?.contains(e.target) && setOpen(false);
    const scroll = (e) => !wrap.current?.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", away);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", scroll);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("scroll", scroll, true); window.removeEventListener("resize", scroll); };
  }, [open]);

  const onKey = (e) => {
    if (e.key === "Escape") { if (open) { e.preventDefault(); setOpen(false); btn.current.focus(); } return; }
    if (e.key === "Tab") return setOpen(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return show();
      const n = shown.length || 1;
      setHi((h) => (h + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    }
    if (e.key === "Enter" || (e.key === " " && !searchable)) {
      e.preventDefault();
      if (!open) return show();
      if (shown[hi]) pick(shown[hi]);
    }
  };

  return (
    <div className={`sel ${open ? "open" : ""} ${compact ? "compact" : ""}`} ref={wrap} onKeyDown={onKey}>
      <input type="hidden" name={name} value={value} />
      {required && <input className="sel-req" tabIndex={-1} aria-hidden required value={value} onChange={() => {}} />}
      <button type="button" ref={btn} className="sel-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? setOpen(false) : show())}>
        <span className={current ? "" : "ph"}>{current ? current.label : placeholder}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="sel-pop" style={pos}>
          {searchable && <input className="sel-search" autoFocus placeholder="Search…" value={q} onChange={(e) => { setQ(e.target.value); setHi(0); }} />}
          <ul role="listbox">
            {shown.map((o, i) => (
              <li key={o.value} role="option" aria-selected={o.value === value} className={`${o.value === value ? "on" : ""} ${i === hi ? "hi" : ""}`}
                onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(o); }}>
                {o.label}
                {o.value === value && <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M20 6 9 17l-5-5" /></svg>}
              </li>
            ))}
            {!shown.length && <li className="empty">No matches</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
