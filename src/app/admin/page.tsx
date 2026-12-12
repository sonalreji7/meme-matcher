import { redirect } from "next/navigation";

/** /admin itself has no UI — send organizers to the dashboard. */
export default function AdminIndexPage() {
  redirect("/admin/dashboard");
}
