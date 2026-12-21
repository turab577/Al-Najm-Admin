"use client";
import { useEffect, useRef, useState } from "react";
import { useEditor, useEditorState, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { Placeholder } from "@tiptap/extensions";
import Image from "@tiptap/extension-image";
import { uploadArticleImage } from "../../actions";
import { prepareImage, altFrom, TYPES } from "./image";

const OWN = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/articles/`;

// ---------- paste handling ----------
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s) => esc(s)
  .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`)
  .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
  .replace(/`([^`]+)`/g, "<code>$1</code>")
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');

// Plain text (or Markdown) -> HTML: headings, bullet/numbered lists, quotes, bold/italic, rules.
function textToHtml(text) {
  const out = []; let list = null, para = [];
  const flushP = () => { if (para.length) { out.push(`<p>${para.map(inline).join("<br>")}</p>`); para = []; } };
  const closeL = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const openL = (t, start) => { if (list !== t) { closeL(); out.push(t === "ol" && start > 1 ? `<ol start="${start}">` : `<${t}>`); list = t; } };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const l = raw.trimEnd(); let m;
    if (!l.trim()) { flushP(); closeL(); continue; }
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { flushP(); closeL(); const n = m[1].length; out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if ((m = l.match(/^\s*[-*•·▪◦]\s+(.*)$/))) { flushP(); openL("ul"); out.push(`<li><p>${inline(m[1])}</p></li>`); continue; }
    if ((m = l.match(/^\s*(\d+)[.)]\s+(.*)$/))) { flushP(); openL("ol", +m[1]); out.push(`<li><p>${inline(m[2])}</p></li>`); continue; }
    if ((m = l.match(/^>\s?(.*)$/))) { flushP(); closeL(); out.push(`<blockquote><p>${inline(m[1])}</p></blockquote>`); continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(l.trim())) { flushP(); closeL(); out.push("<hr>"); continue; }
    closeL(); para.push(l);
  }
  flushP(); closeL();
  return out.join("");
}
const looksStructured = (t) => /^(#{1,6}\s|\s*[-*•·▪◦]\s|\s*\d+[.)]\s|>\s?)/m.test(t) || /\*\*.+?\*\*/.test(t) || /\n\s*\n/.test(t);

// Word / Outlook: list items arrive as <p class="MsoListParagraph"> with a fake marker span. Rebuild real lists.
let skipped = 0;
function cleanPastedHtml(html) {
  html = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<\/?o:p>/g, "");
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const img of [...doc.querySelectorAll("img")]) if (!img.getAttribute("src")?.startsWith(OWN)) { img.remove(); skipped++; }
  if (!/mso-list|MsoListParagraph/i.test(html)) return doc.body.innerHTML;
  for (const p of [...doc.body.querySelectorAll("p")]) {
    const isItem = /mso-list/i.test(p.getAttribute("style") || "") || /MsoListParagraph/i.test(p.className);
    if (!isItem) continue;
    const marker = p.querySelector('[style*="mso-list:Ignore" i],[style*="mso-list: Ignore" i]');
    const mark = (marker?.textContent || "").replace(/ /g, " ").trim();
    marker?.remove();
    const tag = /^\(?[0-9a-zA-Z]{1,4}[.)]$/.test(mark) ? "OL" : "UL";
    let list = p.previousElementSibling;
    if (!(list && list.tagName === tag && list.dataset.word)) { list = doc.createElement(tag); list.dataset.word = "1"; p.before(list); }
    const li = doc.createElement("li"); li.innerHTML = p.innerHTML.replace(/^(\s|&nbsp;)+/, "");
    list.appendChild(li); p.remove();
  }
  return doc.body.innerHTML;
}

// ---------- toolbar ----------
const P = {
  bold: "M6 4h8a4 4 0 0 1 0 8H6zM6 12h9a4 4 0 0 1 0 8H6z", italic: "M19 4h-9M14 20H5M15 4 9 20", underline: "M6 4v6a6 6 0 0 0 12 0V4M4 20h16",
  strike: "M16 4H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6M4 12h16", code: "m16 18 6-6-6-6M8 6l-6 6 6 6",
  ul: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01", ol: "M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1",
  quote: "M3 21c3 0 7-1 7-8V5H3v7h4c0 4-2 5-4 5zM14 21c3 0 7-1 7-8V5h-7v7h4c0 4-2 5-4 5z", block: "M4 4h16v16H4zM9 9l-2 3 2 3M15 9l2 3-2 3",
  hr: "M3 12h18", link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  left: "M3 6h18M3 12h12M3 18h16", center: "M3 6h18M6 12h12M4 18h16", right: "M3 6h18M9 12h12M5 18h16", justify: "M3 6h18M3 12h18M3 18h18",
  image: "M4 16l4-4 4 4 4-6 4 6M4 4h16v16H4zM8.5 8.5h.01",
  undo: "M3 7v6h6M3 13a9 9 0 1 0 3-7.7L3 8", redo: "M21 7v6h-6M21 13a9 9 0 1 1-3-7.7L21 8", clear: "M4 7V4h16v3M9 20h6M12 4v16M3 3l18 18",
};
const Ic = ({ d }) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const B = ({ on, title, onClick, children, disabled }) => (
  <button type="button" className={`tb ${on ? "on" : ""}`} title={title} aria-label={title} aria-pressed={!!on} disabled={disabled}
    onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{children}</button>
);
const BLOCKS = [["Paragraph", 0], ["Heading 1", 1], ["Heading 2", 2], ["Heading 3", 3], ["Heading 4", 4], ["Heading 5", 5], ["Heading 6", 6]];

export default function RichEditor({ name, defaultValue = "" }) {
  const [html, setHtml] = useState(defaultValue);
  const [words, setWords] = useState(0);
  const [blockOpen, setBlockOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [url, setUrl] = useState("");
  const ref = useRef(null), edRef = useRef(null), fileRef = useRef(null);
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(0);

  // Upload image files and insert them at `pos` (or the cursor).
  const insertImages = async (files, pos) => {
    const imgs = [...files].filter((f) => TYPES.includes(f.type));
    if (!imgs.length) return false;
    setNote(""); setUploading((n) => n + imgs.length);
    for (const file of imgs) {
      try {
        const f = await prepareImage(file);
        const fd = new FormData(); fd.append("file", f);
        const res = await uploadArticleImage(fd);
        if (res?.error) throw new Error(res.error);
        const node = { type: "image", attrs: { src: res.url, alt: altFrom(file.name) } };
        const ed = edRef.current;
        if (pos != null) { ed.chain().focus().insertContentAt(pos, node).run(); pos = null; }
        else ed.chain().focus().insertContent(node).run();
      } catch (e) { setNote(`Image "${file.name}" failed: ${e.message}`); }
      setUploading((n) => n - 1);
    }
    return true;
  };

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["http", "https", "mailto"],
          isAllowedUri: (u, ctx) => /^(https?:|mailto:)/i.test(u) && ctx.defaultValidate(u) },
      }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Image.configure({ inline: false, allowBase64: false }),
      Placeholder.configure({ placeholder: "Start writing, or paste from Word / Google Docs…" }),
    ],
    content: defaultValue,
    editorProps: {
      attributes: { class: "rte-body", spellcheck: "true" },
      transformPastedHTML: (h) => {
        skipped = 0;
        const out = cleanPastedHtml(h);
        if (skipped) setTimeout(() => setNote(`${skipped} image(s) in the pasted content were skipped. Add them with the image button so they are stored safely.`));
        return out;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved || !event.dataTransfer?.files?.length) return false;
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        event.preventDefault();
        insertImages(event.dataTransfer.files, pos);
        return true;
      },
      handlePaste: (view, event) => {
        const dt = event.clipboardData;
        if (!dt) return false;
        if (dt.files?.length && !dt.types.includes("text/html")) { insertImages(dt.files); return true; } // screenshot / copied image
        if (dt.types.includes("text/html")) return false; // rich paste: handled by the schema + cleanPastedHtml
        const text = dt.getData("text/plain");
        if (!text || !looksStructured(text)) return false;
        edRef.current?.chain().focus().insertContent(textToHtml(text)).run();
        return true;
      },
    },
    onCreate: ({ editor }) => setWords(editor.getText().split(/\s+/).filter(Boolean).length),
    onUpdate: ({ editor }) => {
      setHtml(editor.isEmpty ? "" : editor.getHTML());
      setWords(editor.getText().split(/\s+/).filter(Boolean).length);
    },
  });
  edRef.current = editor;

  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? ({
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"), code: e.isActive("code"),
      ul: e.isActive("bulletList"), ol: e.isActive("orderedList"), quote: e.isActive("blockquote"), block: e.isActive("codeBlock"), link: e.isActive("link"),
      level: [1, 2, 3, 4, 5, 6].find((l) => e.isActive("heading", { level: l })) || 0,
      align: ["center", "right", "justify"].find((a) => e.isActive({ textAlign: a })) || "left",
      undo: e.can().undo(), redo: e.can().redo(),
      image: e.isActive("image"), alt: e.isActive("image") ? e.getAttributes("image").alt || "" : "",
    }) : {},
  }) || {};

  useEffect(() => {
    if (!blockOpen && !linkOpen) return;
    const away = (e) => !ref.current?.contains(e.target) && (setBlockOpen(false), setLinkOpen(false));
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [blockOpen, linkOpen]);

  if (!editor) return <div className="rte"><div className="rte-body muted">Loading editor…</div></div>;
  const c = () => editor.chain().focus();
  const setBlock = (lvl) => { lvl ? c().setHeading({ level: lvl }).run() : c().setParagraph().run(); setBlockOpen(false); };
  const openLink = () => { setUrl(editor.getAttributes("link").href || "https://"); setLinkOpen(true); };
  const applyLink = () => {
    const u = url.trim();
    if (!u || u === "https://") c().extendMarkRange("link").unsetLink().run();
    else if (/^(https?:\/\/|mailto:)\S+$/i.test(u)) c().extendMarkRange("link").setLink({ href: u }).run();
    else return;
    setLinkOpen(false);
  };

  return (
    <div className="rte" ref={ref}>
      <input type="hidden" name={name} value={html} />
      <input className="sel-req" tabIndex={-1} aria-hidden required value={html} onChange={() => {}} />
      <div className="rte-bar" role="toolbar" aria-label="Formatting">
        <div className="tb-drop">
          <button type="button" className="tb tb-wide" onMouseDown={(e) => e.preventDefault()} onClick={() => setBlockOpen(!blockOpen)} aria-haspopup="listbox" aria-expanded={blockOpen}>
            {BLOCKS[s.level || 0][0]}<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          {blockOpen && <ul className="tb-menu" role="listbox">{BLOCKS.map(([label, lvl]) => (
            <li key={lvl} role="option" aria-selected={s.level === lvl} className={s.level === lvl ? "on" : ""} onMouseDown={(e) => { e.preventDefault(); setBlock(lvl); }}>
              {lvl ? <span className={`hx h${lvl}`}>{label}</span> : label}
            </li>))}</ul>}
        </div>
        <i className="sep" />
        <B title="Bold (Ctrl+B)" on={s.bold} onClick={() => c().toggleBold().run()}><Ic d={P.bold} /></B>
        <B title="Italic (Ctrl+I)" on={s.italic} onClick={() => c().toggleItalic().run()}><Ic d={P.italic} /></B>
        <B title="Underline (Ctrl+U)" on={s.underline} onClick={() => c().toggleUnderline().run()}><Ic d={P.underline} /></B>
        <B title="Strikethrough" on={s.strike} onClick={() => c().toggleStrike().run()}><Ic d={P.strike} /></B>
        <B title="Inline code" on={s.code} onClick={() => c().toggleCode().run()}><Ic d={P.code} /></B>
        <i className="sep" />
        <B title="Bullet list" on={s.ul} onClick={() => c().toggleBulletList().run()}><Ic d={P.ul} /></B>
        <B title="Numbered list" on={s.ol} onClick={() => c().toggleOrderedList().run()}><Ic d={P.ol} /></B>
        <B title="Quote" on={s.quote} onClick={() => c().toggleBlockquote().run()}><Ic d={P.quote} /></B>
        <B title="Code block" on={s.block} onClick={() => c().toggleCodeBlock().run()}><Ic d={P.block} /></B>
        <B title="Divider" onClick={() => c().setHorizontalRule().run()}><Ic d={P.hr} /></B>
        <i className="sep" />
        {["left", "center", "right", "justify"].map((a) => (
          <B key={a} title={`Align ${a}`} on={s.align === a} onClick={() => c().setTextAlign(a).run()}><Ic d={P[a]} /></B>
        ))}
        <i className="sep" />
        <div className="tb-drop">
          <B title="Link" on={s.link || linkOpen} onClick={openLink}><Ic d={P.link} /></B>
          {linkOpen && (
            <div className="tb-menu tb-link">
              <input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyLink(); } if (e.key === "Escape") setLinkOpen(false); }} />
              <button type="button" className="btn sm" onClick={applyLink}>Apply</button>
              {s.link && <button type="button" className="btn sm ghost" onClick={() => { c().extendMarkRange("link").unsetLink().run(); setLinkOpen(false); }}>Remove</button>}
            </div>
          )}
        </div>
        <B title="Insert image" disabled={uploading > 0} onClick={() => fileRef.current.click()}><Ic d={P.image} /></B>
        <input ref={fileRef} type="file" accept={TYPES.join(",")} multiple hidden onChange={(e) => { insertImages(e.target.files); e.target.value = ""; }} />
        <B title="Clear formatting" onClick={() => c().unsetAllMarks().clearNodes().run()}><Ic d={P.clear} /></B>
        <span className="tb-grow" />
        <B title="Undo (Ctrl+Z)" disabled={!s.undo} onClick={() => c().undo().run()}><Ic d={P.undo} /></B>
        <B title="Redo (Ctrl+Shift+Z)" disabled={!s.redo} onClick={() => c().redo().run()}><Ic d={P.redo} /></B>
      </div>
      {s.image && (
        <div className="img-bar">
          <span>Image selected</span>
          <label className="inline">Alt text
            <input value={s.alt} maxLength={120} placeholder="Describe the image" onChange={(e) => editor.chain().updateAttributes("image", { alt: e.target.value }).run()} /></label>
          <button type="button" className="btn sm danger" onClick={() => c().deleteSelection().run()}>Remove image</button>
        </div>
      )}
      <EditorContent editor={editor} />
      {(uploading > 0 || note) && <div className={`rte-note ${note && !uploading ? "warn" : ""}`}>{uploading > 0 ? `Uploading ${uploading} image(s)…` : note}
        {!uploading && <button type="button" className="linkbtn" onClick={() => setNote("")}>Dismiss</button>}</div>}
      <div className="rte-foot"><span>{words.toLocaleString()} words · ~{Math.max(1, Math.round(words / 200))} min read</span><span>Paste from Word, Google Docs or Markdown · drag, drop or paste images</span></div>
    </div>
  );
}
