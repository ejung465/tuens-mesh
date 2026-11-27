# Walkway watch

Home front-door watcher for the Tapo TC82 (`front_door` in `../go2rtc.yaml`).

- Reads the camera **continuously** from go2rtc's RTSP restream
  (`rtsp://localhost:8554/front_door`), runs YOLOv8n on the newest frame
  every 0.5s.
- **Walkway / Yard** zones: alerts `Person 87%` / `Pet 74%`, with a cropped
  picture, on both channels (Mac banner + ntfy push). 2-minute cooldown per
  zone + type.
- **Parking** zone: once a car sits still for 60s, CLIP guesses the brand
  (`Tesla 72%`, or `Unknown` under 35%). The guess always shows on the live
  view; the alert (picture + push) is sent only when **Car alerts** is on in
  the dashboard header. It's **off by default**, so alerts stay about people
  and pets.
- **Arm / disarm**: when disarmed, detection keeps running for the dashboard but
  no alerts are sent or saved. The setting survives restarts (`state.json`).

## Incident clips (loop recording)

ffmpeg keeps a rolling ~30s buffer of the camera in 2-second chunks
(`clips/.buffer`, no re-encoding, ~0.5% CPU). When a Person/Pet enters a
Walkway/Yard zone while armed, an incident starts: one picture is saved, and
recording continues until nobody has been in a zone for 3s. The clip
(`clips/<same name as the picture>.mp4`) runs from ~5s before to ~3s after,
rounded out to whole 2-second chunks, so expect a few seconds extra.
Incidents longer than 10 minutes are split.

Videos are capped at `recording.max_storage_gb` (50 GB). Past that, the
oldest videos are deleted first; their pictures stay (up to
`snapshots.keep_last`, 5000). Clips play in the dashboard: click an alert.
Parking alerts are picture-only.

## Dashboard and the Tuens Mesh app

`http://localhost:8765` (this Mac only). It shows the live view with
Person / Pet / Car boxes and confidence, faint zone outlines (toggle at the
top right), the Arm switch, and recent alert pictures.

`../TuensMeshApp` is the Tuens Mesh Mac app (intro version) around the same page:
`../TuensMeshApp/build.sh` builds and installs `~/Applications/Tuens Mesh.app`.

The dashboard only answers to `localhost`, and arm/disarm requires a custom
header, so other web pages and other devices can't flip it.

## Running

Both run as LaunchAgents and start at login:

| Agent | What | Log |
|---|---|---|
| `com.jpxco.go2rtc` | camera bridge | `~/Library/Logs/go2rtc.log` |
| `com.jpxco.walkwaywatch` | `detect.py` + dashboard | `~/Library/Logs/walkway-watch.log` |

```bash
launchctl kickstart -k gui/$(id -u)/com.jpxco.walkwaywatch   # restart after config edits
```

One-off tools (stop nothing, run alongside):

```bash
.venv/bin/python detect.py --once              # print what's in zones now (+ brand guesses)
.venv/bin/python detect.py --annotate out.jpg  # same, drawn on a picture
.venv/bin/python detect.py --test-notify       # one test alert per channel
```

## One-time macOS setup

- **System Settings → Notifications → terminal-notifier → Allow** ON, or Mac
  banners silently don't appear or don't open anything when clicked.
- The project lives on an external drive, so the venv's Python
  (`/Library/Developer/CommandLineTools/.../bin/python3.9`) needs **Full Disk
  Access** for launchd to run it.

## Phone link (ntfy)

Tapping a push opens go2rtc's live view at `go2rtc.tailscale_host` (works away
from home while Tailscale is on, on both Mac and phone). go2rtc asks other
devices for a login (`api.username` / `api.password` in `../go2rtc.yaml`).
This Mac doesn't need it.

## Car brand accuracy, honestly

From this camera (side-on, ~15 m away, often at night) CLIP zero-shot can't
reliably tell brands apart: on test frames it scored real cars at 15 to 24%
with wrong top picks. Expect `Unknown` most of the time. Real accuracy would
need a license-plate/badge-close camera angle or a car-model classifier
trained on views like this one.

## Config

`config.yaml` (gitignored) — see `config.example.yaml` for every field.
Zones are traced polygons in normalized 0..1 coordinates; gaps between zones
are intentional buffers, and the public sidewalk is deliberately not zoned.
