import Link from "next/link";
import { saveArticle } from "../../actions";
import Select from "../../Select";
import Confirm from "../../Confirm";
import { Status } from "../../ui";
import RichEditor from "./RichEditor";
import CoverInput from "./CoverInput";

const CATEGORIES = ["Quran", "Tajweed", "Hifz", "Arabic", "Islamic Studies", "Parenting", "Guides"];

export default function Editor({ a = {} }) {
  const live = a.status === "published";
  return (
    <form action={saveArticle} className="editor">
      {a.id && <input type="hidden" name="id" value={a.id} />}
      <div className="card">
        <div className="grid2">
          <label>Title<input name="title" required minLength={3} maxLength={160} defaultValue={a.title} placeholder="5 Tips for Memorizing the Quran" /></label>
          <label>URL slug <span className="hint">leave blank to generate from title</span>
            <input name="slug" maxLength={120} pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={a.slug} placeholder="tips-for-memorizing-the-quran" /></label>
          <label>Category<Select name="category" defaultValue={a.category || "Guides"} options={CATEGORIES} /></label>
        </div>
        <div className="lbl" style={{ marginTop: 14 }}>Cover image</div>
        <CoverInput current={a.cover_url || null} />
        <label style={{ marginTop: 14 }}>Excerpt <span className="hint">shown on blog cards; blank = first lines of the article</span>
          <textarea name="excerpt" rows={2} maxLength={400} defaultValue={a.excerpt} /></label>
      </div>
      <div className="card">
        <div className="lbl">Article</div>
        <RichEditor name="body" defaultValue={a.body || ""} />
      </div>
      <div className="bar">
        <div className="inline">{a.id ? <Status s={live ? "active" : "draft"} /> : null}<span className="muted">{live ? "Live on the website" : "Not visible on the website"}</span></div>
        <div className="inline">
          <Link href="/admin/articles" className="btn ghost">Back</Link>
          <button className="btn ghost" name="intent" value="draft">{live ? "Unpublish & save as draft" : "Save draft"}</button>
          <Confirm name="intent" value="publish" className="btn gold" danger={false}
            title={live ? "Update the live article?" : "Publish this article?"}
            message={live ? "Your changes will appear on the website immediately." : "It will appear on the website blog immediately and be visible to everyone."}
            confirmLabel={live ? "Update" : "Publish"}>{live ? "Update live article" : "Publish"}</Confirm>
        </div>
      </div>
    </form>
  );
}
