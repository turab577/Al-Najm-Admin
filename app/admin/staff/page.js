import { createClient } from "@/lib/supabase/server";
import { createStaff, setStaffActive, setStaffRole } from "../../actions";
import { Head, Flash, Status, Avatar } from "../../ui";
import Select from "../../Select";
import Confirm from "../../Confirm";

const ROLES = [{ value: "teacher", label: "Teacher" }, { value: "admin", label: "Admin" }];

export default async function Staff({ searchParams }) {
  const sb = await createClient();
  const { data: staff } = await sb.from("profiles").select("*, classes(count)").order("role").order("full_name");
  return (
    <>
      <Head title="Teachers & Admins" sub="Create logins and control who can access the panel." />
      <Flash searchParams={searchParams} />
      <div className="card">
        <h2>Add a teacher or admin</h2>
        <form action={createStaff} className="grid">
          <label>Full name<input name="full_name" required maxLength={120} /></label>
          <label>Email<input name="email" type="email" required maxLength={254} /></label>
          <label>Temporary password<input name="password" type="password" minLength={10} maxLength={72} required autoComplete="new-password" /></label>
          <label>Phone<input name="phone" maxLength={30} /></label>
          <label>Gender<Select name="gender" placeholder="Not set" options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]} /></label>
          <label>Role<Select name="role" defaultValue="teacher" options={ROLES} /></label>
          <button className="btn gold">Create account</button>
        </form>
      </div>
      <div className="card scroll">
        <table>
          <thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Classes</th><th>Status</th><th></th></tr></thead>
          <tbody>{(staff || []).map((p) => (
            <tr key={p.id}>
              <td><div className="who"><Avatar name={p.full_name || p.email} /><div><b>{p.full_name}</b><span className="muted">{p.email}</span></div></div></td>
              <td>{p.phone || "-"}</td>
              <td><form action={setStaffRole} className="inline"><input type="hidden" name="id" value={p.id} />
                <Select compact name="role" defaultValue={p.role} options={ROLES} />
                <Confirm className="btn sm ghost" danger={false} title={`Change role for ${p.full_name}?`} message="Admins can see and change everything, including fees and other staff. Teachers can only see their own classes." confirmLabel="Change role">Set</Confirm></form></td>
              <td>{p.classes?.[0]?.count ?? 0}</td>
              <td><Status s={p.active ? "active" : "inactive"} /></td>
              <td><form action={setStaffActive}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={String(!p.active)} />
                {p.active
                  ? <Confirm title={`Deactivate ${p.full_name}?`} message="They will be signed out of the panel and blocked from logging in. Their classes stay assigned until you change them." confirmLabel="Deactivate">Deactivate</Confirm>
                  : <Confirm className="btn sm ghost" danger={false} title={`Reactivate ${p.full_name}?`} message="They will be able to log in again with their existing password." confirmLabel="Activate">Activate</Confirm>}</form></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
