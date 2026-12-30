import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Kelviq API access (server only; the key never leaves the server).
async function call(path, init = {}) {
  const base = process.env.KELVIQ_API_BASE, key = process.env.KELVIQ_SERVER_KEY;
  if (!base || !key) return { error: "Kelviq is not configured (KELVIQ_API_BASE / KELVIQ_SERVER_KEY)." };
  try {
    const r = await fetch(`${base}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers || {}) },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("kelviq", path, r.status, JSON.stringify(data).slice(0, 200)); return { error: `Kelviq returned ${r.status}.`, data }; }
    return { data };
  } catch (e) {
    console.error("kelviq", path, e?.message);
    return { error: "Could not reach Kelviq." };
  }
}

export const isSandbox = () => (process.env.KELVIQ_API_BASE || "").includes("sandbox");

const ENROLL_REF = /^en_([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/;
const refToId = (ref) => { const m = ENROLL_REF.exec(ref || ""); return m ? m.slice(1).join("-") : null; };
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const day = (d) => d.toISOString().slice(0, 10);
const addMonths = (d, n) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; };
const monthStart = (d) => `${day(d).slice(0, 7)}-01`;
const CUR = ["USD", "GBP", "EUR", "CAD", "AUD", "PKR"];

// Ask Kelviq to stop a monthly subscription after its last paid month:
// 20 days after the final charge, well before the next one would happen.
export async function scheduleStop(sb, e) {
  if (!e.subscription_id || !e.first_paid_at) return false;
  const lastCharge = addMonths(new Date(e.first_paid_at), e.months - 1);
  const stop = day(new Date(lastCharge.getTime() + 20 * 86400_000));
  const { error } = await call(`/subscriptions/${encodeURIComponent(e.subscription_id)}/cancel/`, {
    method: "POST", body: JSON.stringify({ cancellationType: "SPECIFIC_DATE", cancellationDate: stop, cancellationComment: `Fixed ${e.months}-month term` }),
  });
  if (error) return false;
  await sb.from("enrollments").update({ cancel_scheduled_for: stop }).eq("id", e.id);
  return true;
}

export async function cancelSubscription(subscriptionId) {
  return call(`/subscriptions/${encodeURIComponent(subscriptionId)}/cancel/`, {
    method: "POST", body: JSON.stringify({ cancellationType: "IMMEDIATE", cancellationComment: "Cancelled by academy admin" }),
  });
}

// First payment of an enrollment: create its students and the fee schedule.
async function activate(sb, e, order) {
  const paid = new Date(order.paidAt || Date.now());
  const ratioBase = e.students.reduce((a, s) => a + num(s.share), 0) || 1;
  const ids = [];
  for (const s of e.students) {
    const { data: st, error } = await sb.from("students").insert({
      full_name: s.name, email: e.email, phone: e.phone, guardian_name: e.parent_name,
      plan: s.plan, enrollment_id: e.id, source: "website", notes: s.course ? `Course: ${s.course}` : null,
    }).select("id").single();
    if (error) throw error;
    ids.push(st.id);
  }
  // Amount actually charged (before tax), split by each student's share.
  const charged = num(order.amountSubtotal ?? order.amountTotal);
  const perMonth = e.payment_type === "upfront" ? charged / e.months : charged;
  const rows = [];
  e.students.forEach((s, i) => {
    const amount = num((perMonth * num(s.share)) / ratioBase);
    for (let m = 0; m < e.months; m++) {
      const due = addMonths(paid, m);
      const isPaid = e.payment_type === "upfront" || m === 0;
      rows.push({
        student_id: ids[i], enrollment_id: e.id, month: monthStart(due), due_on: day(due), amount, currency: "USD",
        status: isPaid ? "paid" : "pending", paid_on: isPaid ? day(paid) : null,
        method: isPaid ? (e.payment_type === "upfront" ? "Online (upfront)" : "Online") : null,
        kelviq_order_id: isPaid ? order.id : null,
        notes: `${s.plan} plan, month ${m + 1} of ${e.months}`,
      });
    }
  });
  const { error } = await sb.from("fees").insert(rows);
  if (error) throw error;
}

// Later monthly payment: mark each student's earliest unpaid month as paid.
async function applyRenewal(sb, enrollmentId, order) {
  const { data: open } = await sb.from("fees").select("id, student_id, due_on").eq("enrollment_id", enrollmentId)
    .in("status", ["pending", "overdue"]).order("due_on");
  const seen = new Set();
  for (const f of open || []) {
    if (seen.has(f.student_id)) continue;
    seen.add(f.student_id);
    await sb.from("fees").update({ status: "paid", paid_on: day(new Date(order.paidAt || Date.now())), method: "Online", kelviq_order_id: order.id }).eq("id", f.id);
  }
}

// Link a payment that has no enrollment to a student (replaces any earlier link).
export async function assignOrder(sb, orderId, studentId) {
  const { data: o } = await sb.from("kelviq_orders").select("*").eq("order_id", orderId).maybeSingle();
  if (!o) throw new Error("Payment not found.");
  if (o.enrollment_id) throw new Error("This payment belongs to an enrollment and is linked automatically.");
  await sb.from("fees").delete().eq("kelviq_order_id", orderId).is("enrollment_id", null);
  await sb.from("kelviq_orders").update({ assigned_student_id: studentId || null }).eq("order_id", orderId);
  if (!studentId) return;
  const paid = new Date(o.paid_at);
  const { error } = await sb.from("fees").insert({
    student_id: studentId, month: monthStart(paid), due_on: day(paid), amount: o.amount, currency: CUR.includes(o.currency) ? o.currency : "USD",
    status: "paid", paid_on: day(paid), method: "Online", kelviq_order_id: orderId, notes: `Online payment ${orderId}`,
  });
  if (error) throw error;
}

let last = 0, running = null;

// Pull recent paid orders from Kelviq and turn them into students and fees.
// Safe to run often and concurrently: each order and each enrollment is claimed once.
export function syncKelviq({ force = false } = {}) {
  if (running) return running;
  if (!force && Date.now() - last < 30_000) return Promise.resolve({ skipped: true });
  running = (async () => {
    const sb = createAdminClient();
    const out = { added: 0, errors: [] };
    const orders = [];
    for (let page = 1; page <= 3; page++) {
      const { data, error } = await call(`/orders/?status=COMPLETE&page_size=100&page=${page}`);
      if (error) { out.errors.push(error); break; }
      orders.push(...(data?.results || []));
      if (!data?.next) break;
    }
    for (const o of orders.reverse()) { // oldest first, so renewals follow their first payment
      try {
        const enrollmentId = refToId(o.customer?.customerId);
        const { data: ins, error } = await sb.from("kelviq_orders").upsert({
          order_id: o.id, customer_name: o.customer?.name || null,
          customer_email: (o.customer?.email || "").toLowerCase() || null, customer_ref: o.customer?.customerId || null,
          billing_type: o.billingType || null, plan_identifier: o.plan?.identifier || null,
          amount: num(o.amountSubtotal ?? o.amountTotal), total: num(o.amountTotal), currency: (o.saleCurrency || "USD").toUpperCase(),
          paid_at: o.paidAt || new Date().toISOString(), subscription_id: o.subscription?.id || null,
        }, { onConflict: "order_id", ignoreDuplicates: true }).select("order_id");
        if (error) throw error;
        if (!ins?.length) continue; // already handled
        out.added++;

        if (enrollmentId) {
          const { data: claimed } = await sb.from("enrollments").update({
            status: "active", processed_at: new Date().toISOString(), first_paid_at: o.paidAt || new Date().toISOString(),
            subscription_id: o.subscription?.id || null,
          }).eq("id", enrollmentId).is("processed_at", null).select("*");
          await sb.from("kelviq_orders").update({ enrollment_id: enrollmentId, is_renewal: !claimed?.length }).eq("order_id", o.id);
          if (claimed?.length) {
            await activate(sb, claimed[0], o);
            if (claimed[0].payment_type === "monthly") await scheduleStop(sb, claimed[0]);
          } else {
            await applyRenewal(sb, enrollmentId, o);
          }
        } else if (o.customer?.email) {
          // Bought outside the form: link to a student with the same email, if exactly one.
          const email = o.customer.email.replace(/[\\%_]/g, (c) => `\\${c}`);
          const { data: st } = await sb.from("students").select("id").ilike("email", email).limit(2);
          if (st?.length === 1) await assignOrder(sb, o.id, st[0].id);
        }
      } catch (e) {
        console.error("kelviq sync", o.id, e?.message);
        out.errors.push(`Order ${o.id}: ${e?.message}`);
      }
    }
    // Retry automatic stops that failed earlier.
    const { data: todo } = await sb.from("enrollments").select("*").eq("payment_type", "monthly").eq("status", "active")
      .is("cancel_scheduled_for", null).not("subscription_id", "is", null).limit(20);
    for (const e of todo || []) await scheduleStop(sb, e);
    // Unpaid 3 days past the due date becomes overdue.
    await sb.from("fees").update({ status: "overdue" }).eq("status", "pending").lt("due_on", day(new Date(Date.now() - 3 * 86400_000)));
    // Terms that have run their full length.
    const { data: act } = await sb.from("enrollments").select("id, first_paid_at, months").eq("status", "active");
    for (const e of act || []) {
      if (e.first_paid_at && addMonths(new Date(e.first_paid_at), e.months) < new Date()) await sb.from("enrollments").update({ status: "completed" }).eq("id", e.id);
    }
    last = Date.now();
    return out;
  })().finally(() => { running = null; });
  return running;
}
