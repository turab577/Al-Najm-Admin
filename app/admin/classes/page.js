import { createClient } from "@/lib/supabase/server";
import { createClass, updateClass, deleteClass } from "../../actions";
import { Head, Flash, Status, DAYS, time } from "../../ui";
import Select from "../../Select";
import Confirm from "../../Confirm";

export default async function Classes({ searchParams }) {
  const sb = await createClient();
  const [{ data: classes }, { data: teachers }, { data: students }] = await Promise.all([
    sb.from("classes").select("*, students(full_name), profiles(full_name)").order("created_at", { ascending: false }),
    sb.from("profiles").select("id, full_name").eq("role", "teacher").eq("active", true).order("full_name"),
    sb.from("students").select("id, full_name").eq("active", true).order("full_name"),
  ]);
  const tOpts = [{ value: "", label: "Unassigned" }, ...(teachers || []).map((t) => ({ value: t.id, label: t.full_name }))];
  const sOpts = (students || []).map((s) => ({ value: s.id, label: s.full_name }));
  return (
    <>
      <Head title="Classes & Zoom" sub="Assign teachers to students and manage meeting links." />
      <Flash searchParams={searchParams} />
      <div className="card">
        <h2>New class</h2>
        <form action={createClass} className="grid">
          <label>Title<input name="title" required maxLength={120} placeholder="Tajweed with Ahmed" /></label>
          <label>Course<input name="course" maxLength={120} placeholder="Tajweed" /></label>
          <label>Teacher<Select name="teacher_id" options={tOpts} placeholder="Choose teacher" /></label>
          <label>Student<Select name="student_id" options={sOpts} required placeholder="Choose student" /></label>
          <label>Start time<input name="start_time" type="time" /></label>
          <label>Duration<Select name="duration_min" defaultValue="30" options={["20", "30", "45", "60", "90"].map((m) => ({ value: m, label: `${m} minutes` }))} /></label>
          <label>Timezone<input name="timezone" defaultValue="Asia/Karachi" maxLength={60} /></label>
          <label>Zoom link<input name="zoom_link" type="url" pattern="https://.*" placeholder="https://us02web.zoom.us/j/…" maxLength={500} /></label>
          <label>Meeting ID<input name="zoom_meeting_id" maxLength={30} /></label>
          <label>Passcode<input name="zoom_passcode" maxLength={30} /></label>
          <label className="full">Days<div className="chips">{DAYS.map((d) => <label key={d} className="chip"><input type="checkbox" name="days" value={d} />{d}</label>)}</div></label>
          <button className="btn gold">Create class</button>
        </form>
      </div>
      <div className="card scroll">
        <table>
          <thead><tr><th>Class</th><th>Student</th><th>Schedule</th><th>Teacher · Status · Zoom</th><th></th></tr></thead>
          <tbody>
            {!classes?.length && <tr><td colSpan={5} className="empty-row">No classes yet.</td></tr>}
            {(classes || []).map((c) => (
              <tr key={c.id}>
                <td><b>{c.title}</b><br /><span className="muted">{c.course}</span></td>
                <td>{c.students?.full_name}</td>
                <td>{c.days.join(", ") || "-"}<br /><span className="muted">{time(c.start_time)} · {c.duration_min}m · {c.timezone}</span></td>
                <td>
                  <form action={updateClass} className="inline">
                    <input type="hidden" name="id" value={c.id} />
                    <Select compact name="teacher_id" defaultValue={c.teacher_id || ""} options={tOpts} />
                    <Select compact name="status" defaultValue={c.status} options={["active", "paused", "ended"]} />
                    <input name="zoom_link" type="url" pattern="https://.*" defaultValue={c.zoom_link || ""} placeholder="Zoom link" maxLength={500} />
                    <button className="btn sm">Save</button>
                  </form>
                  <div className="muted" style={{ fontSize: ".78rem", marginTop: 6 }}><Status s={c.status} /> &nbsp;ID {c.zoom_meeting_id || "-"} · Pass {c.zoom_passcode || "-"}</div>
                </td>
                <td><form action={deleteClass}><input type="hidden" name="id" value={c.id} /><Confirm title={`Delete "${c.title}"?`} message="This permanently removes the class and its attendance history. Fee records are kept. To stop a class but keep history, set its status to ended instead." confirmLabel="Delete class">Delete</Confirm></form></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
