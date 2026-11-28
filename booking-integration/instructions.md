# Connecting the Velxio room sensor to the booking platform (Vercel)

## How it fits together

```
Velxio (XIAO ESP32S3 + PIR + C4001)
   │  Wi-Fi "Velxio-GUEST" → internet
   │  MQTT publish, retained, every state change + 5 s heartbeat
   ▼
MQTT broker  (demo: broker.hivemq.com, public)
   ▲
   │  MQTT over secure WebSocket  wss://broker.hivemq.com:8884/mqtt
   │
Booking site on Vercel (static HTML/CSS/JS, runs in each visitor's browser)
   occupancy-client.js → room sensor state → isGhosted(booking, sensor)
```

- Your Vercel deployment needs **no server code, no environment variables and no new
  Vercel services**. The browser talks straight to the broker.
- Vercel serverless functions can't hold an MQTT subscription open, so the subscription
  lives in the page.
- Every visitor subscribes to the same retained topic, so every visitor sees the same
  room state and gets the same "ghosted" result.

## What travels over the wire

| Topic | Retained | Content |
|---|---|---|
| `velxio-occ-8z0q91ri/devices/xiao-esp32s3-room-01/occupancy` | yes | the full JSON snapshot (same as the Serial Monitor line) |
| `velxio-occ-8z0q91ri/devices/xiao-esp32s3-room-01/status` | yes | `online`, or `offline` (the broker publishes this automatically if the device drops) |
| `velxio-occ-8z0q91ri/devices/xiao-esp32s3-room-01/log` | no | diagnostic JSON lines |

The fields the booking site uses:

```json
{ "type":"occupancy", "device_id":"xiao-esp32s3-room-01", "event":"heartbeat",
  "timestamp_ms":913420,
  "occupancy": { "state":"EMPTY", "since_ms":883400, "sensor_fault":false, "degraded":false } }
```

`state` is `OCCUPIED`, `EMPTY` or `UNKNOWN`. The timestamps count milliseconds since the
board booted. The client converts them to wall-clock time using the moment each message
arrives.

The prefix `velxio-occ-8z0q91ri` and the device id are set in
`firmware/room_occupancy/config.h` (`MQTT_TOPIC_PREFIX`, `DEVICE_ID`).

## Steps on the Vercel side

### 1. Add the client file

Copy `booking-integration/occupancy-client.js` into your site, for example to
`/js/occupancy-client.js`. It has no dependencies. It loads mqtt.js 5.10.1 from unpkg
when it starts.

### 2. Connect it to your room overview

Your page needs a `<script type="module">` (or change your main script to a module):

```html
<script type="module">
  import { connectOccupancy, isGhosted } from "/js/occupancy-client.js";

  const occupancy = connectOccupancy({
    topicPrefix: "velxio-occ-8z0q91ri",
    // sensor DEVICE_ID  ->  the room id your booking system uses
    devices: { "xiao-esp32s3-room-01": "room-101" },
    graceMs: 10 * 60 * 1000,    // no ghosting in the first 10 min of a booking
    emptyForMs: 5 * 60 * 1000,  // room must have been EMPTY for 5 min
    onChange: () => renderRooms(),   // your existing render function
  });

  // Inside your existing render code, where a room's status is decided:
  function statusFor(room, now = Date.now()) {
    const booking = currentBookingFor(room.id, now); // your code: { start, end } or null
    if (!booking) return "free";
    const sensor = occupancy.room(room.id);          // null for rooms without a sensor
    if (isGhosted(booking, sensor, now, occupancy.options)) return "ghosted"; // show as bookable
    return "reserved";
  }
</script>
```

`onChange` runs whenever a message arrives, and also once a second, so a room switches to
"ghosted" on time even when no new message arrives. Rooms without a sensor return
`null` and simply stay "reserved".

### 3. Style and handle the "ghosted" state

- Add a CSS class for ghosted rooms, for example a purple badge saying "Booked – no-show,
  available".
- When someone books a ghosted room, use your existing booking flow. The new booking
  should replace or end the ghosted one in your booking data.
- **Where bookings are stored matters.** If they are only in `localStorage`, a booking
  made on a ghosted room is visible only in that browser, while the ghosted state itself
  is visible to everyone. For several users to book the same rooms you need a shared
  store, such as a Vercel serverless function plus a database (Vercel Marketplace:
  Upstash Redis, Neon, Supabase). That is part of the booking platform, not this sensor
  link.

### 4. Content Security Policy (only if you have one)

If your `vercel.json` (or a `<meta http-equiv="Content-Security-Policy">`) sets a CSP,
allow the broker and the library:

```json
{
  "headers": [{
    "source": "/(.*)",
    "headers": [{ "key": "Content-Security-Policy",
      "value": "default-src 'self'; script-src 'self' https://unpkg.com; connect-src 'self' wss://broker.hivemq.com:8884; style-src 'self' 'unsafe-inline'" }]
  }]
}
```

Merge this with your existing policy. Don't paste it over your policy. To avoid unpkg,
download `mqtt.min.js` (5.10.1) into your site and change `MQTT_JS_URL` in
`occupancy-client.js`.

### 5. Deploy and test

1. Deploy as usual (`git push` or `vercel deploy`).
2. Open `velxio/room-occupancy.vlx` in Velxio and press **Run**. The Serial Monitor
   should show `wifi connected` and `mqtt connected to broker.hivemq.com`.
3. On your site, give room-101 a booking that started more than `graceMs` ago. For a
   quick test, set `graceMs: 0, emptyForMs: 0`.
4. In Velxio, click the C4001 and untick **Target present**. About 30 s later the sensor
   reports EMPTY, and the room switches to **ghosted** on your site.
5. Tick **Target present** again. The sensor reports OCCUPIED and the room goes back to
   **reserved**.
6. Press **Stop** in Velxio. The broker marks the sensor `offline`; in testing this took
   8 s. The room goes back to **reserved**: a dead sensor never gives a room away. If
   the connection dies without a clean close, the 15 s staleness check catches it.

I ran steps 2–6 against `monitor.html` on 2026-11-28 (see "Verification done" in the
main README). Your own site has not been tested.

`booking-integration/monitor.html` is a standalone test page that shows exactly what the
site receives. Serve the folder locally, or deploy it next to your site, and open it.

## The ghosting rule (in `isGhosted`)

A booked room is shown as ghosted only when **all** of these hold:

1. A booking covers the current time, and `graceMs` has passed since it started.
2. The sensor sent a **live** message within the last 15 s, and its status is not
   `offline`. A cached (retained) message alone is not enough.
3. The sensor state is `EMPTY` (never `UNKNOWN`), and has been for `emptyForMs`.

The firmware itself declares EMPTY only after 30 s of continuous, valid "no presence"
readings (`ABSENCE_TIMEOUT_MS`). Invalid readings never lead to EMPTY. For a real room,
raise `ABSENCE_TIMEOUT_MS` to 5–10 min and keep `graceMs` at around 10–15 min.

## Before this goes beyond a demo

- **Public broker = public data.** Anyone who guesses the topic can read it, or publish
  fake states. That's fine for a demo with a random prefix and no personal data. For real
  use, switch to a private broker (for example the HiveMQ Cloud free tier) with two
  users:
  - a device user that can only publish to `.../devices/#`;
  - a web user that can only subscribe.

  The web user's password sits in your page source, so read-only rights are essential.
  Change `MQTT_HOST`/`MQTT_PORT` in `config.h`, pass `brokerUrl`, `username` and
  `password` to `connectOccupancy`, and update the CSP.
- **Velxio caveat:** Velxio's compiler blanks password literals in sketches. This is
  intended for Wi-Fi passwords, but it may also blank an MQTT password. Test this before
  relying on an authenticated broker inside Velxio. Real hardware is not affected.
- **TLS on the device:** the device uses plain MQTT on port 1883. Real hardware on a
  private broker should use TLS on port 8883 (`WiFiClientSecure`).
- **Run time:** Velxio's free plan caps ESP32 run time, so a live demo runs for a limited
  time.
- **Alternative if the server must decide:** if ghosting must be recorded on the server,
  for example for an audit trail or to automatically release the booking in the
  database, use an HTTP route instead of MQTT:
  - the firmware POSTs to a Vercel API route, `/api/occupancy`;
  - the route stores the state in Upstash Redis;
  - the page polls the route.

  A Vercel function can't stay subscribed to MQTT.
