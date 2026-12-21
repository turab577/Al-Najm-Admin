"use client";
import { useEffect, useRef, useState } from "react";
import { prepareImage, TYPES } from "./image";

// Cover picker: drag & drop or browse, instant preview, replace, remove (with undo).
export default function CoverInput({ current }) {
  const [preview, setPreview] = useState(current || null);
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef(null), blobUrl = useRef(null);

  useEffect(() => () => blobUrl.current && URL.revokeObjectURL(blobUrl.current), []);

  const pick = async (file) => {
    if (!file) return;
    setErr(""); setBusy(true);
    try {
      const f = await prepareImage(file);
      const dt = new DataTransfer(); dt.items.add(f); input.current.files = dt.files;
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
      blobUrl.current = URL.createObjectURL(f);
      setPreview(blobUrl.current); setRemoved(false);
    } catch (e) { setErr(e.message); input.current.value = ""; }
    setBusy(false);
  };
  const clear = () => {
    input.current.value = "";
    if (blobUrl.current) { URL.revokeObjectURL(blobUrl.current); blobUrl.current = null; }
    setPreview(null); setRemoved(!!current);
  };
  const undo = () => { setPreview(current); setRemoved(false); };

  return (
    <div className="cover-in">
      <input ref={input} type="file" name="cover" accept={TYPES.join(",")} hidden onChange={(e) => pick(e.target.files[0])} />
      {removed && <input type="hidden" name="remove_cover" value="on" />}
      {preview ? (
        <div className="cover-box">
          <img src={preview} alt="Cover preview" />
          <div className="cover-act">
            <button type="button" className="btn sm" onClick={() => input.current.click()}>Replace</button>
            <button type="button" className="btn sm danger" onClick={clear}>Remove</button>
          </div>
          {preview !== current && <span className="cover-tag">New, saved when you save the article</span>}
        </div>
      ) : (
        <button type="button" className={`drop ${over ? "over" : ""}`} onClick={() => input.current.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 16l4-4 4 4 4-6 4 6M4 4h16v16H4zM8.5 8.5h.01" /></svg>
          <b>{busy ? "Preparing…" : "Drop a cover image or click to browse"}</b>
          <span>JPG, PNG or WebP · large photos are resized automatically</span>
        </button>
      )}
      {removed && <p className="hint">Cover will be removed when you save. <button type="button" className="linkbtn" onClick={undo}>Undo</button></p>}
      {err && <p className="hint err-t">{err}</p>}
    </div>
  );
}
