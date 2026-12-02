# Deployment and operations runbook

## 1. Prerequisites
- Supabase project (Auth, Database, Edge Functions enabled).
- GitHub fine-grained PAT restricted to `yazoniplay/AI-buisness-creator`, with Contents: Read and write. Keep it in Edge Function secrets.
- LLM provider key and an OpenAI-compatible chat-completions endpoint.
- Node.js 20+ and current Supabase CLI.

## 2. Frontend
1. `npm install`
2. Copy `.env.example` to `.env.local`.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable/anon key only).
4. `npm run build`; deploy the generated `dist/` directory to a static host.

Never put a service-role key, GitHub token, LLM key or billing secret in any `VITE_*` variable.

## 3. Database
1. Link the project: `supabase link --project-ref YOUR_REF`.
2. Review migrations, then apply: `supabase db push`.
3. Confirm the new-user trigger creates a profile and workspace.
4. Confirm RLS policies are enabled on all public user tables.
5. The migration schedules a dispatcher each minute. Configure the database settings before relying on it:
   - `app.settings.agent_worker_url`: Edge Function URL.
   - `app.settings.agent_worker_secret`: long random secret matching `WORKER_SECRET`.
   Use your SQL editor / database settings workflow; do not commit secrets.

The internal worker RPCs are exposed as public-schema functions but EXECUTE is revoked from PUBLIC, anon and authenticated and granted only to service_role. Keep the private schema unexposed.

## 4. Edge Function
Set secrets:
```sh
supabase secrets set SUPABASE_URL=https://YOUR_REF.supabase.co
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
supabase secrets set LLM_API_KEY=YOUR_LLM_KEY
supabase secrets set LLM_API_URL=https://generativelanguage.googleapis.com/v1beta/openai/chat/completions
supabase secrets set LLM_MODEL=gemini-2.5-flash
supabase secrets set GITHUB_TOKEN=YOUR_FINE_GRAINED_PAT
supabase secrets set GITHUB_REPO_OWNER=yazoniplay
supabase secrets set GITHUB_REPO_NAME=AI-buisness-creator
supabase secrets set WORKER_SECRET=LONG_RANDOM_SECRET
```
Deploy:
```sh
supabase functions deploy process-agent-jobs
```
For authenticated direct invocation, configure the function JWT verification according to your Supabase CLI version. The worker verifies the user's JWT itself. Cron invocations use the separate worker secret.

## 5. Important implementation hardening before public launch
- The worker currently uses a generic OpenAI-compatible endpoint. Confirm the chosen provider accepts the JSON response format and token parameters; adjust the adapter to that provider's exact API contract.
- The worker performs a serial GitHub Contents API update/create for each file. For larger bundles, use a single Git tree/commit transaction or a per-job distributed lock. The current serial sequence avoids same-job parallel SHA conflicts but does not serialize two different jobs writing the same paths; generated job-specific paths reduce that risk.
- The initial migration creates a seven-day / two-run trial. Billing webhook is intentionally fail-closed and returns 501 until provider signature verification and idempotent event processing are implemented. Do not enable live checkout yet.
- Implement Stripe webhook signature verification against the raw body with timestamp tolerance, persist processed event IDs, and update subscription fields in a transaction. Never accept client-provided entitlements.
- Configure transactional email (custom SMTP / provider) for signup confirmation, password reset and trial notices.
- Supabase free projects may pause after inactivity. A scheduled dispatcher only runs while the project is active; use an appropriate paid production plan or an external uptime/monitoring strategy consistent with provider terms.
- Add request rate limits, maximum prompt size, content moderation, job idempotency, structured logs, retry/backoff and a dead-letter workflow.
- Validate storefront HTML in an isolated sandbox. Never allow same-origin privileges for untrusted generated content.
- Add data retention, deletion/export, privacy notice, terms, tax and consumer-protection review before commercial release.

## 6. Functional verification
1. Create a test account; verify profile and starter workspace were provisioned.
2. Confirm user A cannot read user B's workspace, messages, jobs, files or kits.
3. Insert a test job; invoke the worker. Confirm a valid trial credit is deducted once.
4. Force an LLM failure and confirm the credit is refunded exactly once.
5. Force a GitHub API failure and confirm the job fails without a net credit charge.
6. Confirm all six files appear under `generated-businesses/<slug>-<job-id>/` and each write has a commit URL.
7. Confirm library items and the business kit are persisted.
8. Test two simultaneous job submissions and verify credits cannot go negative.
9. Test a scheduled job and verify it is not processed before `scheduled_for`.
10. Check the Supabase logs, GitHub commit history, browser console and production build.

## 7. Quota semantics
The quota is server-enforced by a row lock on the profile and a unique ledger row per job. Failed runs are refunded idempotently. Subscription renewal logic must reset `runs_remaining` to the configured monthly cap and update the billing period. The current schema intentionally does not implement a provider webhook or automatic renewal reset until the provider is selected and signature verification is added.
