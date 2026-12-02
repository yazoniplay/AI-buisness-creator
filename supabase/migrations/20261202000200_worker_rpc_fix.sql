-- Expose only service-role callable RPC entry points; internal implementations remain in private schema.
create or replace function public.consume_run_credit(p_job_id uuid)
returns boolean language sql security definer
set search_path = '' as $$ select private.consume_run_credit(p_job_id); $$;
create or replace function public.refund_run_credit(p_job_id uuid)
returns boolean language sql security definer
set search_path = '' as $$ select private.refund_run_credit(p_job_id); $$;
create or replace function public.claim_agent_jobs(p_limit integer default 3)
returns setof public.agent_jobs language sql security definer
set search_path = '' as $$ select * from private.claim_agent_jobs(p_limit); $$;
revoke all on function public.consume_run_credit(uuid) from public, anon, authenticated;
revoke all on function public.refund_run_credit(uuid) from public, anon, authenticated;
revoke all on function public.claim_agent_jobs(integer) from public, anon, authenticated;
grant execute on function public.consume_run_credit(uuid) to service_role;
grant execute on function public.refund_run_credit(uuid) to service_role;
grant execute on function public.claim_agent_jobs(integer) to service_role;

-- The worker claims a job before charging it, so a valid claim is in 'running' state.
create or replace function private.consume_run_credit(p_job_id uuid)
returns boolean language plpgsql security definer
set search_path = '' as $$
declare v_job public.agent_jobs%rowtype; v_profile public.profiles%rowtype;
begin
  select * into v_job from public.agent_jobs where id=p_job_id for update;
  if not found or v_job.status <> 'running' then return false; end if;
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