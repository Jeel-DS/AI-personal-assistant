import OpenAI from "openai";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const inputSchema = z.object({ message: z.string().trim().min(1).max(4000), history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(12).optional() });
const createTaskSchema = z.object({ title: z.string().trim().min(1).max(180), description: z.string().max(2000).optional(), priority: z.enum(["critical", "high", "medium", "low"]).default("medium"), estimated_minutes: z.number().int().min(5).max(1440).default(30), due_date: z.string().date().optional() });
const updateTaskSchema = z.object({ id: z.string().uuid(), status: z.enum(["todo", "in_progress", "completed"]).optional(), due_date: z.string().date().nullable().optional() });
const tools: OpenAI.Responses.Tool[] = [
  { type: "function", name: "get_tasks", description: "Retrieve this user's open tasks, ordered by urgency and date.", parameters: { type: "object", properties: { status: { type: "string", enum: ["todo", "in_progress", "completed", "all"] } }, additionalProperties: false } },
  { type: "function", name: "get_goals", description: "Retrieve this user's goals and their progress.", parameters: { type: "object", properties: {}, additionalProperties: false } },
  { type: "function", name: "get_activity_summary", description: "Summarize only actual logged activity for the recent period.", parameters: { type: "object", properties: {}, additionalProperties: false } },
  { type: "function", name: "create_task", description: "Create a task when the user clearly requested one. This saves it to their account.", parameters: { type: "object", properties: { title: { type: "string" }, description: { type: "string" }, priority: { type: "string", enum: ["critical", "high", "medium", "low"] }, estimated_minutes: { type: "integer" }, due_date: { type: "string", description: "YYYY-MM-DD" } }, required: ["title"], additionalProperties: false } },
  { type: "function", name: "update_task", description: "Complete, reopen, set in progress, or reschedule one task explicitly identified by the user. Does not delete tasks.", parameters: { type: "object", properties: { id: { type: "string" }, status: { type: "string", enum: ["todo", "in_progress", "completed"] }, due_date: { type: ["string", "null"], description: "YYYY-MM-DD or null to clear" } }, required: ["id"], additionalProperties: false } },
];
export async function POST(request: Request) {
  try {
    const parsed = inputSchema.safeParse(await request.json());
    if (!parsed.success) return Response.json({ error: "Please enter a message under 4,000 characters." }, { status: 400 });
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return Response.json({ error: "AI is not configured yet. Add OPENAI_API_KEY to your environment." }, { status: 503 });
    const supabase = await createClient(); const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return Response.json({ error: "Sign in to use your private assistant." }, { status: 401 });
    const client = new OpenAI({ apiKey });
    const history = parsed.data.history ?? [];
    const input: OpenAI.Responses.ResponseInputItem[] = [...history.slice(0, -1).map(m => ({ role: m.role, content: m.content } as OpenAI.Responses.EasyInputMessage)), { role: "user", content: parsed.data.message }];
    const instructions = "You are LifeOS, a thoughtful personal productivity assistant. Base claims on tool results; say when information is missing. Give concise, practical advice without judgment. Retrieve the user's saved tasks/goals/activity when relevant. Only create or modify records when the user's request clearly asks for it. Never claim an action succeeded unless its tool result confirms it. Never delete data. If planning, respect task duration and due dates; do not invent calendar availability. This app has no connected calendar.";
    let response = await client.responses.create({ model: process.env.OPENAI_MODEL || "gpt-4.1-mini", instructions, input, tools, tool_choice: "auto", max_output_tokens: 700 });
    let changes = false;
    for (let turn = 0; turn < 4; turn++) {
      const calls = response.output.filter((item): item is OpenAI.Responses.ResponseFunctionToolCall => item.type === "function_call");
      if (!calls.length) break;
      const outputs: OpenAI.Responses.ResponseInputItem[] = [];
      for (const call of calls) {
        let args: any; try { args = JSON.parse(call.arguments); } catch { outputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ error: "Invalid tool arguments." }) }); continue; }
        let result: unknown;
        if (call.name === "get_tasks") {
          const status = args.status; let query = supabase.from("tasks").select("id,title,description,status,priority,estimated_minutes,due_date,goal_id").order("due_date", { ascending: true, nullsFirst: false }).limit(40);
          if (status && status !== "all") query = query.eq("status", status); else if (!status) query = query.neq("status", "completed");
          const r = await query; result = r.error ? { error: r.error.message } : r.data;
        } else if (call.name === "get_goals") { const r = await supabase.from("goals").select("title,description,status,progress,target_date").order("created_at", { ascending: false }).limit(30); result = r.error ? { error: r.error.message } : r.data;
        } else if (call.name === "get_activity_summary") { const since = new Date(Date.now() - 7 * 86400000).toISOString(); const r = await supabase.from("activities").select("category,duration_minutes,notes,started_at").gte("started_at", since).order("started_at", { ascending: false }).limit(100); result = r.error ? { error: r.error.message } : r.data;
        } else if (call.name === "create_task") { const p = createTaskSchema.safeParse(args); if (!p.success) result = { error: "Task details were invalid." }; else { const r = await supabase.from("tasks").insert({ user_id: user.id, ...p.data, status: "todo" }).select("id,title,status,priority,due_date").single(); result = r.error ? { error: r.error.message } : { success: true, task: r.data }; if (!r.error) changes = true; }
        } else if (call.name === "update_task") { const p = updateTaskSchema.safeParse(args); if (!p.success) result = { error: "Task update was invalid." }; else { const { id, ...update } = p.data; if (!Object.keys(update).length) result = { error: "Specify a status or due date change." }; else { const payload: Record<string, unknown> = { ...update }; if (update.status) payload.completed_at = update.status === "completed" ? new Date().toISOString() : null; const r = await supabase.from("tasks").update(payload).eq("id", id).select("id,title,status,due_date").maybeSingle(); result = r.error ? { error: r.error.message } : r.data ? { success: true, task: r.data } : { error: "Task was not found in this account." }; if (r.data) changes = true; } }
        } else result = { error: "Unknown tool." };
        outputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(result) });
      }
      response = await client.responses.create({ model: process.env.OPENAI_MODEL || "gpt-4.1-mini", instructions, previous_response_id: response.id, input: outputs, tools, tool_choice: "auto", max_output_tokens: 700 });
    }
    return Response.json({ reply: response.output_text || "I couldn't generate a reply. Please try again.", changes });
  } catch (error) { console.error("assistant_request_failed", error); return Response.json({ error: error instanceof Error ? error.message : "The assistant could not complete this request." }, { status: 500 }); }
}
