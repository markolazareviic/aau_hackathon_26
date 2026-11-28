-- CampusRooms – Supabase schema with real login and row level security.
-- Run in Supabase: SQL Editor -> New query -> paste everything -> Run.
--
-- WARNING: this drops and recreates the app tables, so existing bookings, found items and
-- presence data are deleted. Run it once when switching to real login.
--
-- Security model
--   * Everyone (also the door screen when nobody is logged in) can READ rooms' bookings and status.
--   * Only logged-in users can write. A user can only create, cancel or check in THEIR OWN bookings.
--   * Logged-in means: a verified university email (@…aau.at or @….edu) or the anonymous demo account.
--   * Demo data (source 'seed' = sample bookings, 'demo' = the door-screen no-show demo) may be
--     changed by any logged-in user so the demo keeps working. It never belongs to a real person.
--   * The database itself refuses double bookings, changes to room/time/owner, and reopening a
--     closed booking – no matter what a client sends.
--   * No-shows of other people's bookings are released by expire_no_shows(), which runs on the
--     server (security definer) with the same rules as the app.

create extension if not exists btree_gist;

drop table if exists reservations cascade;
drop table if exists room_presence cascade;
drop table if exists found_items cascade;
drop table if exists demo_clock cascade;
drop function if exists public.is_member() cascade;
drop function if exists public.expire_no_shows() cascade;
drop function if exists public.reservations_guard() cascade;

-- ---------------------------------------------------------------- tables

create table reservations (
  id              text primary key,
  room_id         text not null,
  user_id         text not null default (auth.uid())::text,
  title           text check (char_length(title) <= 80),
  start_at        timestamptz not null,
  end_at          timestamptz not null,
  status          text not null default 'active' check (status in ('active', 'cancelled', 'no-show')),
  checked_in_at   timestamptz,
  check_in_source text check (check_in_source in ('manual', 'door', 'sensor')),
  released_at     timestamptz,
  cancelled_at    timestamptz,
  created_at      timestamptz not null default now(),
  source          text not null default 'user' check (source in ('user', 'seed', 'demo')),
  check (end_at > start_at),
  -- Two active bookings can never overlap in the same room.
  constraint reservations_no_overlap
    exclude using gist (room_id with =, tstzrange(start_at, end_at) with &&) where (status = 'active')
);
create index reservations_room_idx on reservations (room_id, start_at);
create index reservations_user_idx on reservations (user_id);

-- Live presence per room (written by the board / door screen)
create table room_presence (
  room_id    text primary key,
  present    boolean not null default false,
  since      timestamptz not null default now(),
  co2        integer,
  source     text not null default 'board',
  updated_at timestamptz not null default now()
);

create table found_items (
  id          text primary key,
  room_id     text not null,
  description text not null check (char_length(description) between 1 and 100),
  location    text check (char_length(location) <= 60),
  handed_to   text,
  reported_at timestamptz not null default now(),
  reported_by text not null default (auth.uid())::text,
  source      text not null default 'app' check (source in ('app', 'board'))
);

-- Shared demo clock (one row): door screen, phone and laptop show the same time
create table demo_clock (
  id          integer primary key default 1 check (id = 1),
  enabled     boolean not null default false,
  speed       numeric not null default 1 check (speed > 0 and speed <= 600),
  anchor_real bigint,
  anchor_sim  bigint
);
insert into demo_clock (id) values (1);

-- ---------------------------------------------------------------- who counts as a member

-- Verified university account, or the anonymous demo account.
create function public.is_member() returns boolean
language sql stable as $$
  select auth.uid() is not null and (
    coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
    or coalesce(auth.jwt() ->> 'email', '') ~* '@([a-z0-9-]+\.)*(edu|aau\.at)$'
  )
$$;

-- ---------------------------------------------------------------- booking guard

-- Only status and check-in may change on an existing booking, and closed bookings stay closed.
create function public.reservations_guard() returns trigger
language plpgsql as $$
begin
  if new.room_id <> old.room_id or new.start_at <> old.start_at or new.end_at <> old.end_at
     or new.user_id <> old.user_id or new.source <> old.source or new.created_at <> old.created_at then
    raise exception 'Room, time and owner of a booking cannot be changed.';
  end if;
  if old.status <> 'active' and new.status is distinct from old.status then
    raise exception 'This booking is already closed.';
  end if;
  if old.checked_in_at is not null and new.checked_in_at is distinct from old.checked_in_at then
    raise exception 'This booking is already checked in.';
  end if;
  return new;
end $$;

create trigger reservations_guard before update on reservations
  for each row execute function public.reservations_guard();

-- ---------------------------------------------------------------- server-side no-show release

-- Uses the shared demo clock if it is running, so a fast-forwarded demo releases rooms correctly.
-- Rules match js/services/bookingRules.js: check-in opens 10 min before start; the grace period is
-- 10 seconds (TESTING; production: 15 minutes) from start (or from creation, if booked after the start), never past the end.
create function public.expire_no_shows() returns integer
language plpgsql security definer set search_path = public as $$
declare
  sim timestamptz;
  released integer;
begin
  select case when enabled and anchor_real is not null and anchor_sim is not null
              then to_timestamp((anchor_sim + (extract(epoch from now()) * 1000 - anchor_real) * speed) / 1000.0)
              else now() end
    into sim
    from demo_clock where id = 1;
  sim := coalesce(sim, now());

  -- Presence detected by the room sensor during the check-in window counts as a check-in.
  update reservations r
     set checked_in_at = greatest(p.since, r.start_at - interval '10 minutes'),
         check_in_source = 'sensor'
    from room_presence p
   where p.room_id = r.room_id
     and p.present
     and r.status = 'active'
     and r.checked_in_at is null
     and greatest(p.since, r.start_at - interval '10 minutes')
         < least(greatest(r.start_at, r.created_at) + interval '10 seconds', r.end_at)
     and greatest(p.since, r.start_at - interval '10 minutes') <= sim;

  update reservations
     set status = 'no-show',
         released_at = least(greatest(start_at, created_at) + interval '10 seconds', end_at)
   where status = 'active'
     and checked_in_at is null
     and sim >= least(greatest(start_at, created_at) + interval '10 seconds', end_at);

  get diagnostics released = row_count;
  return released;
end $$;

revoke all on function public.expire_no_shows() from public;
grant execute on function public.expire_no_shows() to anon, authenticated;

-- ---------------------------------------------------------------- row level security

alter table reservations  enable row level security;
alter table room_presence enable row level security;
alter table found_items   enable row level security;
alter table demo_clock    enable row level security;

-- Reservations
create policy "read bookings" on reservations
  for select to anon, authenticated using (true);

create policy "book for yourself" on reservations
  for insert to authenticated
  with check (
    public.is_member()
    and source = 'user'
    and user_id = (auth.uid())::text
    and status = 'active'
    and checked_in_at is null
    and end_at - start_at <= interval '3 hours'
  );

create policy "change your own bookings" on reservations
  for update to authenticated
  using (user_id = (auth.uid())::text)
  with check (user_id = (auth.uid())::text);

create policy "create demo data" on reservations
  for insert to authenticated
  with check (
    public.is_member()
    and ((source = 'seed' and user_id = 'seed') or (source = 'demo' and user_id = 'other-student'))
  );

create policy "change demo data" on reservations
  for update to authenticated
  using (public.is_member() and source in ('seed', 'demo'))
  with check (source in ('seed', 'demo'));

create policy "replace old demo data" on reservations
  for delete to authenticated
  using (public.is_member() and source = 'seed');

-- Room presence (sensor / door screen)
create policy "read presence" on room_presence
  for select to anon, authenticated using (true);
create policy "members write presence" on room_presence
  for insert to authenticated with check (public.is_member());
create policy "members update presence" on room_presence
  for update to authenticated using (public.is_member()) with check (public.is_member());
create policy "members clear presence" on room_presence
  for delete to authenticated using (public.is_member());

-- Found items: anyone can see them, you can report as yourself and remove your own reports
create policy "read found items" on found_items
  for select to anon, authenticated using (true);
create policy "report as yourself" on found_items
  for insert to authenticated
  with check (public.is_member() and reported_by = (auth.uid())::text);
create policy "remove your own reports" on found_items
  for delete to authenticated using (reported_by = (auth.uid())::text);

-- Demo clock
create policy "read clock" on demo_clock
  for select to anon, authenticated using (true);
create policy "members set clock" on demo_clock
  for update to authenticated using (public.is_member()) with check (public.is_member());

-- ---------------------------------------------------------------- live updates

alter publication supabase_realtime add table reservations, room_presence, found_items, demo_clock;
