import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Head, Flash } from "../../../ui";
import Editor from "../Editor";

export default async function EditArticle({ params, searchParams }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sb = await createClient();
  const { data: a } = await sb.from("articles").select("*").eq("id", id).single();
  if (!a) notFound();
  return <><Head title="Edit article" sub={a.title} /><Flash searchParams={searchParams} /><Editor a={a} /></>;
}
