# UniSpaces – zero wasted study space on campus

**Smart Campus Room Assistant · campus_compile hackathon, Challenge 01 (Infineon) · Universität Klagenfurt**

Students book group study rooms – and often don't show up. The room stays "reserved" and empty while
others search for a place to study. **UniSpaces** shows every study room live on a campus map, lets
students book in a few taps, and uses a **presence sensor in the room** to free rooms nobody uses:
a reserved but empty room turns **ghosted** and can be booked by someone else right away.

| Campus map (desktop) | Booking | Phone |
|---|---|---|
| ![Campus map](docs/screenshots/readme-map.png) | ![Booking popup](docs/screenshots/readme-booking.png) | ![Phone view](docs/screenshots/readme-phone.png) |

## What it does

- **Live campus map** – every room is **Free** (green), **Reserved** (red) or **Ghosted** (purple: booked,
  but nobody showed up – free to book now). Tap a status chip to show only those rooms. Updates every second.
- **Book in three steps** – choose a room, pick a start time in the calendar and drag to set the length,
  confirm. Up to 3 h, up to 7 days ahead; several rooms at the same time are allowed, the same room twice is not.
- **The room knows if you are there** – a board with a motion sensor (PIR) and a mmWave radar (C4001)
  reports whether the room is occupied. If nobody is detected during a booking, the booking is ghosted and the
  room is freed up. Rooms with the real board carry a **Live sensor** badge on the map.
- **My bookings** – upcoming and past bookings, cancel with confirmation; opening a booking jumps to it in the calendar.
- **Email** – the booker gets an email when their booking was ghosted (Brevo).
- **Today on campus** – how many bookings were ghosted today, how much room time that gave back, and how many
  ghosted rooms are free right now.
- **Login** with a university email and a 6-digit code (Supabase Auth), or a **demo account** without email.
  Bookings sync across devices. Works on phone and desktop, light and dark mode.

## How it works

```
XIAO ESP32-S3 (Velxio simulator)        Browser (static site on Vercel)              Supabase
 PIR + C4001 radar → OCCUPIED/EMPTY  ─►  MQTT over WSS (HiveMQ, public broker)        Auth (email code, demo)
 decided on the board, published        → room status, ghosting, live map      ◄──►  Postgres + row-level security
 every change + 5 s heartbeat            → bookings, calendar, My bookings            (bookings, presence, demo clock)
                                         → /api/send-email (Vercel function) ──────►  Brevo (emails)
```

- **On the board:** sensor fusion of PIR and radar decides `OCCUPIED` / `EMPTY` / `UNKNOWN` and publishes it
  (see [`booking-integration/`](booking-integration/) for the topics, payload and client).
- **In the app:** a running booking is ghosted only when the board reports the room empty. There is no timer:
  a reserved room stays reserved unless the board says nobody is there. An offline or unsure sensor never gives a room away.
- **Database:** two active bookings can never overlap in the same room (Postgres exclusion constraint); users can
  only change their own bookings (row-level security).

### What is simulated / external (for the judges)

- The board runs in the **Velxio simulator** (XIAO ESP32-S3 + PIR + C4001). Only **Study Room 1** is connected to it;
  the other rooms have no sensor and stay reserved until the booking ends.
- **Sample bookings** are generated every day so the map is not empty; the "Today on campus" numbers include them.
- External services: **Supabase** (login + database), **HiveMQ** public MQTT broker, **Brevo** (email), **Vercel** (hosting).

## Run it locally

It is a static site – no build step.

```bash
python -m http.server 5500     # or VS Code "Live Server"
# open http://localhost:5500
```

Use **Continue with demo account** to try it without an email. The email code login needs the Supabase setup below.

### Setup (once)

1. **Supabase** – follow [`supabase/README.md`](supabase/README.md) (run `schema.sql`, enable email OTP and
   anonymous sign-ins, add your URLs). The project URL and publishable key are in [`supabase.js`](supabase.js).
2. **Email (optional)** – deploy to Vercel and set these environment variables for `api/send-email.js`:
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `BREVO_API_KEY`.
3. **Board** – the sensor topic prefix and the device → room mapping are in `LIVE_SENSORS` in [`js/config.js`](js/config.js).

## Project structure

```
index.html            app shell, navigation
js/views/             pages: login, map, my bookings, room, door screen
js/components/        floor plan, booking popup, cards, toasts
js/services/          bookings, room status, live sensor (MQTT), cloud sync, session, email alerts
js/config.js          booking rules, sensor config, feature switches
css/                  styles (base, layout, map, booking, auth, motion)
api/send-email.js     Vercel function that sends emails through Brevo
supabase/             database schema and setup guide
booking-integration/  board ↔ app integration: MQTT client, topics, monitor page
```

## Team

Built at the AAU campus_compile hackathon 2026.
