-- Watch·Next — phase 2: who added what, blind ratings, swipe to match, Wrapped.
--
-- Run this in Supabase → SQL Editor → New query BEFORE pushing the app update
-- that uses it. It only ADDS things, so the version of the site that's live
-- right now keeps working after you run it. Nothing to fill in.
-- Needs lock-down.sql to have been run first (it uses is_allowed_user()).

-- 1) Your names (shown on what you add and rate; each of you sets your own in the app)
alter table public.allowed_users add column if not exists name text;

-- 2) New details on each title
alter table public.watchlist add column if not exists added_by   text;        -- email of whoever added it
alter table public.watchlist add column if not exists matched    boolean not null default false; -- you both swiped yes
alter table public.watchlist add column if not exists tmdb_id    integer;
alter table public.watchlist add column if not exists watched_on date;
alter table public.watchlist add column if not exists rated_at   timestamptz; -- bumps live updates when someone rates
alter table public.watchlist alter column added_by set default lower(auth.jwt() ->> 'email');

-- 3) Ratings: one row per person per title. Nobody can read these directly;
--    the functions below hide the other person's stars until you've both rated.
create table if not exists public.ratings (
  item_id  bigint   not null references public.watchlist(id) on delete cascade,
  email    text     not null,
  stars    smallint not null check (stars between 1 and 5),
  rated_at timestamptz not null default now(),
  primary key (item_id, email)
);
alter table public.ratings enable row level security;
revoke all on public.ratings from anon, authenticated;

-- 4) Swipes: one row per person per title. Only "you both said yes" is ever shown.
create table if not exists public.swipes (
  tmdb_id   integer not null,
  media     text    not null check (media in ('movie', 'tv')),
  email     text    not null,
  yes       boolean not null,
  swiped_at timestamptz not null default now(),
  primary key (tmdb_id, media, email)
);
alter table public.swipes enable row level security;
revoke all on public.swipes from anon, authenticated;

-- 5) Functions the app calls ------------------------------------------------

-- The two of you: email, name, and which one is the person asking.
create or replace function public.couple()
returns table (email text, name text, is_me boolean)
language sql stable security definer set search_path = public
as $$
  select a.email, a.name, a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  from public.allowed_users a
  where public.is_allowed_user()
  order by a.email;
$$;

create or replace function public.set_my_name(p_name text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_allowed_user() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.allowed_users
     set name = nullif(left(trim(p_name), 30), '')
   where email = lower(coalesce(auth.jwt() ->> 'email', ''));
end $$;

-- Every rating, with the other person's stars blanked out until you've both rated.
create or replace function public.get_ratings()
returns table (item_id bigint, email text, stars smallint)
language sql stable security definer set search_path = public
as $$
  select r.item_id, r.email,
         case when r.email = lower(coalesce(auth.jwt() ->> 'email', ''))
                or (select count(*) from public.ratings x where x.item_id = r.item_id) >= 2
              then r.stars end
  from public.ratings r
  where public.is_allowed_user();
$$;

-- Lock in your stars. Once you've both rated, the title's shared rating becomes the average.
create or replace function public.rate_item(p_item bigint, p_stars integer)
returns void
language plpgsql security definer set search_path = public
as $$
declare n integer; a numeric;
begin
  if not public.is_allowed_user() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'stars must be 1 to 5'; end if;
  insert into public.ratings (item_id, email, stars)
  values (p_item, lower(auth.jwt() ->> 'email'), p_stars)
  on conflict (item_id, email) do update set stars = excluded.stars, rated_at = now();
  select count(*), avg(stars) into n, a from public.ratings where item_id = p_item;
  update public.watchlist
     set rated_at = now(),
         rating = case when n >= 2 then round(a) else rating end
   where id = p_item;
end $$;

-- Which titles have been swiped: your own answer, and only WHETHER the other person swiped.
create or replace function public.get_swipes()
returns table (tmdb_id integer, media text, mine boolean, partner_swiped boolean)
language sql stable security definer set search_path = public
as $$
  select s.tmdb_id, s.media,
         bool_or(s.yes) filter (where s.email = lower(coalesce(auth.jwt() ->> 'email', ''))),
         bool_or(s.email <> lower(coalesce(auth.jwt() ->> 'email', '')))
  from public.swipes s
  where public.is_allowed_user()
  group by s.tmdb_id, s.media;
$$;

-- Record a swipe. If you've both said yes, the title goes into the queue and this returns true.
create or replace function public.swipe(p_tmdb integer, p_media text, p_yes boolean,
                                        p_title text, p_genre text default '', p_poster text default null)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare me text := lower(coalesce(auth.jwt() ->> 'email', ''));
        t  text := case when p_media = 'movie' then 'Movie' else 'Show' end;
begin
  if not public.is_allowed_user() then raise exception 'not allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(p_tmdb); -- both of you swiping at the same moment can't make two copies
  insert into public.swipes (tmdb_id, media, email, yes) values (p_tmdb, p_media, me, p_yes)
  on conflict (tmdb_id, media, email) do update set yes = excluded.yes, swiped_at = now();
  if not p_yes then return false; end if;
  if not exists (select 1 from public.swipes
                  where tmdb_id = p_tmdb and media = p_media and email <> me and yes) then return false; end if;
  if exists (select 1 from public.watchlist
              where (tmdb_id = p_tmdb and type = t) or lower(trim(title)) = lower(trim(p_title))) then return false; end if;
  insert into public.watchlist (title, type, genre, status, poster_url, tmdb_id, matched, added_by)
  values (p_title, t, coalesce(p_genre, ''), 'queued', p_poster, p_tmdb, true, null);
  return true;
end $$;

-- Only signed-in accounts can call these (and each one checks it's one of you two).
revoke all on function public.couple()                                            from public, anon;
revoke all on function public.set_my_name(text)                                   from public, anon;
revoke all on function public.get_ratings()                                       from public, anon;
revoke all on function public.rate_item(bigint, integer)                          from public, anon;
revoke all on function public.get_swipes()                                        from public, anon;
revoke all on function public.swipe(integer, text, boolean, text, text, text)     from public, anon;
grant execute on function public.couple()                                         to authenticated;
grant execute on function public.set_my_name(text)                                to authenticated;
grant execute on function public.get_ratings()                                    to authenticated;
grant execute on function public.rate_item(bigint, integer)                       to authenticated;
grant execute on function public.get_swipes()                                     to authenticated;
grant execute on function public.swipe(integer, text, boolean, text, text, text)  to authenticated;

-- 6) Check: you should see 2 rows (your emails; names stay empty until you set them in the app)
select email, name from public.allowed_users order by email;

-- To undo all of phase 2 (your list itself is untouched), run:
--   drop function if exists public.swipe(integer, text, boolean, text, text, text);
--   drop function if exists public.get_swipes();
--   drop function if exists public.rate_item(bigint, integer);
--   drop function if exists public.get_ratings();
--   drop function if exists public.set_my_name(text);
--   drop function if exists public.couple();
--   drop table if exists public.swipes;
--   drop table if exists public.ratings;
--   alter table public.watchlist drop column if exists added_by, drop column if exists matched,
--     drop column if exists tmdb_id, drop column if exists watched_on, drop column if exists rated_at;
--   alter table public.allowed_users drop column if exists name;
