-- Persistent conversations for the Work experience.
create table public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'New chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.chat_messages
  add column thread_id uuid references public.chat_threads(id) on delete cascade;

-- Preserve existing messages by grouping them into one legacy thread per workspace.
insert into public.chat_threads(workspace_id,user_id,title,created_at,updated_at)
select m.workspace_id,m.user_id,'Earlier conversation',min(m.created_at),max(m.created_at)
from public.chat_messages m
group by m.workspace_id,m.user_id;

update public.chat_messages m
set thread_id=t.id
from public.chat_threads t
where t.workspace_id=m.workspace_id and t.user_id=m.user_id;

create index chat_threads_user_updated_idx on public.chat_threads(user_id,updated_at desc);
create index chat_messages_thread_created_idx on public.chat_messages(thread_id,created_at);

create trigger chat_threads_updated_at before update on public.chat_threads
for each row execute function public.set_updated_at();

alter table public.chat_threads enable row level security;

create policy "thread owner reads" on public.chat_threads
for select to authenticated using ((select auth.uid())=user_id);
create policy "thread owner creates" on public.chat_threads
for insert to authenticated with check (
  (select auth.uid())=user_id and exists (
    select 1 from public.workspaces w
    where w.id=workspace_id and w.user_id=(select auth.uid())
  )
);
create policy "thread owner updates" on public.chat_threads
for update to authenticated using ((select auth.uid())=user_id)
with check ((select auth.uid())=user_id);
create policy "thread owner deletes" on public.chat_threads
for delete to authenticated using ((select auth.uid())=user_id);

grant select,insert,update,delete on public.chat_threads to authenticated;
