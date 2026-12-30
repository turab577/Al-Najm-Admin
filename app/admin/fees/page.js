import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { syncKelviq, isSandbox } from "@/lib/kelviq";
import { createFee, setFeeStatus, deleteFee, assignPayment, cancelEnrollment, syncPayments } from "../../actions";
import { Head, Flash, Status } from "../../ui";
import Select from "../../Select";
import Confirm from "../../Confirm";

const FEE = ["pending", "paid", "overdue", "waived"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PLAN = { starter: "Starter", regular: "Regular", popular: "Popular", intensive: "Intensive" };
const money = (n, c = "USD") => `${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${c}`;
const STATUS_OPTS = [
  { value: "", label: "All statuses" }, { value: "paid", label: "Paid" }, { value: "unpaid", label: "Unpaid (pending + overdue)" },
  { value: "late", label: "Late (past due date)" }, { value: "pending", label: "Pending" }, { value: "overdue", label: "Overdue" }, { value: "waived", label: "Waived" },
];
const SOURCE_OPTS = [{ value: "", label: "All sources" }, { value: "online", label: "Online (website)" }, { value: "manual", label: "Added by admin" }];
const SORT_OPTS = [{ value: "", label: "Due date (newest first)" }, { value: "paid", label: "Latest payments first" }, { value: "due_asc", label: "Due date (oldest first)" }, { value: "added", label: "Recently added" }];

export default async function Fees({ searchParams }) {
  const sp = await searchParams;
  const pick = (k, ok) => (typeof sp?.[k] === "string" && ok(sp[k]) ? sp[k] : "");
  const f = {
    status: pick("status", (v) => STATUS_OPTS.some((o) => o.value === v)),
    source: pick("source", (v) => SOURCE_OPTS.some((o) => o.value === v)),
    student: pick("student", (v) => UUID.test(v)),
    from: pick("from", (v) => DAY.test(v)),
    to: pick("to", (v) => DAY.test(v)),
    due: pick("due", (v) => v === "month"),
    sort: pick("sort", (v) => SORT_OPTS.some((o) => o.value === v)),
  };
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const back = qs ? `?${qs}` : "";

  const sync = await syncKelviq();
  const sb = await createClient();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const monthFrom = `${today.slice(0, 7)}-01`;
  const monthTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);

  let q = sb.from("fees").select("*, students(full_name)").limit(300);
  if (f.status === "unpaid") q = q.in("status", ["pending", "overdue"]);
  else if (f.status === "late") q = q.in("status", ["pending", "overdue"]).lt("due_on", today);
  else if (f.status) q = q.eq("status", f.status);
  if (f.source === "online") q = q.or("kelviq_order_id.not.is.null,enrollment_id.not.is.null");
  if (f.source === "manual") q = q.is("kelviq_order_id", null).is("enrollment_id", null);
  if (f.student) q = q.eq("student_id", f.student);
  if (f.from) q = q.gte("paid_on", f.from);
  if (f.to) q = q.lte("paid_on", f.to);
  if (f.due) q = q.gte("due_on", monthFrom).lte("due_on", monthTo);
  q = f.sort === "paid" ? q.order("paid_on", { ascending: false, nullsFirst: false })
    : f.sort === "due_asc" ? q.order("due_on", { ascending: true })
    : f.sort === "added" ? q.order("created_at", { ascending: false })
    : q.order("due_on", { ascending: false });

  const [{ data: fees }, { data: students }, { data: all }, { data: enrollments }, { data: orders }] = await Promise.all([
    q,
    sb.from("students").select("id, full_name, email").order("full_name"),
    sb.from("fees").select("status, amount, currency, paid_on, due_on"),
    sb.from("enrollments").select("*").neq("status", "pending").order("first_paid_at", { ascending: false }).limit(50),
    sb.from("kelviq_orders").select("*, students:assigned_student_id(full_name)").order("paid_at", { ascending: false }).limit(50),
  ]);

  // Headline numbers (USD; other currencies are listed separately in the table).
  const stat = { month: 0, range: 0, due: 0, late: 0, lateAmt: 0 };
  for (const x of all || []) {
    if (x.currency !== "USD") continue;
    const a = Number(x.amount);
    if (x.status === "paid" && x.paid_on >= monthFrom && x.paid_on <= monthTo) stat.month += a;
    if (x.status === "paid" && (f.from || f.to) && (!f.from || x.paid_on >= f.from) && (!f.to || x.paid_on <= f.to)) stat.range += a;
    if (x.status === "pending" || x.status === "overdue") {
      stat.due += a;
      if (x.due_on && x.due_on < today) { stat.late++; stat.lateAmt += a; }
    }
  }
  const sName = new Map((students || []).map((s) => [s.id, s.full_name]));
  const paidCount = new Map();
  const { data: paidRows } = enrollments?.length
    ? await sb.from("fees").select("enrollment_id, due_on").in("enrollment_id", enrollments.map((e) => e.id)).eq("status", "paid")
    : { data: [] };
  for (const r of paidRows || []) {
    const set = paidCount.get(r.enrollment_id) || new Set();
    set.add(r.due_on);
    paidCount.set(r.enrollment_id, set);
  }
  const studentOpts = (students || []).map((s) => ({ value: s.id, label: s.email ? `${s.full_name} (${s.email})` : s.full_name }));
  const chip = (label, params) => {
    const href = `/admin/fees${params ? `?${params}` : ""}`;
    const on = (params || "") === qs;
    return <Link href={href} className={`chip ${on ? "on" : ""}`}>{label}</Link>;
  };
  const late = (x) => (x.status === "pending" || x.status === "overdue") && x.due_on && x.due_on < today;

  return (
    <>
      <Head title="Fees & payments" sub="Admins only. Online payments from the website are added automatically." />
      <Flash searchParams={searchParams} />
      {isSandbox() && <p className="flash">Kelviq is in sandbox (test) mode.</p>}
      {sync?.errors?.length > 0 && <p className="flash err">Could not fully sync with Kelviq: {sync.errors[0]}</p>}

      <div className="stats">
        <div className="card stat"><b>{money(stat.month)}</b><span className="muted">Received this month</span></div>
        {(f.from || f.to) && <div className="card stat"><b>{money(stat.range)}</b><span className="muted">Received {f.from || "…"} to {f.to || "…"}</span></div>}
        <div className="card stat"><b>{money(stat.due)}</b><span className="muted">Outstanding</span></div>
        <Link href="/admin/fees?status=late&sort=due_asc" className="card stat"><b className={stat.late ? "late-t" : ""}>{stat.late}</b><span className="muted">Late payments{stat.late ? ` · ${money(stat.lateAmt)}` : ""}</span></Link>
      </div>

      <div className="card scroll">
        <div className="chips">
          {chip("All", "")}
          {chip("Latest payments", "status=paid&sort=paid")}
          {chip("Late payments", "status=late&sort=due_asc")}
          {chip("Due this month", "due=month&sort=due_asc")}
          {chip("Unpaid", "status=unpaid&sort=due_asc")}
          {chip("Online", "source=online")}
          <form action={syncPayments} style={{ marginLeft: "auto" }}><input type="hidden" name="back" value={back} /><button className="btn sm">Check for new payments</button></form>
        </div>
        <form className="filters" method="get">
          <label>Status<Select name="status" defaultValue={f.status} options={STATUS_OPTS} compact /></label>
          <label>Source<Select name="source" defaultValue={f.source} options={SOURCE_OPTS} compact /></label>
          <label>Student<Select name="student" defaultValue={f.student} options={[{ value: "", label: "All students" }, ...studentOpts]} compact /></label>
          <label>Paid from<input type="date" name="from" defaultValue={f.from} /></label>
          <label>Paid to<input type="date" name="to" defaultValue={f.to} /></label>
          <label>Sort<Select name="sort" defaultValue={f.sort} options={SORT_OPTS} compact /></label>
          {f.due && <input type="hidden" name="due" value={f.due} />}
          <button className="btn sm gold">Apply</button>
          {qs && <Link href="/admin/fees" className="linkbtn">Reset</Link>}
        </form>
        <table>
          <thead><tr><th>Due</th><th>Student</th><th>Amount</th><th>Status</th><th>Paid on</th><th>Details</th><th>Update</th></tr></thead>
          <tbody>
            {!fees?.length && <tr><td colSpan={7} className="empty-row">No fees match these filters.</td></tr>}
            {(fees || []).map((x) => (
              <tr key={x.id}>
                <td>{x.due_on || x.month.slice(0, 7)}</td>
                <td><Link href={`/admin/fees?student=${x.student_id}`}><b>{x.students?.full_name}</b></Link></td>
                <td>{money(x.amount, x.currency)}</td>
                <td><Status s={late(x) ? "late" : x.status} /></td>
                <td>{x.paid_on || "-"} {x.method && <div className="muted">{x.method}</div>}</td>
                <td className="muted">{x.enrollment_id || x.kelviq_order_id ? <span className="pill">online</span> : null} {x.notes}</td>
                <td>
                  <form action={setFeeStatus} className="inline"><input type="hidden" name="id" value={x.id} /><input type="hidden" name="back" value={back} />
                    <Select compact name="status" defaultValue={x.status} options={FEE} />
                    <input name="method" placeholder="Method" defaultValue={x.method || ""} maxLength={40} style={{ width: 110 }} />
                    <button className="btn sm">Save</button>
                  </form>
                  {!x.kelviq_order_id && !x.enrollment_id && (
                    <form action={deleteFee}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="back" value={back} />
                      <Confirm className="linkbtn" title="Delete this fee?" message={`${money(x.amount, x.currency)} for ${x.students?.full_name}. This cannot be undone.`} confirmLabel="Delete fee">Delete</Confirm>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {fees?.length === 300 && <p className="hint">Showing the first 300. Narrow the filters to see more.</p>}
      </div>

      <details className="card" open={!fees?.length && !f.status}>
        <summary><h2 style={{ display: "inline" }}>Add a fee or record a payment</h2></summary>
        <form action={createFee} className="grid" style={{ marginTop: 16 }}>
          <input type="hidden" name="back" value={back} />
          <label>Student<Select name="student_id" required placeholder="Choose student" options={studentOpts} /></label>
          <label>For month<input name="month" type="month" required defaultValue={today.slice(0, 7)} /></label>
          <label>Due date<input name="due_on" type="date" defaultValue={today} /></label>
          <label>Amount<input name="amount" type="number" step="0.01" min="0.01" required /></label>
          <label>Currency<Select name="currency" defaultValue="USD" options={["USD", "GBP", "EUR", "CAD", "AUD", "PKR"]} /></label>
          <label>Status<Select name="status" defaultValue="pending" options={FEE} /></label>
          <label>Paid on (if paid)<input name="paid_on" type="date" /></label>
          <label>Method (if paid)<input name="method" placeholder="Bank transfer, cash…" maxLength={40} /></label>
          <label className="full">Notes<input name="notes" maxLength={500} /></label>
          <button className="btn gold">Save</button>
        </form>
      </details>

      <div className="card scroll">
        <h2>Online enrollments</h2>
        <p className="hint">From the website checkout. Monthly plans stop charging automatically after the chosen number of months.</p>
        <table>
          <thead><tr><th>Customer</th><th>Students</th><th>Billing</th><th>Progress</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {!enrollments?.length && <tr><td colSpan={6} className="empty-row">No online enrollments yet.</td></tr>}
            {(enrollments || []).map((e) => {
              const paid = paidCount.get(e.id)?.size || 0;
              return (
                <tr key={e.id}>
                  <td><b>{e.parent_name}</b><div className="muted">{e.email}</div><div className="muted">{e.phone}</div></td>
                  <td>{e.students.map((s, i) => <div key={i}>{s.name} <span className="muted">· {PLAN[s.plan] || s.plan}{s.course ? ` · ${s.course}` : ""}</span></div>)}</td>
                  <td>{e.payment_type === "upfront" ? <>Paid upfront<br /><b>{money(e.total_amount)}</b> for {e.months} months</> : <>Monthly<br /><b>{money(e.monthly_amount)}</b>/month × {e.months}</>}</td>
                  <td>{e.payment_type === "upfront" ? `${e.months} of ${e.months} months paid` : `${paid} of ${e.months} months paid`}
                    <div className="muted">Started {e.first_paid_at?.slice(0, 10)}</div>
                    {e.cancel_scheduled_for && e.status === "active" && <div className="muted">Stops charging {e.cancel_scheduled_for}</div>}
                    {e.payment_type === "monthly" && e.status === "active" && !e.cancel_scheduled_for && <div className="late-t">Automatic stop not scheduled yet</div>}
                  </td>
                  <td><Status s={e.status} /></td>
                  <td>{e.status === "active" && (
                    <form action={cancelEnrollment}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="back" value={back} />
                      <Confirm title="Cancel this subscription?" message={`${e.parent_name} will not be charged again${e.payment_type === "upfront" ? " (already fully paid; no refund is made here)" : ""}. Unpaid months are marked waived. Refunds, if any, are done in Kelviq.`} confirmLabel="Cancel subscription">Cancel</Confirm>
                    </form>
                  )}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card scroll">
        <h2>Online payments</h2>
        <p className="hint">Every payment received through the website. Payments without an enrollment can be assigned to a student.</p>
        <table>
          <thead><tr><th>Paid</th><th>Customer</th><th>Amount</th><th>Type</th><th>Student</th></tr></thead>
          <tbody>
            {!orders?.length && <tr><td colSpan={5} className="empty-row">No online payments yet.</td></tr>}
            {(orders || []).map((o) => {
              const enr = enrollments?.find((e) => e.id === o.enrollment_id);
              return (
                <tr key={o.order_id}>
                  <td>{o.paid_at.slice(0, 10)}<div className="muted">{o.order_id}</div></td>
                  <td><b>{o.customer_name || "-"}</b><div className="muted">{o.customer_email}</div></td>
                  <td>{money(o.amount, o.currency)}{o.total && Number(o.total) !== Number(o.amount) && <div className="muted">{money(o.total, o.currency)} incl. tax</div>}</td>
                  <td>{o.billing_type === "ONE_TIME" ? "One payment" : o.is_renewal ? "Monthly (renewal)" : "Monthly"}</td>
                  <td>{o.enrollment_id ? (enr ? enr.students.map((s) => s.name).join(", ") : "Enrollment") : (
                    <form action={assignPayment} className="inline"><input type="hidden" name="order_id" value={o.order_id} /><input type="hidden" name="back" value={back} />
                      <Select compact name="student_id" defaultValue={o.assigned_student_id || ""} placeholder="Choose student" options={[{ value: "", label: "Not assigned" }, ...studentOpts]} />
                      <button className="btn sm">{o.assigned_student_id ? "Change" : "Assign"}</button>
                    </form>
                  )}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
