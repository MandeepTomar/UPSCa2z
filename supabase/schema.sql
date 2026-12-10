-- Run once in Supabase → SQL Editor.
create table if not exists public.test_attempts (
  id uuid primary key,                       -- generated in the browser so guest attempts can be synced idempotently
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  test_key text not null,                    -- 'year:2024' | 'topic:dpsp'
  title text,
  mode text,                                 -- 'practice' | null (full paper)
  test_url text,
  score numeric not null,
  max_score numeric not null,
  correct int not null,
  wrong int not null,
  skipped int not null,
  accuracy int not null,
  time_taken int,                            -- seconds
  subject_breakdown jsonb,
  created_at timestamptz not null default now()
);
create index if not exists test_attempts_user_created on public.test_attempts (user_id, created_at desc);

alter table public.test_attempts enable row level security;
grant select, insert, update, delete on public.test_attempts to authenticated, service_role;
create policy "own select" on public.test_attempts for select using (user_id = auth.uid());
create policy "own insert" on public.test_attempts for insert with check (user_id = auth.uid());
create policy "own update" on public.test_attempts for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own delete" on public.test_attempts for delete using (user_id = auth.uid());
