-- Smart Campus Room Assistant – Supabase schema
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists reservations (
  id              text primary key,
  room_id         text not null,
  user_id         text not null,
  title           text,
  start_at        timestamptz not null,
  end_at          timestamptz not null,
  status          text not null default 'active' check (status in ('active','cancelled','no-show')),
  checked_in_at   timestamptz,
  check_in_source text,
  released_at     timestamptz,
  cancelled_at    timestamptz,
  created_at      timestamptz not null default now(),
  source          text not null default 'user'
);
create index if not exists reservations_room_idx on reservations (room_id, start_at);

-- Live presence per room (written by the board or the simulator)
create table if not exists room_presence (
  room_id    text primary key,
  present    boolean not null default false,
  since      timestamptz not null default now(),
  co2        integer,
  source     text not null default 'board',
  updated_at timestamptz not null default now()
);

create table if not exists found_items (
  id          text primary key,
  room_id     text not null,
  description text not null,
  location    text,
  handed_to   text,
  reported_at timestamptz not null default now(),
  reported_by text,
  source      text not null default 'app'
);

-- Shared demo clock (one row): door screen, phone and laptop show the same time
create table if not exists demo_clock (
  id          integer primary key default 1 check (id = 1),
  enabled     boolean not null default false,
  speed       numeric not null default 1,
  anchor_real bigint,
  anchor_sim  bigint
);
insert into demo_clock (id) values (1) on conflict do nothing;

-- Hackathon: anyone with the publishable key can read/write. Tighten later.
alter table reservations  enable row level security;
alter table room_presence enable row level security;
alter table found_items   enable row level security;
alter table demo_clock    enable row level security;
create policy "anon all" on reservations  for all using (true) with check (true);
create policy "anon all" on room_presence for all using (true) with check (true);
create policy "anon all" on found_items   for all using (true) with check (true);
create policy "anon all" on demo_clock    for all using (true) with check (true);

-- Live updates
alter publication supabase_realtime add table reservations, room_presence, found_items, demo_clock;
