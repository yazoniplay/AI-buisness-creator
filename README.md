# Aether Desk

A persistent AI business-building workspace: chat, desktop windows, structured business kits, a Supabase-backed job queue, and serial GitHub publishing.

## Stack
- React + TypeScript + Vite
- Supabase Auth, Postgres, RLS, Edge Functions, Realtime
- GitHub Contents API (server-side only)
- Provider-agnostic LLM adapter

## Layout
```
src/                         React desktop workspace
supabase/migrations/         Schema, RLS, quota RPCs, dispatcher
supabase/functions/          Agent worker and billing webhook
docs/                        Deployment and operations runbook
```

## Local development
1. Install Node.js 20+.
2. `npm install`
3. Copy `.env.example` to `.env.local`; set the Supabase URL and publishable key.
4. `npm run dev`

Only the Supabase publishable key belongs in frontend configuration. Never expose service-role, LLM, payment, or GitHub secrets to the browser.

## Deployment
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for migrations, Edge Function secrets, cron, and verification.

Generated Google presence and advertising materials are drafts. Aether Desk does not create or verify Google accounts, guarantee Business Profile approval, or promise search rankings.

## Implementation status
Foundation release: schema and quota RPCs, bounded worker, desktop workspace shell, and runbook. Live billing, production email delivery, and deployment-specific provider configuration require setup and end-to-end testing before commercial launch.
