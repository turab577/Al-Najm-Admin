import { createClient } from "@/lib/supabase/server";
import { createStudent, deleteStudent } from "../../actions";
import { Head, Flash, Avatar } from "../../ui";
import Confirm from "../../Confirm";

export default async function Students({ searchParams }) {
  const sb = await createClient();
  const { data: students } = await sb.from("students").select("*, classes(title, profiles(full_name))").order("created_at", { ascending: false });
  return (
    <>
      <Head title="Students" sub="Contact details are visible to admins only." />
      <Flash searchParams={searchParams} />
      <div className="card">
        <h2>Add student</h2>
        <form action={createStudent} className="grid">
          <label>Full name<input name="full_name" required maxLength={120} /></label>
          <label>Guardian<input name="guardian_name" maxLength={120} /></label>
          <label>Email<input name="email" type="email" maxLength={254} /></label>
          <label>Phone / WhatsApp<input name="phone" maxLength={30} /></label>
          <label>Country<input name="country" maxLength={60} /></label>
          <label>Timezone<input name="timezone" placeholder="America/New_York" maxLength={60} /></label>
          <label className="full">Notes<input name="notes" maxLength={1000} /></label>
          <button className="btn gold">Add student</button>
        </form>
      </div>
      <div className="card scroll">
        <table>
          <thead><tr><th>Student</th><th>Guardian</th><th>Contact</th><th>Country</th><th>Classes</th><th></th></tr></thead>
          <tbody>
            {!students?.length && <tr><td colSpan={6} className="empty-row">No students yet.</td></tr>}
            {(students || []).map((s) => (
              <tr key={s.id}>
                <td><div className="who"><Avatar name={s.full_name} /><b>{s.full_name}</b></div></td>
                <td>{s.guardian_name || "-"}</td><td>{s.email}<br /><span className="muted">{s.phone}</span></td>
                <td>{s.country || "-"}<br /><span className="muted">{s.timezone}</span></td>
                <td>{s.classes.map((c, i) => <div key={i}>{c.title} <span className="muted">· {c.profiles?.full_name || "unassigned"}</span></div>)}</td>
                <td><form action={deleteStudent}><input type="hidden" name="id" value={s.id} /><Confirm title={`Delete ${s.full_name}?`} message="This permanently removes the student, all their classes, attendance and fee records. This cannot be undone." confirmLabel="Delete student">Delete</Confirm></form></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
