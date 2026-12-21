import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { setArticleStatus, deleteArticle } from "../../actions";
import { Head, Flash, Status } from "../../ui";
import Confirm from "../../Confirm";

const fmt = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "-");

export default async function Articles({ searchParams }) {
  const sb = await createClient();
  const { data: list } = await sb.from("articles").select("id, slug, title, category, status, published_at, updated_at, cover_url, read_minutes").order("updated_at", { ascending: false });
  const site = (process.env.SITE_URL || "").replace(/\/$/, "");
  return (
    <>
      <div className="head inline" style={{ justifyContent: "space-between" }}>
        <div><h1>Articles</h1><p className="muted">Published articles appear on the website blog instantly.</p></div>
        <Link href="/admin/articles/new" className="btn gold">+ New article</Link>
      </div>
      <Flash searchParams={searchParams} />
      <div className="card scroll">
        <table>
          <thead><tr><th>Article</th><th>Category</th><th>Status</th><th>Published</th><th>Updated</th><th></th></tr></thead>
          <tbody>
            {!list?.length && <tr><td colSpan={6} className="empty-row">No articles yet. Write your first one.</td></tr>}
            {(list || []).map((a) => {
              const live = a.status === "published";
              return (
                <tr key={a.id}>
                  <td><div className="who">{a.cover_url ? <img className="thumb" src={a.cover_url} alt="" /> : <span className="thumb" />}
                    <div><Link href={`/admin/articles/${a.id}`}><b>{a.title}</b></Link><span className="muted">/{a.slug} · {a.read_minutes} min</span></div></div></td>
                  <td>{a.category}</td>
                  <td><Status s={live ? "active" : "draft"} /></td>
                  <td>{fmt(a.published_at)}</td><td>{fmt(a.updated_at)}</td>
                  <td><div className="inline" style={{ justifyContent: "flex-end" }}>
                    {live && site && <a className="btn sm ghost" href={`${site}/blog/${a.slug}`} target="_blank" rel="noopener noreferrer">View</a>}
                    <Link className="btn sm ghost" href={`/admin/articles/${a.id}`}>Edit</Link>
                    <form action={setArticleStatus}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value={live ? "draft" : "published"} />
                      {live
                        ? <Confirm className="btn sm ghost" title={`Unpublish "${a.title}"?`} message="It will be removed from the website immediately. You can publish it again later." confirmLabel="Unpublish">Unpublish</Confirm>
                        : <Confirm className="btn sm" danger={false} title={`Publish "${a.title}"?`} message="It will appear on the website blog immediately." confirmLabel="Publish">Publish</Confirm>}
                    </form>
                    <form action={deleteArticle}><input type="hidden" name="id" value={a.id} />
                      <Confirm title={`Delete "${a.title}"?`} message="The article and its cover image will be permanently deleted and removed from the website. This cannot be undone." confirmLabel="Delete article">Delete</Confirm></form>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
