-- TESTING: shorten the no-show grace period to 10 seconds on the server.
-- Run in Supabase -> SQL Editor. Only replaces the expire_no_shows() function; no data is touched.
-- Must match BOOKING_RULES.noShowGraceSeconds in js/config.js.
-- To go back to production, run it again with '15 minutes' instead of '10 seconds'.

create or replace function public.expire_no_shows() returns integer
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
