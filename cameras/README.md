# Camera reconnect notes

Local RTSP/stream config for the physical cameras feeding this project, via
[go2rtc](https://github.com/AlexxIT/go2rtc) (binary kept at `~/go2rtc`, not in
this repo — run it with `~/go2rtc -c cameras/go2rtc.yaml`).

- **`go2rtc.yaml`** — real config with actual IPs/credentials. **Gitignored.**
- **`go2rtc.example.yaml`** — safe template, committed, no secrets.

## Two different camera families, two different auth methods

- **Tapo C210 (and similar "Camera Account" models):** has an official local
  RTSP toggle in the Tapo app (Advanced Settings → Camera Account). Stream URL:
  `rtsp://<local-user>:<local-pass>@<ip>:554/stream1`.

- **Tapo TC82 (battery/doorbell models):** **no official RTSP support at all.**
  go2rtc instead speaks TP-Link's proprietary local protocol on **TCP/8800**
  via a `tapo://` source. This only works if, on that specific camera:
  **Tapo app → Me → Tapo Lab → Third-Party Compatibility → ON.**
  Without that toggle, port 8800 stays closed and the stream times out — this
  is the #1 cause of "it was working, now it isn't."
  - Auth is the **TP-Link cloud/login password** (not a local RTSP account),
    used as `tapo://<password>@<ip>`.
  - If plain password auth fails on newer firmware, go2rtc also accepts a
    hashed form: `tapo://admin:<UPPERCASE-MD5-or-SHA256-of-password>@<ip>`.

## Getting a TC82 back online after it drops off

Camera IPs can change (DHCP), and the Third-Party Compatibility toggle can
reset after a firmware update or re-pairing. When a TC82 won't connect:

1. Confirm it's actually alive: open the Tapo app, check the device isn't
   shown "Offline" — if it is, that's a physical/Wi-Fi/battery problem on the
   camera itself, not a config problem (check battery charge, Wi-Fi range,
   power).
2. Re-check **Tapo Lab → Third-Party Compatibility** is still ON for that
   camera — this can silently revert.
3. Get its current local IP: Tapo app → the camera → Settings → Device Info,
   or check your router's DHCP client list for its TP-Link MAC.
4. Update the IP in `go2rtc.yaml` and restart go2rtc.
5. Test: `~/go2rtc -c cameras/go2rtc.yaml`, then open
   `http://localhost:1984` to see/play the stream list.

## Multiple TC82s

If you have more than one TC82 (e.g. garage/backyard/driveway), each gets its
own `tapo://` line in `go2rtc.yaml` with its own IP — the cloud password is
shared across all of them since it's the same TP-Link account.
