import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";

export default async function Home() {
  const me = await requireRole();
  redirect(me.role === "admin" ? "/admin" : "/teacher");
}
