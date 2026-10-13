import { createClient } from "@/lib/supabase/server";
import LifeOS from "@/components/lifeos";
export default async function Home() {
  let user = null; let tasks: any[] = []; let goals: any[] = []; let activities: any[] = []; let reminders: any[] = []; let setupError = "";
  try {
    const supabase = await createClient();
    const result = await supabase.auth.getUser(); user = result.data.user;
    if (user) {
      const [t, g, a, r] = await Promise.all([
        supabase.from("tasks").select("*").order("created_at", { ascending: false }).limit(100),
        supabase.from("goals").select("*").order("created_at", { ascending: false }),
        supabase.from("activities").select("*").order("started_at", { ascending: false }).limit(10),
        supabase.from("reminders").select("*").eq("status", "pending").order("scheduled_for", { ascending: true }).limit(8),
      ]);
      tasks = t.data ?? []; goals = g.data ?? []; activities = a.data ?? []; reminders = r.data ?? [];
    }
  } catch (e) { setupError = e instanceof Error ? e.message : "Unable to connect to Supabase."; }
  return <LifeOS user={user ? { id: user.id, email: user.email ?? "" } : null} initial={{ tasks, goals, activities, reminders }} setupError={setupError} />;
}
