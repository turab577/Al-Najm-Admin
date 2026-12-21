import { requireRole } from "@/lib/auth";
import { Shell } from "../ui";

export default async function TeacherLayout({ children }) {
  const me = await requireRole("teacher");
  return <Shell me={me} links={[["/teacher", "My classes", "video"]]}>{children}</Shell>;
}
