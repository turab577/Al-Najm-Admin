import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/auth";
import { updateMyLink, logSession } from "../actions";
import { Head, Flash, Status, time } from "../ui";
import Select from "../Select";

// Data comes from the my_classes() database function: only this teacher's classes,
// only the student fields a teacher needs. Teachers have no direct table access.
export default async function MyClasses({ searchParams }) {
  const me = await getMe();
  const sb = await createClient();
  const { data: classes } = await sb.rpc("my_classes");
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Head title={`Assalamu alaikum, ${me.full_name.split(" ")[0] || "Teacher"}`} sub="Your classes and meeting links." />
      <Flash searchParams={searchParams} />
      {!classes?.length && <div className="card muted">No classes are assigned to you yet.</div>}
      <div className="classes">{(classes || []).map((c) => (
        <div key={c.id} className="card cls">
          <div className="cls-top"><div><h2 style={{ margin: 0 }}>{c.title}</h2><span className="muted">{c.course}</span></div><Status s={c.status} /></div>
          <div className="meta">
            <div><span>Student</span> <b>{c.student_name}</b>{c.guardian_name && <span> · guardian {c.guardian_name}</span>}</div>
            <div><span>Schedule</span> {c.days.join(", ") || "-"} at {time(c.start_time)} ({c.timezone}) · {c.duration_min} min</div>
            {c.student_timezone && <div><span>Student timezone</span> {c.student_timezone}</div>}
            <div><span>Zoom</span> ID {c.zoom_meeting_id || "-"} · Passcode {c.zoom_passcode || "-"}</div>
          </div>
          {c.zoom_link ? <a className="btn gold" href={c.zoom_link} target="_blank" rel="noopener noreferrer">Join Zoom</a> : <span className="pill bad">No Zoom link yet</span>}

          <details><summary>Mark attendance</summary>
            <form action={logSession} className="grid">
              <input type="hidden" name="class_id" value={c.id} />
              <label>Date<input type="date" name="session_date" defaultValue={today} max={today} /></label>
              <label>Status<Select name="status" defaultValue="attended" options={[{ value: "attended", label: "Attended" }, { value: "student_absent", label: "Student absent" }, { value: "teacher_absent", label: "Teacher absent" }, { value: "cancelled", label: "Cancelled" }]} /></label>
              <label className="full">Lesson notes<input name="notes" maxLength={500} placeholder="Surah Al-Mulk 1-10" /></label>
              <button className="btn">Save</button>
            </form>
          </details>
          <details><summary>Edit Zoom details</summary>
            <form action={updateMyLink} className="grid">
              <input type="hidden" name="id" value={c.id} />
              <label className="full">Link<input name="zoom_link" type="url" pattern="https://.*" maxLength={500} defaultValue={c.zoom_link || ""} /></label>
              <label>Meeting ID<input name="zoom_meeting_id" maxLength={30} defaultValue={c.zoom_meeting_id || ""} /></label>
              <label>Passcode<input name="zoom_passcode" maxLength={30} defaultValue={c.zoom_passcode || ""} /></label>
              <button className="btn">Update</button>
            </form>
          </details>
          {c.sessions?.length > 0 && <details><summary>Recent sessions</summary>
            <table style={{ marginTop: 8 }}><tbody>{c.sessions.map((s, i) => <tr key={i}><td>{s.session_date}</td><td><Status s={s.status} /></td><td>{s.notes}</td></tr>)}</tbody></table>
          </details>}
        </div>
      ))}</div>
    </>
  );
}
