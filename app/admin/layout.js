import { requireRole } from "@/lib/auth";
import { Shell } from "../ui";

const links = [["/admin", "Dashboard", "home"], ["/admin/classes", "Classes & Zoom", "video"], ["/admin/students", "Students", "book"], ["/admin/fees", "Fees", "card"], ["/admin/articles", "Articles", "pen"], ["/admin/staff", "Teachers & Admins", "shield"]];

export default async function AdminLayout({ children }) {
  const me = await requireRole("admin");
  return <Shell me={me} links={links}>{children}</Shell>;
}
