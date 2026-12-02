-- Tighten client-created chat messages and bound untrusted job payload size.
drop policy if exists "messages owner inserts" on public.chat_messages;
create policy "users can append user messages" on public.chat_messages
for insert to authenticated
with check ((select auth.uid()) = user_id and role = 'user');

alter table public.agent_jobs
  add constraint agent_job_prompt_size check (char_length(prompt) between 1 and 12000),
  add constraint agent_job_input_size check (octet_length(business_input::text) <= 24000);
