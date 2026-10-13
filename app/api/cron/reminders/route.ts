import { createAdminClient } from "@/lib/supabase/admin";
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try { const supabase = createAdminClient(); const { data, error } = await supabase.rpc("process_due_reminders"); if (error) return Response.json({ error: "Reminder job failed. Ensure the migration is applied." }, { status: 500 }); return Response.json({ processed: data ?? 0 }); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Reminder job failed." }, { status: 500 }); }
}
