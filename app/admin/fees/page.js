import { createClient } from "@/lib/supabase/server";
import { createFee, setFeeStatus } from "../../actions";
import { Head, Flash, Status } from "../../ui";
import Select from "../../Select";

const FEE = ["pending", "paid", "overdue", "waived"];

export default async function Fees({ searchParams }) {
  const sb = await createClient();
  const [{ data: fees }, { data: students }] = await Promise.all([
    sb.from("fees").select("*, students(full_name)").order("month", { ascending: false }),
    sb.from("students").select("id, full_name").order("full_name"),
  ]);
  const totals = {};
  for (const f of fees || []) totals[`${f.status} · ${f.currency}`] = (totals[`${f.status} · ${f.currency}`] || 0) + Number(f.amount);
  return (
    <>
      <Head title="Fees" sub="Admins only. Teachers cannot see this page or its data." />
      <Flash searchParams={searchParams} />
      {Object.keys(totals).length > 0 && <div className="stats">{Object.entries(totals).map(([k, n]) => <div key={k} className="card stat"><b>{n.toLocaleString()}</b><span className="muted" style={{ textTransform: "capitalize" }}>{k}</span></div>)}</div>}
      <div className="card">
        <h2>Add fee</h2>
        <form action={createFee} className="grid">
          <label>Student<Select name="student_id" required placeholder="Choose student" options={(students || []).map((s) => ({ value: s.id, label: s.full_name }))} /></label>
          <label>Month<input name="month" type="month" required defaultValue={new Date().toISOString().slice(0, 7)} /></label>
          <label>Amount<input name="amount" type="number" step="0.01" min="0" required /></label>
          <label>Currency<Select name="currency" defaultValue="USD" options={["USD", "GBP", "EUR", "CAD", "AUD", "PKR"]} /></label>
          <label>Status<Select name="status" defaultValue="pending" options={FEE} /></label>
          <label>Notes<input name="notes" maxLength={500} /></label>
          <button className="btn gold">Add fee</button>
        </form>
      </div>
      <div className="card scroll">
        <table>
          <thead><tr><th>Month</th><th>Student</th><th>Amount</th><th>Status</th><th>Paid on</th><th>Update</th></tr></thead>
          <tbody>
            {!fees?.length && <tr><td colSpan={6} className="empty-row">No fee records yet.</td></tr>}
            {(fees || []).map((f) => (
              <tr key={f.id}>
                <td>{f.month.slice(0, 7)}</td><td><b>{f.students?.full_name}</b></td><td>{Number(f.amount).toLocaleString()} {f.currency}</td>
                <td><Status s={f.status} /></td><td>{f.paid_on || "-"} {f.method && <span className="muted">({f.method})</span>}</td>
                <td><form action={setFeeStatus} className="inline"><input type="hidden" name="id" value={f.id} />
                  <Select compact name="status" defaultValue={f.status} options={FEE} />
                  <input name="method" placeholder="Method" defaultValue={f.method || ""} maxLength={40} style={{ width: 110 }} />
                  <button className="btn sm">Save</button></form></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
