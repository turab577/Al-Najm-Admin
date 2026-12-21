import { cache } from "react";
import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";

export const getMe = cache(async () => {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data } = await sb.from("profiles").select("*").eq("id", user.id).single();
  return data;
});

// role: "admin" | "teacher" | undefined (any signed-in, active user)
export async function requireRole(role) {
  const me = await getMe();
  if (!me) redirect("/login");
  if (!me.active) redirect("/login?error=Your account is inactive. Contact an admin.");
  if (role && me.role !== role) redirect(me.role === "admin" ? "/admin" : "/teacher");
  return me;
}
