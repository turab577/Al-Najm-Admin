import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { syncKelviq } from "@/lib/kelviq";
import { createStudent, deleteStudent } from "../../actions";
import { Head, Flash, Avatar } from "../../ui";
import Confirm from "../../Confirm";
import Select from "../../Select";

const PLANS = [
  { value: "starter", label: "Starter · 4 classes/month" }, { value: "regular", label: "Regular · 8 classes/month" },
  { value: "popular", label: "Popular · 12 classes/month" }, { value: "intensive", label: "Intensive · 20 classes/month" },
];
const planName = (p) => PLANS.find((x) => x.value === p)?.label.split(" · ")[0];

export default async function Students({ searchParams }) {
  const sp = await searchParams;
  await syncKelviq(); // new website enrollments become students here
  const sb = await createClient();
  const q = typeof sp?.q === "string" ? sp.q.trim().slice(0, 80) : "";
  let query = sb.from("students").select("*, classes(title, profiles(full_name))").order("created_at", { ascending: false });
  if (q) {
    const like = `%${q.replace(/[\\%_,()]/g, " ")}%`;
    query = query.or(`full_name.ilike.${like},email.ilike.${like},guardian_name.ilike.${like},phone.ilike.${like}`);
  }
  const [{ data: students }, { data: fees }] = await Promise.all([query, sb.from("fees").select("student_id, status, month, due_on, amount")]);
  const today = new Date().toISOString().slice(0, 10);
  const sum = {};
  for (const f of fees || []) {
    const s = (sum[f.student_id] ||= { paidUntil: null, due: 0, late: 0 });
    if (f.status === "paid" && (!s.paidUntil || f.month > s.paidUntil)) s.paidUntil = f.month;
    if (f.status === "pending" || f.status === "overdue") { s.due += Number(f.amount); if (f.status === "overdue" || (f.due_on && f.due_on < today)) s.late++; }
  }
  return (
    <>
      <Head title="Students" sub="Students who enroll on the website are added here automatically once they pay." />
      <Flash searchParams={searchParams} />
      <div className="card">
        <h2>Add student</h2>
        <form action={createStudent} className="grid">
          <label>Full name<input name="full_name" required maxLength={120} /></label>
          <label>Parent / guardian<input name="guardian_name" maxLength={120} /></label>
          <label>Email<input name="email" type="email" maxLength={254} /></label>
          <label>Phone / WhatsApp<input name="phone" maxLength={30} /></label>
          <label>Plan<Select name="plan" placeholder="No plan" options={PLANS} /></label>
          <label>Country<input name="country" maxLength={60} /></label>
          <label>Timezone<input name="timezone" placeholder="America/New_York" maxLength={60} /></label>
          <label className="full">Notes<input name="notes" maxLength={1000} /></label>
          <button className="btn gold">Add student</button>
        </form>
      </div>
      <div className="card scroll">
        <form className="filters" method="get">
          <input name="q" defaultValue={q} placeholder="Search name, parent, email or phone" maxLength={80} />
          <button className="btn sm">Search</button>
          {q && <Link href="/admin/students" className="linkbtn">Clear</Link>}
        </form>
        <table>
          <thead><tr><th>Student</th><th>Parent</th><th>Contact</th><th>Plan</th><th>Fees</th><th>Classes</th><th></th></tr></thead>
          <tbody>
            {!students?.length && <tr><td colSpan={7} className="empty-row">{q ? "No students match your search." : "No students yet."}</td></tr>}
            {(students || []).map((s) => {
              const f = sum[s.id];
              return (
                <tr key={s.id}>
                  <td><div className="who"><Avatar name={s.full_name} /><div><b>{s.full_name}</b>{s.source === "website" && <div><span className="pill">website</span></div>}</div></div></td>
                  <td>{s.guardian_name || "-"}</td>
                  <td>{s.email || "-"}<br /><span className="muted">{s.phone}</span></td>
                  <td>{planName(s.plan) || <span className="muted">-</span>}{s.notes?.startsWith("Course: ") && <div className="muted">{s.notes.slice(8)}</div>}</td>
                  <td>
                    {!f ? <span className="muted">No fees</span> : <>
                      {f.paidUntil && <div>Paid until <b>{f.paidUntil.slice(0, 7)}</b></div>}
                      {f.due > 0 && <div className={f.late ? "late-t" : "muted"}>{f.due.toLocaleString()} due{f.late ? ` · ${f.late} late` : ""}</div>}
                    </>}
                    <Link className="linkbtn" href={`/admin/fees?student=${s.id}`}>View fees</Link>
                  </td>
                  <td>{s.classes.map((c, i) => <div key={i}>{c.title} <span className="muted">· {c.profiles?.full_name || "unassigned"}</span></div>)}</td>
                  <td><form action={deleteStudent}><input type="hidden" name="id" value={s.id} /><Confirm title={`Delete ${s.full_name}?`} message="This permanently removes the student, all their classes, attendance and fee records. This cannot be undone." confirmLabel="Delete student">Delete</Confirm></form></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
