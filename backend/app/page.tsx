import Dashboard from "@/app/components/Dashboard";
import { requirePageUser } from "@/app/lib/auth";
import { unreadNotificationCount } from "@/app/lib/notifications";

// Staff dashboard: claims adjusters and admins only.
export default async function HomePage() {
  const user = await requirePageUser("CLAIMS_ADJUSTER", "ADMIN");
  const unread = await unreadNotificationCount(user.userId).catch(() => 0);
  return <Dashboard user={user} unread={unread} />;
}
