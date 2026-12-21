import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Head, Status, time } from "../ui";

export default async function Dashboard() {
  const sb = await createClient();
  const count = (t, f = (q) => q) => f(sb.from(t).select("*", { count: "exact", head: true })).then((r) => r.count ?? 0);
  const [teachers, students, classes, pending, { data: recent }] = await Promise.all([
    count("profiles", (q) => q.eq("role", "teacher").eq("active", true)),
    count("students", (q) => q.eq("active", true)),
    count("classes", (q) => q.eq("status", "active")),
    count("fees", (q) => q.in("status", ["pending", "overdue"])),
    sb.from("class_sessions").select("session_date,status,notes,classes(title,students(full_name),profiles(full_name))").order("created_at", { ascending: false }).limit(10),
  ]);
  return (
    <>
      <Head title="Dashboard" sub="Overview of the whole academy." />
      <div className="stats">
        {[["Active teachers", teachers, "/admin/staff"], ["Active students", students, "/admin/students"], ["Active classes", classes, "/admin/classes"], ["Unpaid fees", pending, "/admin/fees"]].map(([l, n, h]) => (
          <Link key={l} href={h} className="card stat" style={{ textDecoration: "none", margin: 0 }}><b>{n}</b><span className="muted">{l}</span></Link>
        ))}
      </div>
      <div className="card">
        <h2>Latest attendance</h2>
        <div className="scroll"><table>
          <thead><tr><th>Date</th><th>Class</th><th>Teacher</th><th>Student</th><th>Status</th><th>Notes</th></tr></thead>
          <tbody>{(recent || []).map((s, i) => (
            <tr key={i}><td>{s.session_date}</td><td>{s.classes?.title}</td><td>{s.classes?.profiles?.full_name}</td><td>{s.classes?.students?.full_name}</td><td><Status s={s.status} /></td><td>{s.notes}</td></tr>
          ))}</tbody>
        </table></div>
      </div>
    </>
  );
}
