-- Aether Desk initial schema. Apply with Supabase CLI after reviewing project settings.
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create type public.plan_tier as enum ('trial','pro','past_due','canceled');
create type public.agent_job_status as enum ('queued','running','completed','failed');
create type public.execution_mode as enum ('immediate','scheduled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  plan_tier public.plan_tier not null default 'trial',
  trial_ends_at timestamptz not null default (now() + interval '7 days'),
  runs_remaining integer not null default 2 check (runs_remaining >= 0),
  monthly_run_cap integer not null default 2 check (monthly_run_cap >= 0),
  billing_customer_id text unique,
  billing_subscription_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null default 'My workspace',
  desktop_state jsonb not null default '{"windows":[],"activeWindow":null}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user','assistant','tool')),
  content text not null default '',
  tool_payload jsonb,
  created_at timestamptz not null default now()
);

create table public.library_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  folder_path text not null default '/',
  file_name text not null,
  mime_or_ext text not null default 'text/plain',
  content text not null default '',
  github_path text,
  github_commit_url text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, folder_path, file_name)
);

create table public.agent_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  prompt text not null,
  business_input jsonb not null default '{}'::jsonb,
  execution_mode public.execution_mode not null default 'immediate',
  scheduled_for timestamptz,
  status public.agent_job_status not null default 'queued',
  attempts integer not null default 0 check (attempts >= 0),
  error_message text,
  credit_consumed boolean not null default false,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  constraint scheduled_jobs_have_time check (execution_mode <> 'scheduled' or scheduled_for is not null)
);

create table public.business_kits (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.agent_jobs(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  business_blueprint jsonb not null,
  storefront_code text not null,
  google_presence_plan jsonb not null,
  ad_campaigns jsonb not null,
  launch_playbook jsonb not null,
  github_base_path text,
  created_at timestamptz not null default now()
);

create table private.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.agent_jobs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  state text not null check (state in ('consumed','refunded')),
  created_at timestamptz not null default now(),
  refunded_at timestamptz
);

create index workspaces_user_idx on public.workspaces(user_id);
create index messages_workspace_created_idx on public.chat_messages(workspace_id, created_at);
create index library_workspace_path_idx on public.library_items(workspace_id, folder_path);
create index jobs_dispatch_idx on public.agent_jobs(status, scheduled_for, created_at);
create index jobs_user_created_idx on public.agent_jobs(user_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;

create trigger profiles_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
create trigger workspaces_updated_at before update on public.workspaces
for each row execute function public.set_updated_at();
create trigger library_updated_at before update on public.library_items
for each row execute function public.set_updated_at();

create or replace function private.bootstrap_new_user()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  insert into public.profiles(id,email) values(new.id,new.email)
  on conflict (id) do update set email = excluded.email;
  insert into public.workspaces(user_id,name) values(new.id,'My workspace');
  return new;
end;
$$;
revoke all on function private.bootstrap_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
for each row execute function private.bootstrap_new_user();

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.chat_messages enable row level security;
alter table public.library_items enable row level security;
alter table public.agent_jobs enable row level security;
alter table public.business_kits enable row level security;

create policy "profile owner reads profile" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "workspace owner reads" on public.workspaces for select to authenticated using ((select auth.uid()) = user_id);
create policy "workspace owner inserts" on public.workspaces for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "workspace owner updates" on public.workspaces for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "workspace owner deletes" on public.workspaces for delete to authenticated using ((select auth.uid()) = user_id);

create policy "messages owner reads" on public.chat_messages for select to authenticated using ((select auth.uid()) = user_id);
create policy "messages owner inserts" on public.chat_messages for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "messages owner deletes" on public.chat_messages for delete to authenticated using ((select auth.uid()) = user_id);

create policy "library owner reads" on public.library_items for select to authenticated using ((select auth.uid()) = user_id);
create policy "library owner inserts" on public.library_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "library owner updates" on public.library_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "library owner deletes" on public.library_items for delete to authenticated using ((select auth.uid()) = user_id);

create policy "jobs owner reads" on public.agent_jobs for select to authenticated using ((select auth.uid()) = user_id);
create policy "jobs owner inserts" on public.agent_jobs for insert to authenticated with check (
  (select auth.uid()) = user_id and status = 'queued' and attempts = 0 and credit_consumed = false
);
create policy "kits owner reads" on public.business_kits for select to authenticated using ((select auth.uid()) = user_id);

-- Profiles are deliberately read-only to end users. Billing and credits are server-controlled.
revoke insert, update, delete on public.profiles from anon, authenticated;
revoke update, delete on public.agent_jobs from anon, authenticated;
grant select on public.profiles, public.workspaces, public.chat_messages, public.library_items, public.agent_jobs, public.business_kits to authenticated;
grant insert, update, delete on public.workspaces, public.library_items to authenticated;
grant insert, delete on public.chat_messages to authenticated;
grant insert on public.agent_jobs to authenticated;

create or replace function private.consume_run_credit(p_job_id uuid)
returns boolean language plpgsql security definer
set search_path = '' as $$
declare v_job public.agent_jobs%rowtype; v_profile public.profiles%rowtype;
begin
  select * into v_job from public.agent_jobs where id=p_job_id for update;
  if not found or v_job.status <> 'queued' then return false; end if;
  if exists(select 1 from private.credit_ledger where job_id=p_job_id) then return true; end if;
  select * into v_profile from public.profiles where id=v_job.user_id for update;
  if not found then return false; end if;
  if v_profile.plan_tier='trial' then
    if v_profile.trial_ends_at <= now() then return false; end if;
  elsif v_profile.plan_tier <> 'pro' then return false;
  end if;
  if v_profile.runs_remaining <= 0 then return false; end if;
  update public.profiles set runs_remaining=runs_remaining-1 where id=v_job.user_id;
  insert into private.credit_ledger(job_id,user_id,state) values(p_job_id,v_job.user_id,'consumed');
  update public.agent_jobs set credit_consumed=true where id=p_job_id;
  return true;
end;
$$;

create or replace function private.refund_run_credit(p_job_id uuid)
returns boolean language plpgsql security definer
set search_path = '' as $$
declare v_ledger private.credit_ledger%rowtype;
begin
  select * into v_ledger from private.credit_ledger where job_id=p_job_id for update;
  if not found or v_ledger.state <> 'consumed' then return false; end if;
  update public.profiles set runs_remaining=least(runs_remaining+1,monthly_run_cap) where id=v_ledger.user_id;
  update private.credit_ledger set state='refunded',refunded_at=now() where id=v_ledger.id;
  return true;
end;
$$;

create or replace function private.claim_agent_jobs(p_limit integer default 3)
returns setof public.agent_jobs language plpgsql security definer
set search_path = '' as $$
begin
  return query
  with candidates as (
    select id from public.agent_jobs
    where status='queued'
      and (execution_mode='immediate' or scheduled_for <= now())
      and attempts < 3
    order by coalesce(scheduled_for,created_at),created_at
    for update skip locked
    limit greatest(1,least(p_limit,5))
  )
  update public.agent_jobs j
  set status='running',started_at=now(),attempts=attempts+1
  from candidates c where j.id=c.id
  returning j.*;
end;
$$;

revoke all on function private.consume_run_credit(uuid) from public, anon, authenticated;
revoke all on function private.refund_run_credit(uuid) from public, anon, authenticated;
revoke all on function private.claim_agent_jobs(integer) from public, anon, authenticated;
grant execute on function private.consume_run_credit(uuid) to service_role;
grant execute on function private.refund_run_credit(uuid) to service_role;
grant execute on function private.claim_agent_jobs(integer) to service_role;

-- Optional scheduled dispatcher. Configure these DB settings before enabling the cron job:
-- alter database postgres set app.settings.agent_worker_url = 'https://PROJECT.supabase.co/functions/v1/process-agent-jobs';
-- alter database postgres set app.settings.agent_worker_secret = 'LONG_RANDOM_SECRET';
create or replace function private.dispatch_due_agent_jobs()
returns void language plpgsql security definer
set search_path = '' as $$
declare v_url text; v_secret text;
begin
  v_url := current_setting('app.settings.agent_worker_url',true);
  v_secret := current_setting('app.settings.agent_worker_secret',true);
  if coalesce(v_url,'')='' or coalesce(v_secret,'')='' then
    raise warning 'Aether Desk dispatcher not configured; skipping';
    return;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',v_secret),
    body := jsonb_build_object('source','pg_cron'),
    timeout_milliseconds := 5000
  );
end;
$$;
revoke all on function private.dispatch_due_agent_jobs() from public, anon, authenticated;
grant execute on function private.dispatch_due_agent_jobs() to postgres;

select cron.schedule(
  'aether-desk-agent-dispatch',
  '* * * * *',
  $$select private.dispatch_due_agent_jobs();$$
) where not exists (select 1 from cron.job where jobname='aether-desk-agent-dispatch');

-- NOTE: profile provisioning starts with a 7-day / 2-run trial. Subscription webhooks
-- must update plan_tier, trial_ends_at, runs_remaining and monthly_run_cap atomically.
-- Do not expose private schema functions through PostgREST.
