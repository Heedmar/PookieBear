-- Watch·Next — lock the watchlist to your two accounts.
--
-- Run this in Supabase → SQL Editor → New query, AFTER:
--   1. both accounts exist (Authentication → Users), and
--   2. the sign-in version of the site is live and you've both signed in once.
--
-- Before running, replace the two example emails below with your real ones.
-- The emails only ever live inside your Supabase project — never in this repo.

-- 1) The two accounts allowed to use the list ------------------------------
create table if not exists public.allowed_users (
  email text primary key
);
alter table public.allowed_users enable row level security;
-- No policies on purpose: the website itself can never read or change this table.

insert into public.allowed_users (email) values
  (lower('first-person@example.com')),
  (lower('second-person@example.com'))
on conflict do nothing;

create or replace function public.is_allowed_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.allowed_users
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.is_allowed_user() from public, anon;
grant execute on function public.is_allowed_user() to authenticated;

-- 2) Lock the watchlist: only those two accounts can read or change it ------
alter table public.watchlist enable row level security;

-- Remove any older "anyone can…" rules.
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'watchlist' loop
    execute format('drop policy %I on public.watchlist', p.policyname);
  end loop;
end $$;

create policy "Couple can read"   on public.watchlist for select to authenticated using (public.is_allowed_user());
create policy "Couple can add"    on public.watchlist for insert to authenticated with check (public.is_allowed_user());
create policy "Couple can edit"   on public.watchlist for update to authenticated using (public.is_allowed_user()) with check (public.is_allowed_user());
create policy "Couple can delete" on public.watchlist for delete to authenticated using (public.is_allowed_user());

revoke all on public.watchlist from anon;

-- 3) Check: you should see 4 rows, all for {authenticated} ------------------
select policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename = 'watchlist';

-- To undo (reopen the list to anyone with the link), run:
--   drop policy "Couple can read" on public.watchlist;
--   drop policy "Couple can add" on public.watchlist;
--   drop policy "Couple can edit" on public.watchlist;
--   drop policy "Couple can delete" on public.watchlist;
--   grant select, insert, update, delete on public.watchlist to anon;
--   create policy "Anyone" on public.watchlist for all to anon, authenticated using (true) with check (true);
