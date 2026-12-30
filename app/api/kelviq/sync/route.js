import { timingSafeEqual } from "node:crypto";
import { syncKelviq } from "@/lib/kelviq";

// Scheduled sync (e.g. Vercel Cron). Requires "Authorization: Bearer $CRON_SECRET".
export const dynamic = "force-dynamic";

export async function GET(request) {
  const secret = process.env.CRON_SECRET || "";
  const got = request.headers.get("authorization") || "";
  const want = `Bearer ${secret}`;
  if (secret.length < 32 || got.length !== want.length || !timingSafeEqual(Buffer.from(got), Buffer.from(want))) return new Response(null, { status: 401 });
  const r = await syncKelviq({ force: true });
  return Response.json({ ok: true, added: r.added || 0, errors: (r.errors || []).length });
}
