import { logout } from "./actions";
import Nav from "./Nav";

export function Shell({ me, links, children }) {
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><img src="/logo.png" alt="" /><div><b>Al-Najm</b><small>{me.role} panel</small></div></div>
        <nav><Nav links={links} /></nav>
        <div className="me">
          <div className="me-row"><Avatar name={me.full_name || me.email} /><div><b>{me.full_name || "Staff"}</b><small>{me.email}</small></div></div>
          <form action={logout}><button className="btn sm out">Log out</button></form>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}

export const Avatar = ({ name = "" }) => (
  <span className="av">{name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?"}</span>
);

export async function Flash({ searchParams }) {
  const sp = await searchParams;
  const text = (s) => String(s).slice(0, 200);
  if (sp?.error) return <div className="flash err">{text(sp.error)}</div>;
  if (sp?.msg) return <div className="flash">{text(sp.msg)}</div>;
  return null;
}

export const Head = ({ title, sub }) => <div className="head"><h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>;

export const Status = ({ s }) => (
  <span className={`pill ${["paid", "active", "attended", "completed"].includes(s) ? "ok" : ["overdue", "late", "ended", "inactive", "teacher_absent", "cancelled"].includes(s) ? "bad" : ""}`}>{String(s).replace("_", " ")}</span>
);

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const time = (t) => (t ? t.slice(0, 5) : "-");
