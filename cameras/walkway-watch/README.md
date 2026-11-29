# Walkway watch

Home front-door watcher for the Tapo TC82 (`front_door` in `../go2rtc.yaml`).

- Reads the camera **continuously** from go2rtc's RTSP restream
  (`rtsp://localhost:8554/front_door`), runs YOLO26s (on the Mac's graphics chip) on the newest frame
  every 0.5s.
- **Walkway / Yard** zones: alerts `Person 87%` / `Pet 74%`, with a cropped
  picture, on both channels (Mac banner + ntfy push). Alerts come **once per
  visit** per zone + type: someone lingering doesn't spam you, but stepping
  from the Yard onto the Walkway always alerts ("Person approaching the
  door"). A visit ends after 30s with nobody in any zone.
- **Walkway alerts say which way:** the title is `Walkway: Inbound` or
  `Walkway: Outbound` (see Walkway direction below).
- **Parking** zone: once a car sits still for 60s, CLIP guesses the brand
  (`Tesla 72%`, or `Unknown` under 35%). The guess always shows on the live
  view; the alert (picture + push) is sent only when **Car alerts** is on in
  the dashboard header. It's **off by default**, so alerts stay about people
  and pets.
- **Arm / disarm**: when disarmed, detection keeps running for the dashboard but
  no alerts are sent or saved. The setting survives restarts (`state.json`).

## Home / Away, priorities, High alert

Switches in the dashboard header:

| Switch | What it does |
|---|---|
| **Home / Away** | Sets push priority. Home: people `high`. Away: people `urgent`, pets `high`. On iPhone, high and urgent both arrive as Time Sensitive (allow that once for the ntfy app in Settings → Notifications). Away is the default. |
| **High alert** | A person on the Walkway wakes the Mac's screen and brings the Tuens Mesh app to the front with the live view, no click needed. Off by default. |
| **Car alerts** | Parked-car pictures + pushes. Off by default. |
| **Armed** | Master switch for every alert. |

Priorities per mode are in `alerts.priority` in `config.yaml`.

### Walkway direction (Arming)

The **Arming** card in the dashboard sidebar has two checkboxes,
**Inbound** (street → house) and **Outbound** (house → street), for both
**Armed** (the push / Mac banner) and **High alert** (the pop-open). They only
affect people on the Walkway; other zones and pets are unchanged.

- Both checked (the default): alerts once per visit when someone steps on the
  Walkway, after waiting for the direction (usually 1-2s) so the Mac banner
  and push can say **Inbound** or **Outbound**. If nothing is clear after 4s
  (standing still, or already gone), it sends anyway as "Walkway: direction
  unclear". The label is the first direction seen.
- One checked: waits until the person's feet have moved ~6% of the frame
  height that way (about a step or two, 1-2s), then alerts. "Person coming
  up the walkway" / "Person heading out to the street", with the same
  Inbound / Outbound title. Each direction alerts
  once per visit, so someone who walks up and then leaves can trigger both.
- None checked: people on the Walkway never alert for that row.

Direction comes from following the person's feet point frame to frame
(down the frame = toward the house). The clip and picture are still saved
for filtered-out walks, so the history stays complete. With several people on
the Walkway at once it follows the one nearest where it last saw someone.
Tuning is in `alerts.walkway_direction` in `config.yaml`.

Home/Away can flip automatically with two iPhone Shortcuts automations
(Leave home → away, Arrive home → home). The exact URL and header to paste
are in `phone-shortcuts.txt` (gitignored, because it contains the login).

## What a notification opens

Clicking an alert opens that alert's page: **live view and the clip side by
side** (stacked on a phone). While the person is still there it shows the
picture with "still recording", and swaps in the clip a few seconds after
they leave.

- Mac banner → `http://localhost:8765/incident/<name>`
- Phone push → `http://<tailscale_host>:8766/incident/<name>`. This phone
  view only answers Tailscale devices, needs the login in `remote:` (same as
  go2rtc's), and can only view, switch Home/Away, mark an alert right or
  false, and star it. It can't disarm, delete or change other settings.
- Optional HTTPS address with Tailscale Serve (still Tailscale devices only,
  same login): set `remote.https_name` to this Mac's `<name>.<tailnet>.ts.net`,
  run `tailscale serve --bg --https=443 http://127.0.0.1:8767` once (the
  watcher serves the phone view there, because on macOS Serve can only
  forward to localhost; the first time, it prints a link to enable Serve
  for the tailnet), then
  open `https://<name>.<tailnet>.ts.net`. The bare address opens the newest
  alert, with the live view on top. Don't use `tailscale funnel`: that
  would put the page on the public internet.

## Overlays on clips, and "was that really there?"

The dashboard's clip player and the alert page draw the same zone outlines and
boxes with confidence as the live view (**Overlays** button). After a clip is
saved the detector runs over it once more (`clips/<name>.boxes.json`); older
clips are processed the first time you open them. This second pass looks at
frames every 0.2s, so its percentages can differ a little from the alert's.
Fullscreen video shows no overlays.

Every alert can be marked **✓ really there** or **✕ false alarm**, in the
Recent alerts list, the clip player, or on the alert page (including from the
phone). Tap again to undo. Answers are stored in `feedback.json` and tallied
under "Right now". They're a record only: they don't change detection yet.

## Alert page tools

Open an alert (notification, or **All tools** in the dashboard's clip player).

| Tool | What it does |
|---|---|
| ‹ Older / Newer › | Step through alerts (arrow keys, or swipe above the player) |
| Summary line | e.g. "Inbound, 8s on walkway" |
| ⏮ ⏯ ⏭, ¼× to 2× | Frame stepping (`,` `.`) and playback speed |
| Follow zoom | Zooms in and follows the person |
| Trail | Draws where they walked, by their feet |
| Best shot | The clearest view of them, with Save picture |
| Confidence graph | Confidence and when they're visible; tap or drag to jump |
| ☆ Star | The video is never deleted to make room |
| Delete | Removes picture and video for good (two taps; Mac only; unstar first) |

The summary, trail, zoom, graph and best shot come from the second pass over
the clip. With several people, linking them frame to frame can mix them up.

## Incident clips (loop recording)

ffmpeg keeps a rolling ~30s buffer of the camera in 2-second chunks
(`clips/.buffer`, no re-encoding, ~0.5% CPU). When a Person/Pet enters a
Walkway/Yard zone while armed, an incident starts: one picture is saved, and
recording continues until nobody has been in a zone for 6s. The clip
(`clips/<same name as the picture>.mp4`) runs from ~3s before to ~6s after,
rounded out to whole 2-second chunks, so expect a few seconds extra.
Incidents longer than 10 minutes are split.

Clips are timed by the camera's own clock, not by when the video reached
the Mac. Over weak Wi-Fi the video arrives in bursts; with arrival times a
clip froze and then raced through the backlog, but on the camera's clock it
plays at an even 15 fps. Footage the Wi-Fi lost completely still shows as a
pause (the on-screen clock jumps). If the camera's audio clock ever
disagrees with its video by more than a second, the clip is saved without
sound rather than coming out with a wrong length.

Videos are capped at `recording.max_storage_gb` (15 GB). Past that, the
oldest videos are deleted first, except **starred** ones (`stars.json`) and the
newest; their pictures stay (up to `snapshots.keep_last`, 5000; starred
pictures are always kept). Starred videos count toward the 15 GB. Clips play in
the dashboard: click an alert.
Parking alerts are picture-only.

## Dashboard and the Tuens Mesh app

`http://localhost:8765` (this Mac only). It shows the live view with
Person / Pet / Car boxes and confidence, faint zone outlines (toggle at the
top right), the Arm switch, and recent alert pictures.

The live view is the camera's own video over WebRTC (all ~15 frames a second,
under 1 Mbit/s), here and on the phone's alert page. The dashboard only passes
the connection setup to go2rtc (port 8555 carries the video), so no extra login
is needed. If WebRTC can't connect it shows "Basic view", the older picture
stream, and retries a minute later.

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

Tapping a push opens the alert page above (works away from home while
Tailscale is on). Without a `remote:` login set, it falls back to go2rtc's
plain live view. go2rtc also asks other devices for a login (`api.username` /
`api.password` in `../go2rtc.yaml`). This Mac doesn't need either.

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
