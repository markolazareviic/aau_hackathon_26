# UniSpaces – zero wasted study space on campus

**Smart Campus Room Assistant · campus_compile hackathon, Challenge 01 (Infineon) · Universität Klagenfurt**

Students book group study rooms – and often don't show up. The room stays "reserved" and empty while
others search for a place to study. **UniSpaces** shows every study room live on a campus map, lets
students book in a few taps, and uses a **presence sensor in the room** to free rooms nobody uses:
a reserved but empty room turns **ghosted** and can be booked by someone else right away.

| Campus map (desktop) | Booking | Phone |
|---|---|---|
| ![Campus map](docs/screenshots/readme-map.png) | ![Booking popup](docs/screenshots/readme-booking.png) | ![Phone view](docs/screenshots/readme-phone.png) |

## Try it yourself

You need two browser tabs: the **web app** and the **room sensor** in the Velxio simulator.

### 1. Open the web app
- Live: **https://aauhackathon26.vercel.app/**
- Or run it locally from the repo folder:
  ```
  python -m http.server 5500
  ```
  then open http://localhost:5500. Everything works locally except the emails, which need the Vercel deployment.
- Click **Continue with demo account**. No email is needed.

### 2. Start the room sensor (Velxio)
1. Open **https://velxio.dev/editor/**. If a "Start a new project" dialog appears, click **Cancel**.
2. **File → Import project** → choose [`velxio/room-occupancy.vlx`](velxio/room-occupancy.vlx).
3. Click **Run (▶)**. The first build takes about 1–2 minutes. After about 5 s the board reports **EMPTY**.
4. While it runs:
   - click the **C4001 radar** → toggle **Target present** (someone is in the room)
   - click the **PIR** → **Simulate motion** (someone walks through the door)

In the app, **Study Room 1 (Z.0.01)** carries a **Live sensor** badge and follows the board. More details:
[`velxio/README.md`](velxio/README.md).

### 3. Demo shortcuts (desktop keyboard, on any page of the app)

| Shortcut | What it does |
|---|---|
| `Shift + Alt + R` | Reserve **every room** (demo bookings, 2 h). The board is put on hold so it can't ghost anything yet |
| `Shift + Alt + G` | **Ghost Study Room 1 now**, as if the board had reported it empty |
| `Shift + Alt + C` | Clear the demo bookings and lift the hold (back to normal) |

The same actions also work in the browser console: `uniDemo.reserveAll()`, `uniDemo.ghost()`, `uniDemo.clear()`.

### 4. The scenario in 2 minutes
1. **The problem:** press `Shift + Alt + R`. Every room on the map is red (reserved), and there's nowhere to study.
2. **The board sees an empty room:** in Velxio, click the PIR → **Simulate motion**, then untick **Target present**.
   (Or press `Shift + Alt + G` to skip the simulator.)
3. **Study Room 1 turns purple (Ghosted):** it's booked, but nobody is there, so it's free to use.
4. **Book it in one tap:** the room is yours. The original booker gets an email.
5. **Reset:** press `Shift + Alt + C`.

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

- The board runs in the **Velxio simulator** (XIAO ESP32-S3 + PIR + C4001), project file [`velxio/room-occupancy.vlx`](velxio/room-occupancy.vlx). Only **Study Room 1** is connected to it;
  the other rooms have no sensor and stay reserved until the booking ends.
- **Sample bookings** are generated every day so the map is not empty; the "Today on campus" numbers include them.
- External services: **Supabase** (login + database), **HiveMQ** public MQTT broker, **Brevo** (email), **Vercel** (hosting).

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
velxio/               room sensor: Velxio project (room-occupancy.vlx) + how to run it
```

## Team

- Adi Karakaš
- Patrik Vrtoch
- Marko Lazarević
