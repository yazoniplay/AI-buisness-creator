/// <reference lib="deno.ns" />
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-worker-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Job = {
  id: string; user_id: string; workspace_id: string; prompt: string;
  business_input: Record<string, unknown>; attempts: number;
};
type Kit = {
  business_blueprint: Record<string, unknown>;
  storefront_code: string;
  google_presence_plan: Record<string, unknown>;
  ad_campaigns: Record<string, unknown>;
  launch_playbook: Record<string, unknown>;
};
const requiredKeys = ["business_blueprint", "storefront_code", "google_presence_plan", "ad_campaigns", "launch_playbook"] as const;

function validateKit(value: unknown): Kit {
  if (!value || typeof value !== "object") throw new Error("Model returned a non-object response");
  const v = value as Record<string, unknown>;
  for (const key of requiredKeys) if (!(key in v)) throw new Error(`Missing artifact: ${key}`);
  for (const key of ["business_blueprint", "google_presence_plan", "ad_campaigns", "launch_playbook"]) {
    if (!v[key] || typeof v[key] !== "object" || Array.isArray(v[key])) throw new Error(`Invalid object artifact: ${key}`);
  }
  if (typeof v.storefront_code !== "string" || v.storefront_code.length < 300 || v.storefront_code.length > 120000) {
    throw new Error("Storefront HTML is missing or outside allowed size limits");
  }
  return v as Kit;
}

async function timedFetch(url: string, init: RequestInit, timeoutMs = 45000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("request timeout"), timeoutMs);
  try { return await fetch(url, { ...init, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

async function generate(job: Job): Promise<Kit> {
  const key = Deno.env.get("LLM_API_KEY");
  const url = Deno.env.get("LLM_API_URL");
  if (!key || !url) throw new Error("LLM_API_KEY and LLM_API_URL must be configured");
  const model = Deno.env.get("LLM_MODEL") ?? "gemini-2.5-flash";
  const prompt = `You are Aether Desk, a careful business planning and web implementation agent.
Create a practical starter business kit from this user brief. Return ONLY valid JSON with exactly these top-level keys:
business_blueprint (object: name_options, domain_ideas, positioning, value_proposition, ideal_customer_profile, problem_solution, pricing, voice, visual_system),
storefront_code (string: complete responsive self-contained HTML/CSS/JS; do not use external dependencies; include clear editable contact placeholders, accessible forms, hero, offers, proof placeholders labelled as placeholders, FAQ),
google_presence_plan (object: SEO title/meta, keyword clusters, landing copy, Search Console checklist, Business Profile eligibility and verification notes),
ad_campaigns (object: Google search headlines/descriptions/keyword themes, social hooks, 15-30 second scripts, creative briefs, targeting hypotheses),
launch_playbook (object: day-one sequence, acquisition, cadence, tracking).
Do not invent customer testimonials, performance metrics, certifications, legal claims or business addresses. Explicitly label assumptions. Google Business Profile eligibility and verification are decided by Google; never promise instant approval or ranking. Advertising copy is a draft and must be reviewed for platform policy and local law.
User brief: ${JSON.stringify(job.business_input)}
User instruction: ${job.prompt}`;
  const response = await timedFetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model, temperature: 0.35, max_tokens: 10000,
      messages: [
        { role: "system", content: "Return strictly valid JSON. No markdown fences." },
        { role: "user", content: prompt }
      ],
      response_format: { type: "json_object" }
    })
  });
  if (!response.ok) throw new Error(`LLM provider error ${response.status}: ${(await response.text()).slice(0,500)}`);
  const payload = await response.json();
  const raw = payload.choices?.[0]?.message?.content;
  if (typeof raw !== "string") throw new Error("LLM response did not contain message content");
  return validateKit(JSON.parse(raw));
}

function slug(input: unknown): string {
  const raw = typeof input === "string" ? input : "new-business";
  return raw.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,48) || "new-business";
}
function filesFor(job: Job, kit: Kit) {
  const base = `generated-businesses/${slug(kit.business_blueprint.name_options instanceof Array ? kit.business_blueprint.name_options[0] : "new-business")}-${job.id.slice(0,8)}`;
  return [
    { path: `${base}/blueprint.json`, content: JSON.stringify(kit.business_blueprint,null,2) },
    { path: `${base}/storefront/index.html`, content: kit.storefront_code },
    { path: `${base}/google-seo/plan.json`, content: JSON.stringify(kit.google_presence_plan,null,2) },
    { path: `${base}/ads/campaigns.json`, content: JSON.stringify(kit.ad_campaigns,null,2) },
    { path: `${base}/playbook/launch.json`, content: JSON.stringify(kit.launch_playbook,null,2) },
    { path: `${base}/README.md`, content: `# Business starter kit\n\nGenerated by Aether Desk for job ${job.id}. Review all assumptions and draft copy before publishing. Google eligibility, verification and ranking are not guaranteed.\n` }
  ];
}

async function publishSerial(files: {path:string;content:string}[]) {
  const token = Deno.env.get("GITHUB_TOKEN");
  const owner = Deno.env.get("GITHUB_REPO_OWNER") ?? "yazoniplay";
  const repo = Deno.env.get("GITHUB_REPO_NAME") ?? "AI-buisness-creator";
  if (!token) throw new Error("GITHUB_TOKEN is not configured");
  const commits: {path:string;sha:string;url:string}[] = [];
  for (const file of files) {
    const endpoint = `https://api.github.com/repos/${owner}/${repo}/contents/${file.path}`;
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    const existing = await timedFetch(endpoint, { headers }, 15000);
    let response: Response;
    const message = `Aether Desk: publish ${file.path}`;
    if (existing.status === 200) {
      const current = await existing.json();
      response = await timedFetch(endpoint, {
        method:"PUT", headers:{...headers,"Content-Type":"application/json"},
        body:JSON.stringify({message,content:btoa(unescape(encodeURIComponent(file.content))),sha:current.sha})
      },20000);
    } else if (existing.status === 404) {
      response = await timedFetch(endpoint, {
        method:"PUT", headers:{...headers,"Content-Type":"application/json"},
        body:JSON.stringify({message,content:btoa(unescape(encodeURIComponent(file.content)))})
      },20000);
    } else {
      throw new Error(`GitHub read failed ${existing.status}: ${(await existing.text()).slice(0,300)}`);
    }
    if (!response.ok) throw new Error(`GitHub write failed ${response.status} for ${file.path}: ${(await response.text()).slice(0,400)}`);
    const result = await response.json();
    commits.push({path:file.path,sha:result.commit.sha,url:result.content.html_url});
  }
  return commits;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", {headers:cors});
  if (req.method !== "POST") return json({error:"Method not allowed"},405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl,serviceKey,{auth:{persistSession:false}});
  const workerSecret = Deno.env.get("WORKER_SECRET");
  const internal = !!workerSecret && req.headers.get("x-worker-secret") === workerSecret;
  let requestedJobId: string | undefined;
  let userId: string | undefined;
  if (!internal) {
    const auth = req.headers.get("Authorization") ?? "";
    const jwt = auth.replace(/^Bearer\s+/i,"");
    if (!jwt) return json({error:"Authentication required"},401);
    const {data,error} = await admin.auth.getUser(jwt);
    if (error || !data.user) return json({error:"Invalid session"},401);
    userId = data.user.id;
    try { requestedJobId = (await req.json()).job_id; } catch { return json({error:"job_id required"},400); }
    if (!requestedJobId) return json({error:"job_id required"},400);
  }

  let jobs: Job[] = [];
  if (internal) {
    const {data,error} = await admin.rpc("claim_agent_jobs",{p_limit:3});
    if (error) return json({error:"Unable to claim jobs",detail:error.message},500);
    jobs = (data ?? []) as Job[];
  } else {
    const {data,error} = await admin.from("agent_jobs").update({status:"running",started_at:new Date().toISOString(),attempts:1})
      .eq("id",requestedJobId).eq("user_id",userId).eq("status","queued").select("*").maybeSingle();
    if (error) return json({error:error.message},500);
    if (!data) return json({error:"Job not found or already claimed"},409);
    jobs = [data as Job];
  }

  const results = [];
  for (const job of jobs) {
    const threadId = typeof job.business_input?.thread_id === "string" ? job.business_input.thread_id : null;
    try {
      const {data:credit,error:creditError} = await admin.rpc("consume_run_credit",{p_job_id:job.id});
      if (creditError || credit !== true) throw new Error(creditError?.message ?? "No valid plan or run credits remain");
      await admin.from("chat_messages").insert({workspace_id:job.workspace_id,user_id:job.user_id,thread_id:threadId,role:"tool",content:"Business build started",tool_payload:{job_id:job.id,status:"running",step:"generation"}});
      const kit = await generate(job);
      const commits = await publishSerial(filesFor(job,kit));
      const base = commits[0]?.path.split("/").slice(0,-1).join("/") ?? null;
      const {error:kitError} = await admin.from("business_kits").insert({
        job_id:job.id,workspace_id:job.workspace_id,user_id:job.user_id,
        business_blueprint:kit.business_blueprint,storefront_code:kit.storefront_code,
        google_presence_plan:kit.google_presence_plan,ad_campaigns:kit.ad_campaigns,
        launch_playbook:kit.launch_playbook,github_base_path:base
      });
      if (kitError) throw new Error(`Kit persistence failed: ${kitError.message}`);
      const libraryRows = filesFor(job,kit).map(file => {
        const commit = commits.find(c=>c.path===file.path)!;
        const split = file.path.split("/");
        return {workspace_id:job.workspace_id,user_id:job.user_id,folder_path:split.slice(0,-1).join("/"),file_name:split.at(-1),mime_or_ext:file.path.endsWith(".html")?"text/html":file.path.endsWith(".json")?"application/json":"text/markdown",content:file.content,github_path:file.path,github_commit_url:commit.url,metadata:{commit_sha:commit.sha}};
      });
      const {error:libError} = await admin.from("library_items").upsert(libraryRows,{onConflict:"workspace_id,folder_path,file_name"});
      if (libError) throw new Error(`Library persistence failed: ${libError.message}`);
      await admin.from("agent_jobs").update({status:"completed",completed_at:new Date().toISOString(),error_message:null}).eq("id",job.id);
      await admin.from("chat_messages").insert({workspace_id:job.workspace_id,user_id:job.user_id,thread_id:threadId,role:"assistant",content:"Your business starter kit is ready. The five pillars have been saved and published to GitHub.",tool_payload:{job_id:job.id,commits,github_base_path:base}});
      results.push({job_id:job.id,status:"completed",commits});
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown agent error";
      await admin.rpc("refund_run_credit",{p_job_id:job.id});
      await admin.from("agent_jobs").update({status:"failed",completed_at:new Date().toISOString(),error_message:message.slice(0,1000)}).eq("id",job.id);
      await admin.from("chat_messages").insert({workspace_id:job.workspace_id,user_id:job.user_id,thread_id:threadId,role:"tool",content:`Build failed: ${message}`,tool_payload:{job_id:job.id,status:"failed",refunded:true}});
      results.push({job_id:job.id,status:"failed",error:message});
    }
  }
  return json({results});
});