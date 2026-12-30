"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { cleanHtml, htmlToText } from "@/lib/html";
import { syncKelviq, assignOrder, cancelSubscription } from "@/lib/kelviq";

// ---------- input validation ----------
class Invalid extends Error {}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

function str(f, k, { max = 120, req = false, label = k } = {}) {
  const x = f.get(k);
  const s = typeof x === "string" ? x.trim() : "";
  if (!s) { if (req) throw new Invalid(`${label} is required.`); return null; }
  if (s.length > max) throw new Invalid(`${label} is too long (max ${max}).`);
  return s;
}
const id = (f, k, req = true) => {
  const s = str(f, k, { max: 36, req, label: k });
  if (s && !UUID.test(s)) throw new Invalid("Invalid reference.");
  return s;
};
const oneOf = (f, k, list, def) => { const s = str(f, k); if (!s) return def; if (!list.includes(s)) throw new Invalid(`Invalid ${k}.`); return s; };
const email = (f, k, req) => { const s = str(f, k, { max: 254, req, label: "Email" }); if (s && !EMAIL.test(s)) throw new Invalid("Invalid email."); return s?.toLowerCase() ?? null; };
const date = (f, k, re = /^\d{4}-\d{2}-\d{2}$/) => { const s = str(f, k, { max: 10, req: true }); if (!re.test(s)) throw new Invalid(`Invalid ${k}.`); return s; };
function zoom(f, k) {
  const s = str(f, k, { max: 500, label: "Zoom link" });
  if (!s) return null;
  let u; try { u = new URL(s); } catch { throw new Invalid("Zoom link must be a valid URL."); }
  if (u.protocol !== "https:" || !/(^|\.)zoom\.(us|com)$/i.test(u.hostname)) throw new Invalid("Zoom link must be an https://…zoom.us link.");
  return u.toString();
}
const must = ({ error }) => { if (error) throw error; };

// Runs an action, then redirects back with a message. DB errors are logged, not shown.
async function run(path, fn, ok = "Saved") {
  let err = null;
  try { await fn(); } catch (e) {
    if (typeof e?.digest === "string" && e.digest.startsWith("NEXT_")) throw e; // redirect / notFound
    if (e instanceof Invalid) err = e.message;
    else { console.error(`[action ${path}]`, e); err = "Something went wrong. Please try again."; }
  }
  if (typeof path === "function") path = path();
  const [base, query = ""] = path.split("?");
  revalidatePath(base);
  const qs = new URLSearchParams(query);
  qs.delete("msg"); qs.delete("error");
  qs.set(err ? "error" : "msg", err || ok);
  redirect(`${base}?${qs}`);
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FEE = ["pending", "paid", "overdue", "waived"];
const CUR = ["USD", "GBP", "EUR", "CAD", "AUD", "PKR"];
const SESSION = ["attended", "student_absent", "teacher_absent", "cancelled"];

// ---------- auth ----------
export async function login(form) {
  const e = typeof form.get("email") === "string" ? form.get("email").trim().slice(0, 254) : "";
  const p = typeof form.get("password") === "string" ? form.get("password").slice(0, 128) : "";
  const sb = await createClient();
  const { error } = await sb.auth.signInWithPassword({ email: e, password: p });
  if (error) redirect(`/login?error=${encodeURIComponent(error.status === 429 ? "Too many attempts. Wait a minute and try again." : "Invalid email or password.")}`);
  redirect("/");
}
export async function logout() {
  const sb = await createClient();
  await sb.auth.signOut();
  redirect("/login");
}

// ---------- admin: staff ----------
export async function createStaff(form) {
  await run("/admin/staff", async () => {
    await requireRole("admin");
    const role = oneOf(form, "role", ["teacher", "admin"], "teacher");
    const full_name = str(form, "full_name", { req: true, label: "Name" });
    const password = form.get("password");
    if (typeof password !== "string" || password.length < 10 || password.length > 72) throw new Invalid("Password must be 10 to 72 characters.");
    const row = { full_name, phone: str(form, "phone", { max: 30 }), gender: oneOf(form, "gender", ["male", "female"], null), role };
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email: email(form, "email", true), password, email_confirm: true,
      app_metadata: { role }, user_metadata: { full_name },
    });
    if (error) throw new Invalid(error.code === "email_exists" ? "That email already has an account." : "Could not create the account. Check the details.");
    must(await admin.from("profiles").update(row).eq("id", data.user.id));
  }, "Account created");
}
export async function setStaffActive(form) {
  await run("/admin/staff", async () => {
    const me = await requireRole("admin");
    const uid = id(form, "id"), active = form.get("active") === "true";
    if (uid === me.id) throw new Invalid("You cannot deactivate yourself.");
    const admin = createAdminClient();
    must(await admin.from("profiles").update({ active }).eq("id", uid));
    must(await admin.auth.admin.updateUserById(uid, { ban_duration: active ? "none" : "876000h" }));
  }, form.get("active") === "true" ? "Account activated" : "Account deactivated");
}
export async function setStaffRole(form) {
  await run("/admin/staff", async () => {
    const me = await requireRole("admin");
    const uid = id(form, "id"), role = oneOf(form, "role", ["teacher", "admin"], "teacher");
    if (uid === me.id) throw new Invalid("You cannot change your own role.");
    const admin = createAdminClient();
    must(await admin.from("profiles").update({ role }).eq("id", uid));
    must(await admin.auth.admin.updateUserById(uid, { app_metadata: { role } }));
  }, "Role updated");
}

// ---------- admin: students ----------
export async function createStudent(form) {
  await run("/admin/students", async () => {
    await requireRole("admin");
    const sb = await createClient();
    must(await sb.from("students").insert({
      full_name: str(form, "full_name", { req: true, label: "Name" }), email: email(form, "email"),
      phone: str(form, "phone", { max: 30 }), guardian_name: str(form, "guardian_name"),
      country: str(form, "country", { max: 60 }), timezone: str(form, "timezone", { max: 60 }), notes: str(form, "notes", { max: 1000 }),
      plan: oneOf(form, "plan", ["starter", "regular", "popular", "intensive"], null),
    }));
  }, "Student added");
}
export async function deleteStudent(form) {
  await run("/admin/students", async () => {
    await requireRole("admin");
    const sb = await createClient();
    must(await sb.from("students").delete().eq("id", id(form, "id")));
  }, "Student deleted");
}

// ---------- admin: classes ----------
export async function createClass(form) {
  await run("/admin/classes", async () => {
    await requireRole("admin");
    const days = form.getAll("days").filter((d) => DAYS.includes(d));
    const dur = Number(str(form, "duration_min", { max: 3 }) || 30);
    if (!Number.isInteger(dur) || dur < 10 || dur > 180) throw new Invalid("Duration must be 10 to 180 minutes.");
    const start = str(form, "start_time", { max: 8 });
    if (start && !/^\d{2}:\d{2}(:\d{2})?$/.test(start)) throw new Invalid("Invalid start time.");
    const sb = await createClient();
    must(await sb.from("classes").insert({
      title: str(form, "title", { req: true, label: "Title" }), course: str(form, "course"),
      teacher_id: id(form, "teacher_id", false), student_id: id(form, "student_id"),
      days, start_time: start, duration_min: dur, timezone: str(form, "timezone", { max: 60 }),
      zoom_link: zoom(form, "zoom_link"), zoom_meeting_id: str(form, "zoom_meeting_id", { max: 30 }), zoom_passcode: str(form, "zoom_passcode", { max: 30 }),
    }));
  }, "Class created");
}
export async function updateClass(form) {
  await run("/admin/classes", async () => {
    await requireRole("admin");
    const sb = await createClient();
    must(await sb.from("classes").update({
      teacher_id: id(form, "teacher_id", false), status: oneOf(form, "status", ["active", "paused", "ended"], "active"), zoom_link: zoom(form, "zoom_link"),
    }).eq("id", id(form, "id")));
  }, "Class updated");
}
export async function deleteClass(form) {
  await run("/admin/classes", async () => {
    await requireRole("admin");
    const sb = await createClient();
    must(await sb.from("classes").delete().eq("id", id(form, "id")));
  }, "Class deleted");
}

// ---------- admin: fees ----------
// Return to the same filtered Fees view after an action.
const feesBack = (form) => {
  const q = String(form.get("back") || "");
  return /^\?[\w=&%.\-+]{0,400}$/.test(q) ? `/admin/fees${q}` : "/admin/fees";
};
const ORDER = /^[A-Za-z0-9_-]{1,64}$/;

export async function createFee(form) {
  await run(() => feesBack(form), async () => {
    await requireRole("admin");
    const amount = Number(str(form, "amount", { max: 12, req: true, label: "Amount" }));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e7) throw new Invalid("Invalid amount.");
    const month = `${date(form, "month", /^\d{4}-\d{2}$/)}-01`;
    const status = oneOf(form, "status", FEE, "pending");
    const due = str(form, "due_on", { max: 10 });
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Invalid("Invalid due date.");
    const paidOn = str(form, "paid_on", { max: 10 });
    if (paidOn && !/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) throw new Invalid("Invalid paid date.");
    const sb = await createClient();
    must(await sb.from("fees").insert({
      student_id: id(form, "student_id"), month, due_on: due || month, amount,
      currency: oneOf(form, "currency", CUR, "USD"), status,
      paid_on: status === "paid" ? paidOn || new Date().toISOString().slice(0, 10) : null,
      method: status === "paid" ? str(form, "method", { max: 40 }) : null, notes: str(form, "notes", { max: 500 }),
    }));
  }, "Fee added");
}
export async function setFeeStatus(form) {
  await run(() => feesBack(form), async () => {
    await requireRole("admin");
    const status = oneOf(form, "status", FEE, "pending");
    const sb = await createClient();
    must(await sb.from("fees").update({
      status, paid_on: status === "paid" ? new Date().toISOString().slice(0, 10) : null, method: str(form, "method", { max: 40 }),
    }).eq("id", id(form, "id")));
  }, "Fee updated");
}
export async function deleteFee(form) {
  await run(() => feesBack(form), async () => {
    await requireRole("admin");
    const sb = await createClient();
    must(await sb.from("fees").delete().eq("id", id(form, "id")));
  }, "Fee deleted");
}
// Link an online payment (made outside the enrollment form) to a student.
export async function assignPayment(form) {
  await run(() => feesBack(form), async () => {
    await requireRole("admin");
    const order = str(form, "order_id", { max: 64, req: true });
    if (!ORDER.test(order)) throw new Invalid("Invalid payment.");
    try { await assignOrder(createAdminClient(), order, id(form, "student_id", false)); }
    catch (e) { if (/enrollment|not found/i.test(e?.message)) throw new Invalid(e.message); throw e; }
  }, "Payment assigned");
}
// Stop an online monthly subscription now and waive its unpaid months.
export async function cancelEnrollment(form) {
  await run(() => feesBack(form), async () => {
    await requireRole("admin");
    const admin = createAdminClient();
    const { data: e } = await admin.from("enrollments").select("id, status, payment_type, subscription_id").eq("id", id(form, "id")).maybeSingle();
    if (!e) throw new Invalid("Enrollment not found.");
    if (e.status === "cancelled") throw new Invalid("Already cancelled.");
    if (e.payment_type === "monthly" && e.subscription_id && e.status === "active") {
      const { error } = await cancelSubscription(e.subscription_id);
      if (error) throw new Invalid(`Kelviq could not cancel it: ${error}`);
    }
    must(await admin.from("enrollments").update({ status: "cancelled" }).eq("id", e.id));
    must(await admin.from("fees").update({ status: "waived", notes: "Subscription cancelled" }).eq("enrollment_id", e.id).in("status", ["pending", "overdue"]));
  }, "Subscription cancelled");
}
export async function syncPayments(form) {
  await run(() => feesBack(form), async () => {
    await requireRole("admin");
    const r = await syncKelviq({ force: true });
    if (r.errors?.length) throw new Invalid(`Sync finished with problems: ${r.errors[0]}`.slice(0, 190));
  }, "Payments are up to date");
}

// ---------- teacher (ownership enforced in the database) ----------
export async function updateMyLink(form) {
  await run("/teacher", async () => {
    await requireRole("teacher");
    const sb = await createClient();
    const { error } = await sb.rpc("set_class_link", {
      p_class: id(form, "id"), p_link: zoom(form, "zoom_link"),
      p_meeting: str(form, "zoom_meeting_id", { max: 30 }), p_pass: str(form, "zoom_passcode", { max: 30 }),
    });
    if (error) throw new Invalid("You can only edit your own classes.");
  }, "Zoom details updated");
}
export async function logSession(form) {
  await run("/teacher", async () => {
    const me = await requireRole("teacher");
    const sb = await createClient();
    const { error } = await sb.from("class_sessions").insert({
      class_id: id(form, "class_id"), session_date: date(form, "session_date"),
      status: oneOf(form, "status", SESSION, "attended"), notes: str(form, "notes", { max: 500 }), created_by: me.id,
    });
    if (error) throw new Invalid("Could not save. Dates must be within the last 7 days, for your own class.");
  }, "Attendance saved");
}

// ---------- admin: articles ----------
const CATEGORIES = ["Quran", "Tajweed", "Hifz", "Arabic", "Islamic Studies", "Parenting", "Guides"];
const IMG = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120).replace(/-$/, "");

// Tell the public website to refresh its article cache right away.
async function pingSite() {
  const url = process.env.SITE_URL, secret = process.env.REVALIDATE_SECRET;
  if (!url || !secret) return;
  try {
    await fetch(`${url.replace(/\/$/, "")}/api/revalidate`, { method: "POST", headers: { "x-revalidate-secret": secret }, signal: AbortSignal.timeout(5000) });
  } catch (e) { console.error("[pingSite]", e.message); }
}

async function uploadImage(sb, file) {
  if (!file || typeof file !== "object" || !file.size) return null;
  if (file.size > 4 * 1024 * 1024) throw new Invalid("Cover image must be under 4 MB.");
  const ext = IMG[file.type];
  if (!ext) throw new Invalid("Cover must be a JPG, PNG or WebP image.");
  const buf = Buffer.from(await file.arrayBuffer());
  const magic = buf.subarray(0, 12);
  const real = (magic[0] === 0xff && magic[1] === 0xd8 && magic[2] === 0xff) || magic.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ||
    (magic.subarray(0, 4).toString() === "RIFF" && magic.subarray(8, 12).toString() === "WEBP");
  if (!real) throw new Invalid("That file is not a valid image.");
  const path = `${crypto.randomUUID()}.${ext}`;
  must(await sb.storage.from("articles").upload(path, buf, { contentType: file.type, upsert: false }));
  return sb.storage.from("articles").getPublicUrl(path).data.publicUrl;
}
const keysIn = (s = "") => [...String(s ?? "").matchAll(/\/storage\/v1\/object\/public\/articles\/([0-9a-f-]{36}\.(?:jpg|png|webp))/g)].map((m) => m[1]);
async function removeKeys(sb, keys) {
  const list = [...new Set(keys)];
  if (list.length) await sb.storage.from("articles").remove(list);
}

// Called from the editor when an image is inserted. Returns { url } or { error }.
export async function uploadArticleImage(fd) {
  await requireRole("admin");
  try {
    const sb = await createClient();
    const url = await uploadImage(sb, fd.get("file"));
    if (!url) return { error: "No file received." };
    return { url };
  } catch (e) {
    if (e instanceof Invalid) return { error: e.message };
    console.error("[uploadArticleImage]", e);
    return { error: "Upload failed. Please try again." };
  }
}

export async function saveArticle(form) {
  const aid = id(form, "id", false);
  let dest = aid ? `/admin/articles/${aid}` : "/admin/articles/new";
  const publish = form.get("intent") === "publish";
  await run(() => dest, async () => {
    await requireRole("admin");
    const sb = await createClient();
    const title = str(form, "title", { req: true, max: 160, label: "Title" });
    const slug = slugify(str(form, "slug", { max: 120 }) || title);
    if (!slug) throw new Invalid("Slug must contain letters or numbers.");
    const body = cleanHtml(str(form, "body", { req: true, max: 200000, label: "Article body" }));
    if (body.length > 100000) throw new Invalid("Article is too long.");
    const text = htmlToText(body);
    if (!text) throw new Invalid("Article body is required.");
    const words = text.split(/\s+/).length;
    const row = {
      title, slug, body, category: oneOf(form, "category", CATEGORIES, "Guides"),
      excerpt: str(form, "excerpt", { max: 400 }) || (text.length > 200 ? text.slice(0, 197).replace(/\s+\S*$/, "") + "…" : text),
      read_minutes: Math.min(120, Math.max(1, Math.round(words / 200))),
    };
    let old = null;
    if (aid) {
      const { data } = await sb.from("articles").select("status, published_at, cover_url, body").eq("id", aid).single();
      if (!data) throw new Invalid("Article not found.");
      old = data;
    }
    const cover = await uploadImage(sb, form.get("cover"));
    if (cover) row.cover_url = cover;
    else if (form.get("remove_cover") === "on") row.cover_url = null;
    row.status = publish ? "published" : "draft";
    row.published_at = publish ? old?.published_at || new Date().toISOString() : old?.published_at || null;

    const res = aid
      ? await sb.from("articles").update(row).eq("id", aid).select("id").single()
      : await sb.from("articles").insert(row).select("id").single();
    if (res.error?.code === "23505") throw new Invalid("Another article already uses that slug.");
    must(res);
    // Delete images that are no longer used (old cover, images removed from the body).
    if (old) {
      const keep = new Set([...keysIn(body), ...keysIn("cover_url" in row ? row.cover_url : old.cover_url)]);
      await removeKeys(sb, [...keysIn(old.body), ...keysIn(old.cover_url)].filter((k) => !keep.has(k)));
    }
    dest = `/admin/articles/${res.data.id}`;
    revalidatePath("/admin/articles");
    if (publish || old?.status === "published") await pingSite();
  }, publish ? "Published. It is live on the website." : "Draft saved");
}

export async function setArticleStatus(form) {
  await run("/admin/articles", async () => {
    await requireRole("admin");
    const status = oneOf(form, "status", ["draft", "published"], "draft");
    const sb = await createClient();
    const upd = { status };
    if (status === "published") {
      const { data } = await sb.from("articles").select("published_at").eq("id", id(form, "id")).single();
      upd.published_at = data?.published_at || new Date().toISOString();
    }
    must(await sb.from("articles").update(upd).eq("id", id(form, "id")));
    await pingSite();
  }, form.get("status") === "published" ? "Published" : "Unpublished. Removed from the website.");
}

export async function deleteArticle(form) {
  await run("/admin/articles", async () => {
    await requireRole("admin");
    const sb = await createClient();
    const { data } = await sb.from("articles").select("cover_url, body").eq("id", id(form, "id")).single();
    must(await sb.from("articles").delete().eq("id", id(form, "id")));
    await removeKeys(sb, [...keysIn(data?.cover_url), ...keysIn(data?.body)]);
    await pingSite();
  }, "Article deleted");
}
