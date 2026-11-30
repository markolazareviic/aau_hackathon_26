# Room sensor – Velxio simulation

The room sensor is a **Seeed XIAO ESP32-S3 Sense** with a **PIR motion sensor** at the door and a
**DFRobot C4001 24 GHz mmWave radar** in the room. It runs in the free [Velxio](https://velxio.dev) browser
simulator. The board decides whether the room is **OCCUPIED**, **EMPTY** or **UNKNOWN**. It sends that
decision over Wi-Fi (MQTT) to the UniSpaces web app.

`room-occupancy.vlx` contains everything: the board, both sensors, all 7 wires, the libraries
(`DFRobot_C4001`, `PubSubClient`) and the full firmware.

## Run it

1. Open **https://velxio.dev/editor/**. If a "Start a new project" dialog appears, click **Cancel**.
2. **File → Import project** → choose `velxio/room-occupancy.vlx` from this repo.
3. Click **Run (▶)**. The first build takes about **1–2 minutes**.
4. The Serial Monitor should show:
   ```
   {"type":"log",...,"msg":"room occupancy node starting"}
   {"type":"log",...,"msg":"C4001 mmWave sensor found at 0x2A, presence mode"}
   {"type":"log",...,"msg":"mqtt connected to broker.hivemq.com"}
   ```
5. About 5 s later the room is **EMPTY** (`"state":"EMPTY"`).

> On the free plan, ESP32 runs are time-limited. If the simulation stops, press **Run** again.

## Control the sensors (while it runs)

- **Radar:** click the C4001 → toggle **Target present** (someone is in the room, even sitting still).
- **PIR:** click the PIR → **Simulate motion** (someone walks through the door).

| Do this | What happens |
|---|---|
| Nothing | **EMPTY** after about 5 s (boot scan) |
| **Simulate motion**, then tick **Target present** | **OCCUPIED** after about 1 s (someone walked in) |
| **Simulate motion**, then untick **Target present** | **EMPTY** after about 5 s (someone walked out) |
| Tick or untick **Target present** without the PIR | Changes only after **30 s**, so a person sitting still isn't missed and a false target is ignored |
| **Simulate motion** only, room empty | Stays **EMPTY**: the PIR alone never overrides the radar |
| Press **Stop** | The broker marks the board **offline**. The app keeps the room **Reserved** and never gives it away |

In the web app, **Study Room 1 (Z.0.01)** shows a **Live sensor** badge and follows these states. To see the
raw messages, open [`../booking-integration/monitor.html`](../booking-integration/monitor.html) in a browser.

## How the board decides

- **PIR at the door** says *when* something may have changed. Motion starts a 15 s **quick scan**, with
  the radar read every 250 ms.
- **Radar** says *what* the state is. It also sees people who sit still.
- A change needs the radar to agree without a break: **about 1 s / 5 s** during a quick scan, **30 s**
  otherwise.
- **EMPTY** is never declared while the PIR still sees motion.
- A broken or missing radar gives **UNKNOWN**, never EMPTY, so a sensor fault never frees a room.

## What it sends

The board publishes one JSON message on every change, plus a 5 s heartbeat. It goes to
`velxio-occ-8z0q91ri/devices/xiao-esp32s3-room-01/occupancy` (retained) on `broker.hivemq.com`:

```json
{"type":"occupancy","device_id":"xiao-esp32s3-room-01","event":"state_change",
 "occupancy":{"state":"EMPTY","reason":"pir_confirmed_exit","confidence":"high",
              "sensor_fault":false,"degraded":false}}
```

Topics and the browser client are described in
[`../booking-integration/INTEGRATION.md`](../booking-integration/INTEGRATION.md).

## Wiring (already done in the `.vlx`)

| Part | Pin | XIAO pin |
|---|---|---|
| PIR | VCC / OUT / GND | 5V / **D0** (GPIO1) / GND |
| C4001 (I2C, address 0x2A) | VCC / SDA / SCL / GND | 3V3 / **D4** (GPIO5) / **D5** (GPIO6) / GND |

## Demo vs. real hardware

- **Public broker:** anyone who knows the topic can read or publish to it. A real deployment needs a private
  broker with authentication.
- **Confirmation times:** the 30 s are shortened for the demo. In a real room 5–10 minutes is more realistic.
- **PIR warm-up:** a real PIR needs about 30 s to settle after power-up.
- **Radar mode switch:** on real hardware, set the C4001's DIP switch to **I2C**.
