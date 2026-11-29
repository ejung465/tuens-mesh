#!/usr/bin/env python3
"""
Walkway watch — home front-door security watcher.

Reads the front_door camera continuously (go2rtc RTSP restream), runs YOLO a
few times a second, and assigns each detection to a named zone:

  presence zones (walkway, yard): people by their feet point -> "Person 87%"
  parking zone: cars by box center; once a car has sat still for N seconds,
                guess the brand with CLIP zero-shot -> "Tesla 72%" / "Unknown"

When ARMED, alerts go to every enabled channel (Mac banner, ntfy push) with a
picture, once per visit per zone + type, at a priority set by Home / Away.
Clicking one opens that alert's page: live view + the incident clip (on the
phone via a login-protected, Tailscale-only view). High alert brings the Mac
app to the front when someone comes up the walkway. Walkway people can be filtered
by direction (inbound / outbound) for pushes and High alert. When DISARMED, detection
keeps running for the dashboard but nothing is sent. Settings live in the
dashboard (http://localhost:8765) / the "Tuens Mesh" Mac app.

Usage:
    python detect.py                     # watcher + dashboard (what launchd runs)
    python detect.py --once              # one pass: print zone hits (+ brand guesses), exit
    python detect.py --annotate out.jpg  # one pass, draw zones + detections to an image, exit
    python detect.py --test-notify       # one test notification per channel, exit
"""
from __future__ import annotations

import argparse
import base64
import hmac
import ipaddress
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")

import cv2  # noqa: E402
import numpy as np  # noqa: E402
import requests  # noqa: E402
# Import now, on the main thread: the first detection and the brand classifier's
# warm-up otherwise import it at the same moment, which sometimes crashes startup.
import torchvision  # noqa: E402,F401
import yaml  # noqa: E402
from ultralytics import YOLO  # noqa: E402

HERE = Path(__file__).resolve().parent
STATE_FILE = HERE / "state.json"  # persisted armed/disarmed (gitignored)
WEB_DIR = HERE / "web"


# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------


def get_lan_ip() -> str:
    """Best-effort LAN-facing IP of this Mac (UDP connect sends no packets)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"
    finally:
        s.close()


def load_config(path: Path) -> dict:
    with open(path) as f:
        cfg = yaml.safe_load(f)
    g = cfg.get("go2rtc", {})
    if not g.get("base_url") or not g.get("stream"):
        sys.exit(f"[config] {path} is missing go2rtc.base_url / go2rtc.stream.")
    base = g["base_url"].rstrip("/")
    parsed = urlsplit(g["base_url"])
    cfg["_snapshot_url"] = f"{base}/api/frame.jpeg?src={g['stream']}"
    cfg["_rtsp_url"] = g.get("rtsp_url") or f"rtsp://{parsed.hostname}:8554/{g['stream']}"

    dash = cfg.setdefault("dashboard", {})
    dash.setdefault("port", 8765)
    # The Mac banner opens the dashboard on this Mac.
    cfg["_view_url"] = f"http://localhost:{dash['port']}/"

    # ntfy fires on a phone, so its click-through can't use "localhost" (the
    # phone would resolve that to itself). Prefer Tailscale (works anywhere),
    # else this Mac's home LAN IP (home Wi-Fi only). The dashboard is
    # localhost-only (it can disarm the system), so the phone gets go2rtc's
    # plain live view.
    host = g.get("tailscale_host") or get_lan_ip()
    remote_host = f"{host}:{parsed.port}" if parsed.port else host
    cfg["_remote_view_url"] = f"{parsed.scheme}://{remote_host}/stream.html?src={g['stream']}"

    # Phone view: a password-protected, view-only copy of the incident page,
    # reachable only over Tailscale. Without it, pushes open go2rtc's live view.
    rem = cfg.setdefault("remote", {})
    rem.setdefault("port", 8766)
    cfg["_remote_base"] = None
    if rem.get("enabled", True) and g.get("tailscale_host"):
        if not rem.get("username") or not rem.get("password") or "CHANGE_ME" in str(rem.get("password")):
            log("[config] remote.username / remote.password not set: phone pushes open go2rtc's live view only")
        else:
            cfg["_remote_base"] = f"http://{g['tailscale_host']}:{rem['port']}"
    # Tailscale Serve publishes 127.0.0.1:serve_port as https://<https_name>
    cfg["_https_name"] = str(rem.get("https_name") or "").strip().rstrip(".") if cfg["_remote_base"] else ""
    rem.setdefault("serve_port", 8767)

    alerts = cfg.setdefault("alerts", {})
    alerts.setdefault("new_visit_after_seconds", 30)
    pri = alerts.setdefault("priority", {})
    pri.setdefault("home", {"Person": "high", "Pet": "default", "Vehicle": "low"})
    pri.setdefault("away", {"Person": "urgent", "Pet": "high", "Vehicle": "default"})
    wd = alerts.setdefault("walkway_direction", {})
    wd.setdefault("min_move", 0.06)  # feet must move this much (fraction of frame height) to count
    wd.setdefault("lost_after_seconds", 3)  # track continues across short dropouts
    wd.setdefault("max_wait_seconds", 4)  # hold a walkway alert this long for Inbound/Outbound

    if "ntfy" in cfg.get("notify", {}).get("channels", []):
        topic = cfg["notify"].get("ntfy", {}).get("topic", "")
        if not topic or "CHANGE_ME" in topic:
            sys.exit(
                f"[config] {path} has 'ntfy' enabled but no real topic set. "
                "Fill in notify.ntfy.topic, or remove 'ntfy' from notify.channels."
            )

    det = cfg.get("detection", {})
    if det.get("device") == "mps":
        import torch  # already loaded by ultralytics

        if not torch.backends.mps.is_available():
            log("[config] detection.device is mps but this Mac can't use it: running on the processor")
            det["device"] = "cpu"

    zones = cfg.get("zones") or []
    if not zones:
        sys.exit(f"[config] {path} has no zones defined.")
    for z in zones:
        if z.get("type") not in ("presence", "parking"):
            sys.exit(f"[config] zone {z.get('name')!r} has unknown type {z.get('type')!r}")
    return cfg


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def log(msg: str) -> None:
    print(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] {msg}", flush=True)


def fetch_frame(snapshot_url: str, timeout: float = 20.0) -> np.ndarray | None:
    """One-off snapshot via go2rtc (used by --once / --annotate / --test-notify)."""
    try:
        resp = requests.get(snapshot_url, timeout=timeout)
        resp.raise_for_status()
        if not resp.content:
            raise ValueError("empty response")
        return cv2.imdecode(np.frombuffer(resp.content, dtype=np.uint8), cv2.IMREAD_COLOR)
    except Exception as e:
        log(f"frame fetch failed: {e}")
        return None


def restart_go2rtc() -> None:
    subprocess.run(["launchctl", "kickstart", "-k", f"gui/{os.getuid()}/com.jpxco.go2rtc"], check=False)


def point_in_polygon(x: float, y: float, polygon: list[list[float]]) -> bool:
    """Ray-casting test; polygon and point share normalized 0..1 coords."""
    inside = False
    j = len(polygon) - 1
    for i in range(len(polygon)):
        xi, yi = polygon[i]
        xj, yj = polygon[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def iou(a: tuple, b: tuple) -> float:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


class FeedbackStore:
    """The owner's "was that really there?" answers, per alert (feedback.json)."""

    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        try:
            self.items: dict = dict(json.loads(path.read_text()))
        except (OSError, ValueError, TypeError):
            self.items = {}

    def get(self, stem: str) -> bool | None:
        with self.lock:
            return self.items.get(stem, {}).get("correct")

    def set(self, stem: str, correct: bool | None) -> None:
        with self.lock:
            if correct is None:
                self.items.pop(stem, None)
            else:
                self.items[stem] = {"correct": correct, "at": time.strftime("%Y-%m-%d %H:%M:%S")}
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.items, indent=1))
            tmp.replace(self.path)
        log(f"feedback {stem}: " + {True: "correct", False: "FALSE ALARM", None: "cleared"}[correct])

    def counts(self) -> dict:
        with self.lock:
            right = sum(1 for v in self.items.values() if v.get("correct"))
            return {"right": right, "wrong": len(self.items) - right}


# Files that belong to a saved video (all removed together with it).
CLIP_FILES = (".mp4", ".json", ".boxes.json", ".best.jpg")


class StarStore:
    """Starred alerts (stars.json): their video is never looped out."""

    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        try:
            self.items: set = set(json.loads(path.read_text()))
        except (OSError, ValueError, TypeError):
            self.items = set()

    def has(self, stem: str) -> bool:
        with self.lock:
            return stem in self.items

    def set(self, stem: str, on: bool) -> None:
        with self.lock:
            (self.items.add if on else self.items.discard)(stem)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(sorted(self.items), indent=1))
            tmp.replace(self.path)
        log(f"{'starred' if on else 'unstarred'} {stem}")


class SnapshotStore:
    """Keeps the last N alert snapshots on disk, pruning older ones."""

    NAME = re.compile(r"^\d{8}-\d{6}_[a-z0-9_.-]+\.jpg$")

    def __init__(self, save_dir: Path, keep_last: int):
        self.dir = save_dir
        self.keep_last = keep_last
        self.dir.mkdir(parents=True, exist_ok=True)

        self.clips_dir: Path | None = None  # set when incident recording is on
        self.feedback: FeedbackStore | None = None
        self.stars: StarStore | None = None

    def save(self, jpeg_bytes: bytes, label: str) -> Path:
        path = self.dir / f"{time.strftime('%Y%m%d-%H%M%S')}_{label}.jpg"
        path.write_bytes(jpeg_bytes)
        files = sorted(self.dir.glob("*.jpg"), key=lambda p: p.stat().st_mtime)
        for p in files[: max(0, len(files) - self.keep_last)]:
            if not (self.stars and self.stars.has(p.stem)):
                self.delete(p.stem)
        return path

    def delete(self, stem: str) -> None:
        """Remove an alert: picture, video and everything derived from it."""
        (self.dir / f"{stem}.jpg").unlink(missing_ok=True)
        if self.clips_dir:  # a clip never outlives its picture
            for ext in CLIP_FILES:
                (self.clips_dir / (stem + ext)).unlink(missing_ok=True)
        if self.feedback and self.feedback.get(stem) is not None:
            self.feedback.set(stem, None)

    def stems(self) -> list[str]:
        return sorted(p.stem for p in self.dir.glob("*.jpg") if self.NAME.match(p.name))

    def neighbors(self, stem: str) -> dict:
        all_stems = self.stems()
        older = [x for x in all_stems if x < stem]
        newer = [x for x in all_stems if x > stem]
        return {"older": older[-1] if older else None, "newer": newer[0] if newer else None}

    def describe(self, p: Path, recording_stems: set[str] = frozenset()) -> dict:
        stamp, _, rest = p.stem.partition("_")
        when = time.strptime(stamp, "%Y%m%d-%H%M%S")
        item = {"file": p.name, "stem": p.stem, "time": time.strftime("%Y-%m-%d %H:%M:%S", when),
                "what": rest.replace("_", " ").replace("-", " ").title(), "clip": None,
                "feedback": self.feedback.get(p.stem) if self.feedback else None,
                "starred": bool(self.stars and self.stars.has(p.stem))}
        if self.clips_dir:
            clip, meta = self.clips_dir / (p.stem + ".mp4"), self.clips_dir / (p.stem + ".json")
            if clip.is_file():
                item["clip"] = clip.name
                try:
                    item["duration"] = json.loads(meta.read_text())["duration"]
                except (OSError, ValueError, KeyError):
                    pass
            elif p.stem in recording_stems:
                item["recording"] = True
        return item

    def recent(self, n: int = 30, recording_stems: set[str] = frozenset(), starred_only: bool = False) -> list[dict]:
        files = sorted((p for p in self.dir.glob("*.jpg") if self.NAME.match(p.name)
                        and (not starred_only or (self.stars and self.stars.has(p.stem)))), reverse=True)[:n]
        return [self.describe(p, recording_stems) for p in files]

    def find(self, stem: str, recording_stems: set[str] = frozenset()) -> dict | None:
        p = self.dir / f"{stem}.jpg"
        if not self.NAME.match(p.name) or not p.is_file():
            return None
        return self.describe(p, recording_stems)


# ---------------------------------------------------------------------------
# Live frames (continuous RTSP read in a background thread)
# ---------------------------------------------------------------------------


class FrameGrabber(threading.Thread):
    """Keeps the newest camera frame in memory. Reconnects on drop-outs and
    restarts go2rtc if the camera stays unreachable (it can wedge)."""

    def __init__(self, url: str):
        super().__init__(daemon=True, name="grabber")
        self.url = url
        self.lock = threading.Lock()
        self.frame: np.ndarray | None = None
        self.seq = 0
        self.last_frame_at = 0.0
        self.stop = threading.Event()

    def latest(self) -> tuple[np.ndarray | None, int]:
        with self.lock:
            return self.frame, self.seq

    @property
    def online(self) -> bool:
        return time.monotonic() - self.last_frame_at < 10

    def run(self) -> None:
        while not self.stop.is_set():  # never let an unexpected error kill the camera feed
            try:
                self._run()
            except Exception as e:
                log(f"grabber error: {e!r}, restarting it")
                time.sleep(3)

    def _run(self) -> None:
        failed_connects = 0
        while not self.stop.is_set():
            cap = cv2.VideoCapture(self.url, cv2.CAP_FFMPEG)
            if not cap.isOpened():
                failed_connects += 1
                log(f"stream open failed ({failed_connects})")
            else:
                log("stream connected")
                misses = 0
                while not self.stop.is_set():
                    ok, frame = cap.read()
                    if not ok:
                        misses += 1
                        if misses > 50:
                            break
                        time.sleep(0.1)
                        continue
                    misses, failed_connects = 0, 0
                    with self.lock:
                        self.frame, self.seq = frame, self.seq + 1
                    self.last_frame_at = time.monotonic()
                log("stream dropped")
                failed_connects += 1
            cap.release()
            if failed_connects >= 3:
                log("camera unreachable 3 times in a row, restarting go2rtc")
                restart_go2rtc()
                failed_connects = 0
                time.sleep(8)
            else:
                time.sleep(3)


# ---------------------------------------------------------------------------
# Incident clips: rolling 2-second chunks -> one clip per incident
# ---------------------------------------------------------------------------

SEGMENT_SECONDS = 2  # the camera sends a keyframe every ~2s; chunks can't be shorter


def chunk_time(p: Path) -> float:
    st = p.stat()
    return getattr(st, "st_birthtime", st.st_mtime)


class SegmentRecorder(threading.Thread):
    """ffmpeg copies the camera stream (no re-encoding, ~0.5% CPU) into
    2-second .ts chunks in a buffer folder. Old chunks are pruned unless an
    incident still needs them."""

    def __init__(self, url: str, buf_dir: Path):
        super().__init__(daemon=True, name="segments")
        self.url = url
        self.dir = buf_dir
        self.dir.mkdir(parents=True, exist_ok=True)
        self.stop = threading.Event()
        self.proc: subprocess.Popen | None = None

    def run(self) -> None:
        if shutil.which("ffmpeg") is None:
            log("[clips] ffmpeg not found on PATH, incident clips disabled")
            return
        while not self.stop.is_set():
            # Numbered, not named by the second: after a Wi-Fi stall several
            # chunks can arrive within one second and would overwrite each other.
            session = time.strftime("%Y%m%d-%H%M%S")
            self.proc = subprocess.Popen(
                # The camera's own timestamps, not arrival time: over weak Wi-Fi
                # the video arrives in bursts, and arrival-time stamps made clips
                # freeze and then race. If the audio clock disagrees with the
                # video (once the cause of "59:00" clips), make_clip() handles it.
                ["ffmpeg", "-nostdin", "-loglevel", "fatal", "-rtsp_transport", "tcp", "-i", self.url,
                 "-map", "0:v", "-map", "0:a?", "-c:v", "copy", "-c:a", "aac", "-b:a", "64k",
                 "-f", "segment", "-segment_time", str(SEGMENT_SECONDS),
                 str(self.dir / f"seg_{session}_%05d.ts")],
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            self.proc.wait()
            if not self.stop.is_set():
                log("[clips] recorder stopped, restarting in 3s")
                self.stop.wait(3)

    def shutdown(self) -> None:
        self.stop.set()
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()

    def segments(self) -> list[tuple[float, Path]]:
        """(wall-clock time the chunk was started, path), oldest first."""
        out = []
        for p in self.dir.glob("seg_*.ts"):
            try:
                out.append((chunk_time(p), p))
            except OSError:
                pass  # pruned meanwhile
        return sorted(out)

    def prune(self, keep_after: float) -> None:
        segs = self.segments()
        for start, p in segs[:-2]:  # never touch the chunk being written
            if start < keep_after:
                p.unlink(missing_ok=True)


def chunk_starts(path: Path) -> tuple[float | None, float | None]:
    """First video and audio timestamp of a chunk."""
    try:
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,start_time",
                            "-of", "csv=p=0", str(path)], capture_output=True, text=True, timeout=30)
        starts = {}
        for line in r.stdout.split():
            kind, _, t = line.partition(",")
            if kind in ("video", "audio") and t not in ("", "N/A"):
                starts.setdefault(kind, float(t))
        return starts.get("video"), starts.get("audio")
    except (ValueError, subprocess.SubprocessError):
        return None, None


def make_clip(chunks: list[Path], out: Path) -> str | None:
    """Joins 2s chunks into one mp4 on the camera's clock. Returns an error, or None.

    Chunks from one recorder run carry one continuous clock, so they're joined
    byte for byte (MPEG-TS allows it) and keep the camera's frame spacing. A
    reconnect restarts the clock: each run is joined on its own, then the runs
    back to back. Audio is kept only if its clock agrees with the video's."""
    runs: list[list[Path]] = []
    audio_ok, prev = True, None
    for c in chunks:
        v, a = chunk_starts(c)
        if v is None:
            continue
        if prev is None or v <= prev or v - prev > 60:
            runs.append([])
        runs[-1].append(c)
        prev = v
        if a is not None and abs(a - v) > 1.0:
            audio_ok = False
    if not runs:
        return "no readable video in the chunks"
    maps = ["-map", "0:v"] + (["-map", "0:a?"] if audio_ok else [])
    if not audio_ok:
        log(f"[clips] {out.name}: camera audio clock is off, saving video only")

    def join(run: list[Path], dest: Path, extra: list[str]) -> str | None:
        r = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y",
                            "-i", "concat:" + "|".join(str(c) for c in run), *maps, "-c", "copy", *extra, str(dest)],
                           capture_output=True, timeout=300)
        return None if r.returncode == 0 else r.stderr.decode()[-300:]

    if len(runs) == 1:
        return join(runs[0], out, ["-movflags", "+faststart"])
    parts = [out.resolve().with_name(f".{out.stem}.{i}.ts") for i in range(len(runs))]
    listing = out.with_name(f".{out.stem}.txt")
    try:
        for run, part in zip(runs, parts):
            err = join(run, part, [])
            if err:
                return err
        listing.write_text("".join(f"file '{part}'\n" for part in parts))
        r = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0",
                            "-i", str(listing), "-c", "copy", "-movflags", "+faststart", str(out)],
                           capture_output=True, timeout=300)
        return None if r.returncode == 0 else r.stderr.decode()[-300:]
    finally:
        listing.unlink(missing_ok=True)
        for part in parts:
            part.unlink(missing_ok=True)


def probe_duration(path: Path) -> int | None:
    try:
        probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                "-of", "csv=p=0", str(path)], capture_output=True, text=True, timeout=30)
        return round(float(probe.stdout.strip()))
    except (ValueError, subprocess.SubprocessError):
        return None


@dataclass
class Incident:
    stem: str  # same name as its snapshot, so the dashboard can pair them
    what: str
    start: float  # wall clock
    last_seen: float
    end: float = 0.0


class IncidentRecorder:
    """An incident starts when a Person/Pet is in a zone and lasts until none
    has been seen for post_seconds. Its clip covers pre_seconds before the
    start through the end. Clips are capped at max_storage_gb in total; the
    oldest videos go first, their snapshots stay."""

    def __init__(self, rcfg: dict, clips_dir: Path, segs: SegmentRecorder):
        self.pre = float(rcfg.get("pre_seconds", 3))
        self.post = float(rcfg.get("post_seconds", 6))
        self.max_len = float(rcfg.get("max_clip_seconds", 600))
        self.max_bytes = float(rcfg.get("max_storage_gb", 15)) * 1024 ** 3
        self.stars: StarStore | None = None
        self.dir = clips_dir
        self.dir.mkdir(parents=True, exist_ok=True)
        self.segs = segs
        self.active: Incident | None = None
        self.annotator: ClipAnnotator | None = None
        self.pending: list[Incident] = []
        self.building: list[Incident] = []  # their chunks must outlive the ffmpeg run
        self.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="clips")

    def start(self, stem: str, what: str, now: float) -> None:
        self.active = Incident(stem, what, now, now)
        log(f"[clips] recording incident {stem}")

    def tick(self, seen: bool, now: float) -> bool:
        """Call every detection pass. Returns True while an incident is open."""
        inc = self.active
        if inc:
            if seen:
                inc.last_seen = now
            if now - inc.last_seen > self.post or now - inc.start > self.max_len:
                inc.end = min(now, inc.last_seen + self.post)
                self.pending.append(inc)
                self.active = None
        # Finalize once the chunk containing the end has been closed by ffmpeg
        # (a newer chunk exists), or give up waiting after 30s.
        segs = self.segs.segments()
        newest = segs[-1][0] if segs else 0.0
        for p in list(self.pending):
            if newest > p.end or now - p.end > 30:
                self.pending.remove(p)
                wanted = [path for i, (s, path) in enumerate(segs)
                          if s <= p.end and (segs[i + 1][0] if i + 1 < len(segs) else now) > p.start - self.pre]
                if newest > p.end:  # drop the still-open chunk
                    wanted = [w for w in wanted if w != segs[-1][1]]
                self.building.append(p)
                self.worker.submit(self._build, p, wanted)
        oldest_needed = min([i.start - self.pre - 2 * SEGMENT_SECONDS for i in [self.active, *self.pending, *self.building] if i]
                            + [now - 30])
        self.segs.prune(oldest_needed)
        return self.active is not None

    def _build(self, inc: Incident, chunks: list[Path]) -> None:
        try:
            chunks = [c for c in chunks if c.is_file()]
            if not chunks:
                log(f"[clips] no video for {inc.stem} (recorder was down)")
                return
            out = self.dir / f"{inc.stem}.mp4"
            err = make_clip(chunks, out)
            if err:
                log(f"[clips] building {out.name} failed: {err}")
                return
            expected = chunk_time(chunks[-1]) - chunk_time(chunks[0]) + SEGMENT_SECONDS
            duration = probe_duration(out)
            if duration is None or duration > expected * 2 + 10:
                log(f"[clips] {out.name} came out {duration}s for ~{expected:.0f}s of recording")
                duration = round(expected)
            (self.dir / f"{inc.stem}.json").write_text(json.dumps(
                {"duration": duration, "start": inc.start, "end": inc.end, "what": inc.what}))
            log(f"[clips] saved {out.name} (~{duration}s, {out.stat().st_size / 1e6:.1f} MB)")
            if self.annotator:
                self.annotator.submit(inc.stem)
            self._enforce_cap()
        except Exception as e:
            log(f"[clips] error building clip: {e!r}")
        finally:
            self.building.remove(inc)

    def _enforce_cap(self) -> None:
        clips = sorted(self.dir.glob("*.mp4"), key=lambda p: p.name)  # names start with the date
        total = sum(p.stat().st_size for p in clips)
        # Oldest first. Starred videos and the newest one are never removed.
        for old in clips[:-1]:
            if total <= self.max_bytes:
                break
            if self.stars and self.stars.has(old.stem):
                continue
            total -= old.stat().st_size
            for ext in CLIP_FILES:
                (self.dir / (old.stem + ext)).unlink(missing_ok=True)
            log(f"[clips] storage cap reached, deleted oldest video {old.name} (picture kept)")

    def usage(self) -> dict:
        used = sum(p.stat().st_size for p in self.dir.glob("*.mp4"))
        starred = sum(p.stat().st_size for p in self.dir.glob("*.mp4") if self.stars and self.stars.has(p.stem))
        return {"used_gb": round(used / 1024 ** 3, 2), "cap_gb": round(self.max_bytes / 1024 ** 3, 1),
                "starred_gb": round(starred / 1024 ** 3, 2)}


# ---------------------------------------------------------------------------
# Detection + zone assignment
# ---------------------------------------------------------------------------


@dataclass
class Detection:
    category: str  # "Person" / "Pet" / "Vehicle"
    conf: float
    box: tuple  # pixel x1,y1,x2,y2
    zone: dict | None = None


# The live loop and the clip second pass run on different threads; PyTorch can
# crash if both drive the Mac's graphics chip at once, so they take turns.
MODEL_LOCK = threading.Lock()


def detect(model: YOLO, frame: np.ndarray, cfg: dict) -> list[Detection]:
    det_cfg = cfg["detection"]
    class_to_cat = {c: cat for cat, classes in det_cfg["categories"].items() for c in classes}
    for c in det_cfg.get("vehicle_classes", []):
        class_to_cat[c] = "Vehicle"
    min_car_w = cfg.get("parking", {}).get("min_box_width_fraction", 0.0)

    h, w = frame.shape[:2]
    with MODEL_LOCK:
        result = model.predict(frame, verbose=False, conf=det_cfg["confidence"], device=det_cfg.get("device"))[0]
    out = []
    for box in result.boxes:
        cat = class_to_cat.get(model.names[int(box.cls[0])])
        if cat is None:
            continue
        x1, y1, x2, y2 = (float(v) for v in box.xyxy[0])
        # People/pets: feet point (where they meet the ground the zones were
        # drawn on). Vehicles: box center, because the parking zone was drawn
        # around car bodies; feet would catch cars parked across the street.
        if cat == "Vehicle":
            fx, fy = (x1 + x2) / 2 / w, (y1 + y2) / 2 / h
        else:
            fx, fy = (x1 + x2) / 2 / w, y2 / h
        zone = None
        for z in cfg["zones"]:
            if (z["type"] == "parking") != (cat == "Vehicle"):
                continue
            # far-away cars across the street are small; never count those as parked here
            if z["type"] == "parking" and (x2 - x1) / w < min_car_w:
                continue
            # optional per-zone floor, for spots with false alarms (swaying grass)
            if float(box.conf[0]) < z.get("min_confidence", 0.0):
                continue
            if point_in_polygon(fx, fy, z["polygon"]):
                zone = z
                break
        out.append(Detection(cat, float(box.conf[0]), (x1, y1, x2, y2), zone))
    return out


class WalkwayTrack:
    """Follows the person on the Walkway by their feet point to tell which way
    they're going. The walkway runs from the street (top of the frame) to the
    house (bottom, under the camera), so feet moving down the frame = inbound,
    up = outbound. Reports a direction each time the feet move min_move from
    the farthest point seen since the last report, so a turn-around (walk up,
    ring the bell, leave) gives inbound and then outbound."""

    def __init__(self, min_move: float, lost_after: float):
        self.min_move, self.lost_after = min_move, lost_after
        self.pos: tuple | None = None
        self.last_seen = -1e18
        self.ys: list[float] = []
        self.lo = self.hi = 0.0

    def update(self, feet: list[tuple[float, float]], now: float) -> str | None:
        if not feet:
            return None
        if self.pos is None or now - self.last_seen > self.lost_after:
            self.pos, self.ys = None, []
        # Several people: follow the one nearest where we last saw someone.
        p = feet[0] if self.pos is None else min(
            feet, key=lambda f: (f[0] - self.pos[0]) ** 2 + (f[1] - self.pos[1]) ** 2)
        new_track = self.pos is None
        self.pos, self.last_seen = p, now
        self.ys = (self.ys + [p[1]])[-3:]
        y = sorted(self.ys)[len(self.ys) // 2]  # median of the last 3: box jitter isn't movement
        if new_track:
            self.lo = self.hi = y
            return None
        self.lo, self.hi = min(self.lo, y), max(self.hi, y)
        if y - self.lo >= self.min_move:
            self.lo = self.hi = y
            return "inbound"
        if self.hi - y >= self.min_move:
            self.lo = self.hi = y
            return "outbound"
        return None


def det_public(d: Detection, w: int, h: int) -> dict:
    """A detection as the web pages draw it (box as 0..1 of the frame)."""
    return {"category": d.category, "conf": round(d.conf, 3),
            "box": [round(d.box[0] / w, 4), round(d.box[1] / h, 4), round(d.box[2] / w, 4), round(d.box[3] / h, 4)],
            "zone": d.zone["label"] if d.zone else None}


def link_tracks(frames: list[dict], max_jump: float = 0.15, max_gap: float = 1.5) -> None:
    """Give each person/pet detection an "id" that carries from one sampled
    frame to the next (nearest feet), for the trail and follow-zoom."""
    live: dict[int, tuple] = {}  # id -> (category, x, y, t)
    next_id = 0
    for f in frames:
        subjects = [d for d in f["d"] if d["category"] != "Vehicle"]
        feet = [((d["box"][0] + d["box"][2]) / 2, d["box"][3]) for d in subjects]
        pairs = []
        for i, d in enumerate(subjects):
            for tid, (cat, x, y, t) in live.items():
                dist = ((feet[i][0] - x) ** 2 + (feet[i][1] - y) ** 2) ** 0.5
                if cat == d["category"] and f["t"] - t <= max_gap and dist <= max_jump:
                    pairs.append((dist, i, tid))
        used: set = set()
        for _, i, tid in sorted(pairs):
            if "id" not in subjects[i] and tid not in used:
                subjects[i]["id"] = tid
                used.add(tid)
        for i, d in enumerate(subjects):
            if "id" not in d:
                d["id"], next_id = next_id, next_id + 1
            live[d["id"]] = (d["category"], feet[i][0], feet[i][1], f["t"])


def summarize_clip(frames: list[dict], step: float, min_move: float) -> dict:
    """The "Inbound, 8s on walkway" line, plus which tracks were in a zone."""
    zoned: dict[int, int] = {}  # id -> samples spent in a zone
    for f in frames:
        for d in f["d"]:
            if d.get("id") is not None and d["zone"]:
                zoned[d["id"]] = zoned.get(d["id"], 0) + 1
    category = "Person" if any(d["category"] == "Person" and d["zone"] for f in frames for d in f["d"]) else "Pet"
    seconds, people = {}, 0
    for label in ("Walkway", "Yard"):
        hits = sum(1 for f in frames if any(d["category"] == category and d["zone"] == label for d in f["d"]))
        if hits:
            seconds[label] = max(1, round(hits * step))
    walkers: dict[int, WalkwayTrack] = {}
    directions: list[str] = []
    for f in frames:
        people = max(people, sum(1 for d in f["d"] if d["category"] == "Person" and d["zone"]))
        for d in f["d"]:
            if d["category"] == category and d["zone"] == "Walkway":
                walker = walkers.setdefault(d["id"], WalkwayTrack(min_move, 3.0))
                way = walker.update([((d["box"][0] + d["box"][2]) / 2, d["box"][3])], f["t"])
                if way and (not directions or directions[-1] != way):
                    directions.append(way)
    if not seconds:
        text = "A second look found no person or pet in a zone"
    else:
        parts = []
        if "Walkway" in seconds:
            way = ", then ".join(directions[:3])
            parts.append((way.capitalize() + ", " if way else "") + f"{seconds['Walkway']}s on walkway")
        if "Yard" in seconds:
            parts.append(f"{seconds['Yard']}s in yard")
        who = f"{people} people" if people > 1 else "Pet" if category == "Pet" else ""
        text = " · ".join(([who] if who else []) + parts)
    primary = max(zoned, key=zoned.get) if zoned else None
    return {"summary": text, "zoned_ids": sorted(zoned), "primary": primary}


def shot_score(frame: np.ndarray, d: Detection) -> tuple[float, np.ndarray]:
    """How good a picture of the subject this is (sure, big, sharp, not cut off), and the crop."""
    h, w = frame.shape[:2]
    x1, y1, x2, y2 = d.box
    pad_x, pad_y = (x2 - x1) * 0.2, (y2 - y1) * 0.12
    crop = frame[max(0, int(y1 - pad_y)):min(h, int(y2 + pad_y)), max(0, int(x1 - pad_x)):min(w, int(x2 + pad_x))]
    gray = cv2.cvtColor(cv2.resize(crop, (max(1, crop.shape[1] * 240 // max(1, crop.shape[0])), 240)),
                        cv2.COLOR_BGR2GRAY)
    sharp = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    cut = x1 <= 2 or y1 <= 2 or x2 >= w - 2 or y2 >= h - 2
    return d.conf * min((y2 - y1) / h, 0.6) * (sharp / (sharp + 60)) * (0.5 if cut else 1.0), crop


class ClipAnnotator:
    """Runs the detector over a saved clip and writes <stem>.boxes.json, so the
    pages can draw boxes and confidence in step with the video."""

    STEP, MAX_SAMPLES = 0.2, 600
    VERSION = '{"v": 2,'  # older files are redone when opened

    def __init__(self, cfg: dict, clips_dir: Path):
        self.cfg, self.dir = cfg, clips_dir
        self.model: YOLO | None = None  # own copy: a YOLO model isn't safe to share between threads
        self.lock = threading.Lock()
        self.queued: set[str] = set()
        self.failed: set[str] = set()
        self.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="boxes")

    def path(self, stem: str) -> Path:
        return self.dir / f"{stem}.boxes.json"

    def best_path(self, stem: str) -> Path:
        return self.dir / f"{stem}.best.jpg"

    def ready(self, stem: str) -> bool:
        try:
            with open(self.path(stem)) as f:
                return f.read(len(self.VERSION)) == self.VERSION
        except OSError:
            return False

    def submit(self, stem: str) -> None:
        with self.lock:
            if stem in self.queued or stem in self.failed or self.ready(stem):
                return
            self.queued.add(stem)
        self.worker.submit(self._run, stem)

    def _run(self, stem: str) -> None:
        try:
            if self.model is None:
                self.model = YOLO(self.cfg["detection"]["model"])
            clip = str(self.dir / f"{stem}.mp4")
            probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                    "packet=pts_time", "-of", "csv=p=0", clip],
                                   capture_output=True, text=True, timeout=60)
            # Real frame times (the stream has no B-frames, so packet order = frame order).
            times = [float(v) for v in (line.split(",")[0] for line in probe.stdout.split()) if v != "N/A"]
            if not times:
                raise ValueError("no video frames")
            step = max(self.STEP, (times[-1] - times[0]) / self.MAX_SAMPLES)
            cap = cv2.VideoCapture(clip)
            frames, i, due = [], 0, times[0]
            best_rank, best = None, None  # (in a zone, is a person, score), (crop, time)
            while cap.grab():
                t = times[min(i, len(times) - 1)]
                i += 1
                if t < due:
                    continue
                ok, frame = cap.retrieve()
                if not ok:
                    continue
                due = t + step - 0.001
                h, w = frame.shape[:2]
                dets = detect(self.model, frame, self.cfg)
                for d in dets:
                    if d.category != "Vehicle":
                        score, crop = shot_score(frame, d)
                        rank = (d.zone is not None, d.category == "Person", score)
                        if best_rank is None or rank > best_rank:
                            best_rank, best = rank, (crop.copy(), round(t, 3))
                frames.append({"t": round(t, 3), "d": [det_public(d, w, h) for d in dets]})
            cap.release()
            link_tracks(frames)
            min_move = float(self.cfg["alerts"]["walkway_direction"]["min_move"])
            out = {"v": 2, "step": step, **summarize_clip(frames, step, min_move),
                   "best": best[1] if best else None, "pts": [round(v, 3) for v in times], "frames": frames}
            if not (self.dir / f"{stem}.mp4").is_file():
                return  # deleted while we were working
            if best:
                self.best_path(stem).write_bytes(to_jpeg(best[0], 92))
            tmp = self.path(stem).with_suffix(".tmp")
            tmp.write_text(json.dumps(out))
            tmp.replace(self.path(stem))
        except Exception as e:
            log(f"[boxes] {stem}: {e!r}")
            with self.lock:
                self.failed.add(stem)
        finally:
            with self.lock:
                self.queued.discard(stem)


# ---------------------------------------------------------------------------
# Parking: track stationary cars and identify brand
# ---------------------------------------------------------------------------

PROMPTS = [
    "a photo of a {} car.",
    "a {} parked on a street.",
    "a side view of a {} vehicle.",
    "a {} sedan or SUV.",
    "a blurry photo of a {}.",
]


class BrandClassifier:
    """CLIP zero-shot over car brands, averaging several prompt phrasings."""

    def __init__(self, model_name: str, brands: list[str]):
        import torch
        from transformers import CLIPModel, CLIPProcessor

        self.torch = torch
        self.brands = brands
        self.model = CLIPModel.from_pretrained(model_name).eval()
        self.processor = CLIPProcessor.from_pretrained(model_name)
        with torch.no_grad():
            feats = []
            for b in brands:
                t = self.processor(text=[p.format(b) for p in PROMPTS], return_tensors="pt", padding=True)
                f = self.model.get_text_features(**t)
                f = (f / f.norm(dim=-1, keepdim=True)).mean(0)
                feats.append(f / f.norm())
            self.text_feats = torch.stack(feats)

    def rank(self, crop_bgr: np.ndarray) -> list[tuple[str, float]]:
        rgb = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2RGB)
        with self.torch.no_grad():
            img = self.processor(images=rgb, return_tensors="pt")
            f = self.model.get_image_features(**img)
            f = f / f.norm(dim=-1, keepdim=True)
            probs = (100.0 * f @ self.text_feats.T).softmax(dim=-1)[0]
        order = probs.argsort(descending=True).tolist()
        return [(self.brands[i], float(probs[i])) for i in order]


@dataclass
class CarTrack:
    box: tuple
    anchor: tuple  # box center when this "stationary period" began
    since: float  # when the car became stationary at the anchor
    last_seen: float
    id: int = 0
    first_seen: float = 0.0
    status: str = "arriving"  # arriving -> identifying -> identified
    brand: str = ""
    brand_conf: float = 0.0
    top3: list = field(default_factory=list)


class ParkingWatcher:
    def __init__(self, pcfg: dict):
        self.cfg = pcfg
        self.tracks: list[CarTrack] = []
        self._clf: BrandClassifier | None = None
        self._clf_lock = threading.Lock()
        self._next_id = 1

    def classifier(self) -> BrandClassifier:
        with self._clf_lock:
            if self._clf is None:
                log(f"loading brand classifier {self.cfg['clip_model']} ...")
                self._clf = BrandClassifier(self.cfg["clip_model"], self.cfg["brands"])
                log("brand classifier ready")
            return self._clf

    def ranked(self, frame: np.ndarray, box: tuple) -> list[tuple[str, float]]:
        h, w = frame.shape[:2]
        x1, y1, x2, y2 = box
        pad_x, pad_y = (x2 - x1) * 0.05, (y2 - y1) * 0.05
        crop = frame[
            max(0, int(y1 - pad_y)) : min(h, int(y2 + pad_y)),
            max(0, int(x1 - pad_x)) : min(w, int(x2 + pad_x)),
        ]
        return self.classifier().rank(crop)

    def identify(self, frame: np.ndarray, box: tuple) -> tuple[str, float, list]:
        ranked = self.ranked(frame, box)
        brand, conf = ranked[0]
        if conf < self.cfg["brand_min_confidence"]:
            brand = "Unknown"
        return brand, conf, ranked[:3]

    def update(self, frame: np.ndarray, cars: list[Detection], now: float) -> list[CarTrack]:
        """Match this frame's cars to tracks. Returns tracks that just crossed
        the stationary threshold (caller identifies them)."""
        drift_px = self.cfg["max_drift_fraction"] * frame.shape[1]
        unmatched = list(cars)
        for t in self.tracks:
            best = max(unmatched, key=lambda d: iou(t.box, d.box), default=None)
            if best is None or iou(t.box, best.box) < 0.3:
                continue
            unmatched.remove(best)
            t.box, t.last_seen = best.box, now
            cx, cy = (best.box[0] + best.box[2]) / 2, (best.box[1] + best.box[3]) / 2
            if abs(cx - t.anchor[0]) > drift_px or abs(cy - t.anchor[1]) > drift_px:
                t.anchor, t.since, t.status, t.brand = (cx, cy), now, "arriving", ""  # still moving
        for d in unmatched:
            cx, cy = (d.box[0] + d.box[2]) / 2, (d.box[1] + d.box[3]) / 2
            self.tracks.append(CarTrack(d.box, (cx, cy), now, now, id=self._next_id, first_seen=now))
            self._next_id += 1
        self.tracks = [t for t in self.tracks if now - t.last_seen <= self.cfg["forget_after_seconds"]]

        ready = []
        for t in self.tracks:
            if t.status == "arriving" and t.last_seen == now and now - t.since >= self.cfg["stationary_seconds"]:
                t.status = "identifying"
                ready.append(t)
        return ready

    def track_for(self, box: tuple) -> CarTrack | None:
        return next((t for t in self.tracks if t.box == box), None)


# ---------------------------------------------------------------------------
# Notification channels
# ---------------------------------------------------------------------------

_TN_CHECKED = False


def send_mac_notification(
    mac_cfg: dict, title: str, subtitle: str, message: str, view_url: str, image: Path | None = None
) -> None:
    """Small Notification Center banner; clicking it opens view_url.
    Requires System Settings → Notifications → terminal-notifier → Allow ON."""
    global _TN_CHECKED
    if not _TN_CHECKED:
        _TN_CHECKED = True
        if shutil.which("terminal-notifier") is None:
            log("[mac] terminal-notifier not found on PATH (brew install terminal-notifier)")
    picture = ["-contentImage", str(image)] if image else []
    try:
        subprocess.run(
            [
                "terminal-notifier",
                "-title", title,
                "-subtitle", subtitle,
                "-message", message,
                "-execute", f"/usr/bin/open '{view_url}'",
                "-sound", mac_cfg.get("sound", "Glass"),
                *picture,
            ],
            timeout=10,
            check=False,
        )
        log(f"[mac] notified: {title} / {subtitle} -> {message!r}")
    except Exception as e:
        log(f"[mac] notification failed: {e}")


def _header_safe(s: str) -> str:
    """HTTP headers are latin-1 only; replace anything outside that range."""
    return s.encode("latin-1", errors="replace").decode("latin-1")


NTFY_PRIORITIES = ("min", "low", "default", "high", "urgent")


def send_ntfy_notification(
    ntfy_cfg: dict, title: str, message: str, tag: str, view_url: str, jpeg_bytes: bytes,
    priority: str = "default",
) -> None:
    url = f"{ntfy_cfg['server'].rstrip('/')}/{ntfy_cfg['topic']}"
    headers = {
        "Title": _header_safe(title),
        "Message": _header_safe(message),
        "Tags": tag,
        "Filename": "snapshot.jpg",
        "Click": view_url,
        "Priority": priority if priority in NTFY_PRIORITIES else "default",
    }
    try:
        r = requests.post(url, data=jpeg_bytes, headers=headers, timeout=20)
        if r.ok:
            log(f"[ntfy] accepted by server: {title} -> {message!r}")
            return
        # e.g. attachment quota used up: still deliver the alert, without the picture
        log(f"[ntfy] rejected with picture: HTTP {r.status_code} {r.text[:200]}")
        headers.pop("Filename")
        headers.pop("Message")
        r = requests.post(url, data=message.encode(), headers=headers, timeout=20)
        log(f"[ntfy] text-only retry: HTTP {r.status_code}")
    except Exception as e:
        log(f"[ntfy] notification failed: {e}")


TAGS = {"Person": "bust_in_silhouette", "Pet": "dog", "Vehicle": "red_car"}
WALK = ("Walkway", "Person")
WALK_SUBTITLE = {"inbound": "Person coming up the walkway", "outbound": "Person heading out to the street"}


def walkway_text(direction: str | None, from_yard: bool = False) -> tuple[str, str]:
    """Title and subtitle of a walkway person alert. Plain ASCII: the title
    travels to ntfy in an HTTP header."""
    title = f"Walkway: {direction.capitalize()}" if direction else "Walkway: direction unclear"
    if from_yard and direction != "outbound":
        return title, "Person approaching the door"
    return title, WALK_SUBTITLE.get(direction, "Person on the walkway")

# On the internal disk so the notification app can read it (project is on a USB drive).
ALERT_IMAGE_DIR = Path.home() / "Library" / "Caches" / "walkway-watch"


def alert_image_file(jpeg_bytes: bytes) -> Path | None:
    try:
        ALERT_IMAGE_DIR.mkdir(parents=True, exist_ok=True)
        for old in sorted(ALERT_IMAGE_DIR.glob("*.jpg"))[:-20]:
            old.unlink(missing_ok=True)
        path = ALERT_IMAGE_DIR / f"{time.time_ns()}.jpg"
        path.write_bytes(jpeg_bytes)
        return path
    except OSError as e:
        log(f"could not write alert image: {e}")
        return None


def crop_to_subject(img: np.ndarray, box: tuple, max_width: int = 1280) -> np.ndarray:
    """Zoom in on the detection, keeping some surroundings for context."""
    h, w = img.shape[:2]
    x1, y1, x2, y2 = box
    ch = min(h, max((y2 - y1) * 1.8, 480))
    cw = min(w, max((x2 - x1) * 1.8, ch * 4 / 3))
    left = int(min(max((x1 + x2) / 2 - cw / 2, 0), w - cw))
    top = int(min(max((y1 + y2) / 2 - ch / 2, 0), h - ch))
    out = img[top : top + int(ch), left : left + int(cw)]
    if out.shape[1] > max_width:
        scale = max_width / out.shape[1]
        out = cv2.resize(out, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    return out


def notify_all(cfg: dict, title: str, subtitle: str, message: str, tag: str, jpeg_bytes: bytes,
               stem: str | None = None, priority: str = "default") -> None:
    """stem: the alert's saved picture / clip name. Clicking opens its incident
    page (live view + that clip) on the Mac, and over Tailscale on the phone."""
    notify_cfg = cfg["notify"]
    mac_url = f"{cfg['_view_url']}incident/{stem}" if stem else cfg["_view_url"]
    phone_url = (f"{cfg['_remote_base']}/incident/{stem}" if stem and cfg.get("_remote_base")
                 else cfg["_remote_view_url"])
    for channel in notify_cfg.get("channels", []):
        if channel == "mac":
            send_mac_notification(notify_cfg["mac"], title, subtitle, message, mac_url, alert_image_file(jpeg_bytes))
        elif channel == "ntfy":
            send_ntfy_notification(notify_cfg["ntfy"], title, f"{subtitle} - {message}", tag, phone_url,
                                   jpeg_bytes, priority)
        else:
            log(f"unknown notify channel {channel!r}, skipping")


APP_NAME = "Tuens Mesh"


def pop_open_app() -> None:
    """High alert: wake the display and bring the Tuens Mesh app (live view) to the front."""
    try:
        subprocess.Popen(["caffeinate", "-u", "-t", "20"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        r = subprocess.run(["open", "-a", APP_NAME], capture_output=True, timeout=10)
        log("[high alert] opened the app" if r.returncode == 0
            else f"[high alert] could not open the app: {r.stderr.decode()[:200]}")
    except Exception as e:
        log(f"[high alert] failed: {e}")


# ---------------------------------------------------------------------------
# Drawing (alert pictures + --annotate)
# ---------------------------------------------------------------------------

ZONE_COLORS = {"Walkway": (0, 0, 255), "Yard": (0, 200, 0), "Parking": (255, 160, 0)}


def draw(frame: np.ndarray, cfg: dict, dets: list[Detection], highlight: tuple | None = None,
         labels: dict | None = None) -> np.ndarray:
    img = frame.copy()
    h, w = img.shape[:2]
    for z in cfg["zones"]:
        pts = np.array([[int(x * w), int(y * h)] for x, y in z["polygon"]], np.int32)
        cv2.polylines(img, [pts], True, ZONE_COLORS.get(z["label"], (200, 200, 200)), 3)
    for d in dets:
        color = (0, 255, 255) if d.box == highlight else (255, 255, 255)
        x1, y1, x2, y2 = (int(v) for v in d.box)
        cv2.rectangle(img, (x1, y1), (x2, y2), color, 3)
        text = (labels or {}).get(d.box) or f"{d.category} {d.conf:.0%}"
        where = d.zone["label"] if d.zone else "no zone"
        cv2.putText(img, f"{text} [{where}]", (x1, max(20, y1 - 8)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2, cv2.LINE_AA)
    return img


def to_jpeg(img: np.ndarray, quality: int = 85) -> bytes:
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return buf.tobytes() if ok else b""


# ---------------------------------------------------------------------------
# Shared state between the watcher and the dashboard
# ---------------------------------------------------------------------------


class SystemState:
    MODES = ("home", "away")
    DIRECTIONS = ("inbound", "outbound")
    # Walkway direction filters: which ways a walking person triggers the push
    # (walkway_armed) and the High alert pop-open (walkway_high).
    DIRECTION_FILTERS = ("walkway_armed", "walkway_high")

    def __init__(self, default_armed: bool):
        self.lock = threading.Lock()
        self.armed = default_armed
        # Parked-car alerts are off by default so phone pushes stay about people/pets.
        self.car_alerts = False
        # High alert: a person in the Walkway pops the Tuens Mesh app open on this Mac.
        self.high_alert = False
        # Home / away sets how loud alerts are. Away (the louder one) until told otherwise.
        self.mode = "away"
        self.walkway_armed = {d: True for d in self.DIRECTIONS}
        self.walkway_high = {d: True for d in self.DIRECTIONS}
        try:
            saved = json.loads(STATE_FILE.read_text())
            self.armed = bool(saved.get("armed", self.armed))
            self.car_alerts = bool(saved.get("car_alerts", self.car_alerts))
            self.high_alert = bool(saved.get("high_alert", self.high_alert))
            if saved.get("mode") in self.MODES:
                self.mode = saved["mode"]
            for name in self.DIRECTION_FILTERS:
                if self.valid_directions(saved.get(name)):
                    setattr(self, name, dict(saved[name]))
        except (OSError, ValueError, AttributeError):
            pass
        self.snapshot: dict = {"detections": [], "frame": [0, 0], "updated": 0}

    @classmethod
    def valid_directions(cls, value) -> bool:
        return (isinstance(value, dict) and set(value) == set(cls.DIRECTIONS)
                and all(isinstance(v, bool) for v in value.values()))

    def _save(self) -> None:
        STATE_FILE.write_text(json.dumps(self.public()))

    def public(self) -> dict:
        return {"armed": self.armed, "car_alerts": self.car_alerts,
                "high_alert": self.high_alert, "mode": self.mode,
                "walkway_armed": dict(self.walkway_armed), "walkway_high": dict(self.walkway_high)}

    def directions_setter(self, name: str):
        def set_directions(value: dict) -> None:
            with self.lock:
                setattr(self, name, dict(value))
                self._save()
            on = [d for d in self.DIRECTIONS if value[d]] or ["none"]
            log(f"{name} directions: {', '.join(on)}")
        return set_directions

    def set_high_alert(self, on: bool) -> None:
        with self.lock:
            self.high_alert = on
            self._save()
        log(f"high alert {'ON' if on else 'OFF'}")

    def set_mode(self, mode: str) -> None:
        if mode not in self.MODES:
            raise ValueError(mode)
        with self.lock:
            self.mode = mode
            self._save()
        log(f"mode {mode.upper()}")

    def set_armed(self, armed: bool) -> None:
        with self.lock:
            self.armed = armed
            self._save()
        log(f"system {'ARMED' if armed else 'DISARMED'}")

    def set_car_alerts(self, on: bool) -> None:
        with self.lock:
            self.car_alerts = on
            self._save()
        log(f"car alerts {'ON' if on else 'OFF'}")


# ---------------------------------------------------------------------------
# Dashboard HTTP server (localhost only)
# ---------------------------------------------------------------------------


CLIP_NAME = re.compile(r"^\d{8}-\d{6}_[a-z0-9_.-]+\.mp4$")


STEM_NAME = re.compile(r"^\d{8}-\d{6}_[a-z0-9_.-]+$")
TAILNET = ipaddress.ip_network("100.64.0.0/10")  # Tailscale's address range


def make_handler(cfg: dict, state: SystemState, grabber: FrameGrabber, store: SnapshotStore,
                 incidents: IncidentRecorder | None, remote: bool = False, via_serve: bool = False):
    """remote=False: the full dashboard on localhost.
    remote=True: the phone's view over Tailscale — password required, only the
    incident page / live view / pictures / clips and the home-away switch. It
    can't disarm the system, change alert settings or delete anything. It can
    answer the "was that really there?" question and star a video.
    via_serve=True: the same phone view on localhost, for Tailscale Serve to
    publish as https://<name>.ts.net (the Mac's Tailscale can only forward to
    localhost). Same password; requests arrive from 127.0.0.1."""
    if remote:
        rem = cfg["remote"]
        if via_serve:
            name = cfg["_https_name"]
            allowed_hosts = {name, f"{name}:443"}
        else:
            allowed_hosts = {f"{cfg['go2rtc']['tailscale_host']}:{rem['port']}"}
        expected_auth = "Basic " + base64.b64encode(f"{rem['username']}:{rem['password']}".encode()).decode()
    else:
        port = cfg["dashboard"]["port"]
        allowed_hosts = {f"localhost:{port}", f"127.0.0.1:{port}"}
        expected_auth = None
    remote_get = ("/incident/", "/api/incident/", "/api/boxes/", "/api/bestshot/", "/clips/", "/snapshots/")
    remote_get_exact = ("/video.mjpg", "/frame.jpg", "/api/live", "/overlay.js", "/live.js")

    def set_feedback(value: dict) -> None:
        store.feedback.set(value["stem"], value["correct"])

    def set_star(value: dict) -> None:
        store.stars.set(value["stem"], value["on"])

    def delete_alert(stem: str) -> None:
        store.delete(stem)
        log(f"deleted alert {stem}")

    def known(stem) -> bool:
        return isinstance(stem, str) and bool(STEM_NAME.match(stem)) and store.find(stem) is not None

    setters = {"/api/arm": ("armed", state.set_armed),
               "/api/car-alerts": ("car_alerts", state.set_car_alerts),
               "/api/high-alert": ("high_alert", state.set_high_alert),
               "/api/mode": ("mode", state.set_mode),
               "/api/walkway-armed": ("walkway_armed", state.directions_setter("walkway_armed")),
               "/api/walkway-high": ("walkway_high", state.directions_setter("walkway_high")),
               "/api/feedback": ("feedback", set_feedback),
               "/api/star": ("star", set_star),
               "/api/delete": ("delete", delete_alert)}
    remote_post = ("/api/mode", "/api/feedback", "/api/star", "/api/webrtc")

    def recording_stems() -> set[str]:
        if not incidents:
            return set()
        stems = {p.stem for p in [*incidents.pending, *incidents.building]}
        if incidents.active:
            stems.add(incidents.active.stem)
        return stems
    zones_public = [{"name": z["name"], "label": z["label"], "type": z["type"], "polygon": z["polygon"]}
                    for z in cfg["zones"]]
    jpeg_cache = {"seq": -1, "bytes": b""}
    jpeg_lock = threading.Lock()

    def current_jpeg() -> tuple[bytes, int]:
        frame, seq = grabber.latest()
        with jpeg_lock:
            if seq != jpeg_cache["seq"] and frame is not None:
                small = cv2.resize(frame, (1280, int(1280 * frame.shape[0] / frame.shape[1])),
                                   interpolation=cv2.INTER_AREA)
                jpeg_cache.update(seq=seq, bytes=to_jpeg(small, 80))
            return jpeg_cache["bytes"], jpeg_cache["seq"]

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args):  # keep the log file quiet
            pass

        def _host_ok(self) -> bool:
            # Blocks DNS-rebinding: a web page can't reach us under another name.
            if self.headers.get("Host", "") not in allowed_hosts:
                return False
            if not remote:
                return True
            try:  # remote: Tailscale devices only (via Serve: Tailscale's proxy), and only with the password
                ip = ipaddress.ip_address(self.client_address[0])
                if not (ip.is_loopback if via_serve else ip in TAILNET):
                    return False
            except ValueError:
                return False
            return True

        def _authed(self) -> bool:
            if not remote:
                return True
            given = self.headers.get("Authorization", "").encode("utf-8", "replace")
            if hmac.compare_digest(given, expected_auth.encode()):
                return True
            self._send(401, b"login required", "text/plain", {"WWW-Authenticate": 'Basic realm="Tuens Mesh"'})
            return False

        def _remote_allows(self, path: str, post: bool) -> bool:
            if not remote:
                return True
            if post:
                return path in remote_post
            return path in remote_get_exact or path.startswith(remote_get)

        def _send(self, code: int, body: bytes, ctype: str, extra: dict | None = None) -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _json(self, obj, code: int = 200) -> None:
            self._send(code, json.dumps(obj).encode(), "application/json")

        def do_GET(self):
            if not self._host_ok():
                return self._send(403, b"forbidden", "text/plain")
            if not self._authed():
                return
            path = urlsplit(self.path).path
            if remote and path == "/":
                # Phone home page (e.g. the bare Tailscale address): the newest alert,
                # whose page has the live view on top.
                pics = sorted(p.stem for p in store.dir.glob("*.jpg") if STEM_NAME.match(p.stem))
                if pics:
                    return self._send(302, b"", "text/plain", {"Location": f"/incident/{pics[-1]}"})
            if not self._remote_allows(path, post=False):
                return self._send(404, b"not found", "text/plain")
            if path in ("/", "/index.html"):
                return self._send(200, (WEB_DIR / "index.html").read_bytes(), "text/html; charset=utf-8")
            if path in ("/overlay.js", "/live.js"):
                return self._send(200, (WEB_DIR / path[1:]).read_bytes(), "text/javascript; charset=utf-8")
            if path == "/api/live":
                with state.lock:
                    live = {k: state.snapshot[k] for k in ("detections", "frame")}
                live.update(online=grabber.online, zones=zones_public)
                return self._json(live)
            if path.startswith("/api/boxes/") and incidents and incidents.annotator:
                stem = unquote(path[len("/api/boxes/"):])
                if not STEM_NAME.match(stem) or not (incidents.dir / f"{stem}.mp4").is_file():
                    return self._json({"error": "not found"}, 404)
                boxes = incidents.annotator.path(stem)
                if incidents.annotator.ready(stem):
                    return self._send(200, boxes.read_bytes(), "application/json")
                if stem in incidents.annotator.failed:
                    return self._json({"error": "could not read this clip"}, 404)
                incidents.annotator.submit(stem)  # clips from before overlays existed
                return self._json({"pending": True})
            if path.startswith("/api/bestshot/") and incidents and incidents.annotator:
                stem = unquote(path[len("/api/bestshot/"):])
                f = incidents.annotator.best_path(stem) if STEM_NAME.match(stem) else None
                if f is None or not f.is_file():
                    return self._send(404, b"not found", "text/plain")
                return self._send(200, f.read_bytes(), "image/jpeg")
            if path.startswith("/incident/"):
                if not STEM_NAME.match(unquote(path[len("/incident/"):])):
                    return self._send(404, b"not found", "text/plain")
                return self._send(200, (WEB_DIR / "incident.html").read_bytes(), "text/html; charset=utf-8")
            if path.startswith("/api/incident/"):
                stem = unquote(path[len("/api/incident/"):])
                item = store.find(stem, recording_stems()) if STEM_NAME.match(stem) else None
                if item is None:
                    return self._json({"error": "not found"}, 404)
                with state.lock:
                    item.update(mode=state.mode, armed=state.armed)
                item.update(online=grabber.online, remote=remote, **store.neighbors(stem))
                return self._json(item)
            if path == "/api/state":
                with state.lock:
                    snap = dict(state.snapshot, **state.public())
                snap.update(online=grabber.online, zones=zones_public, now=time.time(),
                            recording=bool(incidents and incidents.active),
                            storage=incidents.usage() if incidents else None,
                            feedback=store.feedback.counts())
                return self._json(snap)
            if path == "/api/events":
                starred = urlsplit(self.path).query == "starred=1"
                return self._json(store.recent(200 if starred else 30, recording_stems(), starred))
            if path.startswith("/clips/") and incidents:
                name = unquote(path[len("/clips/"):])
                f = incidents.dir / name
                if not CLIP_NAME.match(name) or not f.is_file():
                    return self._send(404, b"not found", "text/plain")
                return self._file_range(f, "video/mp4")
            if path.startswith("/snapshots/"):
                name = unquote(path[len("/snapshots/"):])
                f = store.dir / name
                if not SnapshotStore.NAME.match(name) or not f.is_file():
                    return self._send(404, b"not found", "text/plain")
                return self._send(200, f.read_bytes(), "image/jpeg")
            if path == "/frame.jpg":
                data, _ = current_jpeg()
                return self._send(200 if data else 503, data or b"no frame yet", "image/jpeg")
            if path == "/video.mjpg":
                return self._mjpeg()
            return self._send(404, b"not found", "text/plain")

        def _file_range(self, f: Path, ctype: str):
            """Safari/WebKit only plays video when byte ranges are supported."""
            size = f.stat().st_size
            start, end = 0, size - 1
            m = re.match(r"bytes=(\d*)-(\d*)$", self.headers.get("Range", ""))
            if m and (m.group(1) or m.group(2)):
                if m.group(1):
                    start = int(m.group(1))
                    end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
                else:  # suffix range: last N bytes
                    start = max(0, size - int(m.group(2)))
                if start > end or start >= size:
                    return self._send(416, b"", "text/plain", {"Content-Range": f"bytes */{size}"})
            length = end - start + 1
            self.send_response(206 if m and (m.group(1) or m.group(2)) else 200)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(length))
            if m and (m.group(1) or m.group(2)):
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            try:
                with open(f, "rb") as fh:
                    fh.seek(start)
                    left = length
                    while left > 0:
                        chunk = fh.read(min(1 << 20, left))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        left -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                self.close_connection = True

        def _mjpeg(self):
            self.send_response(200)
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            last = -1
            try:
                while True:
                    data, seq = current_jpeg()
                    if seq == last or not data:
                        time.sleep(0.05)
                        continue
                    last = seq
                    self.wfile.write(b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: "
                                     + str(len(data)).encode() + b"\r\n\r\n" + data + b"\r\n")
                    time.sleep(0.1)  # ~10 fps is plenty for viewing
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            self.close_connection = True

        def _webrtc(self):
            """Live view setup: hand the browser's WebRTC offer to go2rtc and
            return its answer. The stream name is fixed here, and go2rtc's own
            API (which can show camera passwords) stays unreachable."""
            try:
                n = int(self.headers.get("Content-Length", "0"))
                if not 0 < n <= 20000:
                    raise ValueError
                offer = json.loads(self.rfile.read(n))["sdp"]
                if not (isinstance(offer, str) and offer.startswith("v=0")):
                    raise ValueError
            except (ValueError, KeyError, TypeError):
                self.close_connection = True
                return self._json({"error": "send {\"sdp\": <WebRTC offer>}"}, 400)
            try:
                r = requests.post(f"{cfg['go2rtc']['base_url']}/api/webrtc", params={"src": cfg["go2rtc"]["stream"]},
                                  data=offer.encode(), headers={"Content-Type": "application/sdp"}, timeout=10)
                if not (r.ok and r.text.startswith("v=0")):
                    raise requests.RequestException
            except requests.RequestException:
                return self._json({"error": "live video is not available"}, 502)
            return self._json({"sdp": r.text})

        def do_POST(self):
            # Host check + a custom header: a cross-site page can't send that
            # header without a CORS preflight, which we never approve.
            if not self._host_ok() or self.headers.get("X-Front-Door") != "1":
                return self._send(403, b"forbidden", "text/plain")
            if not self._authed():
                return
            path = urlsplit(self.path).path
            if path == "/api/webrtc" and self._remote_allows(path, post=True):
                return self._webrtc()
            route = setters.get(path)
            if route is None or not self._remote_allows(path, post=True):
                return self._send(404, b"not found", "text/plain")
            key, setter = route
            try:
                n = int(self.headers.get("Content-Length", "0"))
                value = json.loads(self.rfile.read(min(n, 1024)) or b"{}")[key]
                if key == "mode":
                    if value not in SystemState.MODES:
                        raise ValueError
                elif key in SystemState.DIRECTION_FILTERS:
                    if not SystemState.valid_directions(value):
                        raise ValueError
                elif key == "feedback":
                    if not (isinstance(value, dict) and set(value) == {"stem", "correct"}
                            and isinstance(value["stem"], str) and STEM_NAME.match(value["stem"])
                            and (value["correct"] is None or isinstance(value["correct"], bool))
                            and store.find(value["stem"])):
                        raise ValueError
                elif key == "star":
                    if not (isinstance(value, dict) and set(value) == {"stem", "on"}
                            and isinstance(value["on"], bool) and known(value["stem"])):
                        raise ValueError
                elif key == "delete":
                    if not known(value) or value in recording_stems() or store.stars.has(value):
                        raise ValueError
                elif not isinstance(value, bool):
                    raise ValueError
            except (ValueError, KeyError, TypeError):
                hint = ('{"stem": <existing alert>, "on": true|false}' if key == "star" else
                        '<existing alert that is not starred or still recording>' if key == "delete" else
                        '{"stem": <existing alert>, "correct": true|false|null}' if key == "feedback" else
                        '"home"|"away"' if key == "mode" else
                        '{"inbound": true|false, "outbound": true|false}'
                        if key in SystemState.DIRECTION_FILTERS else "true|false")
                return self._json({"error": f"send {{\"{key}\": {hint}}}"}, 400)
            setter(value)
            return self._json({key: value})

    return Handler


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def one_shot(cfg: dict, model: YOLO, args) -> None:
    parking = ParkingWatcher(cfg["parking"])
    frame = fetch_frame(cfg["_snapshot_url"])
    if frame is None:
        sys.exit("could not fetch a frame")
    dets = detect(model, frame, cfg)
    labels = {}
    for d in dets:
        where = d.zone["name"] if d.zone else "-"
        extra = ""
        if d.zone and d.zone["type"] == "parking":
            brand, conf, top = parking.identify(frame, d.box)
            labels[d.box] = f"{brand} {conf:.0%}"
            extra = "  brands: " + ", ".join(f"{b} {c:.0%}" for b, c in top)
        log(f"{d.category:7s} {d.conf:4.0%}  zone={where}{extra}")
    if not dets:
        log("no detections")
    if args.annotate:
        cv2.imwrite(args.annotate, draw(frame, cfg, dets, labels=labels))
        log(f"wrote {args.annotate}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", default=str(HERE / "config.yaml"))
    parser.add_argument("--once", action="store_true", help="single pass, print and exit")
    parser.add_argument("--annotate", metavar="OUT.jpg", help="single pass, save annotated frame, exit")
    parser.add_argument("--test-notify", action="store_true", help="one test notification per channel")
    args = parser.parse_args()

    cfg = load_config(Path(args.config))
    det_cfg = cfg["detection"]

    if args.test_notify:
        img = fetch_frame(cfg["_snapshot_url"])
        if img is None:
            img = np.zeros((360, 640, 3), dtype=np.uint8)
        img = cv2.resize(img, (1280, 720))
        notify_all(cfg, "Walkway watch test", "Test alert", "Click to open the dashboard",
                   "white_check_mark", to_jpeg(img))
        return

    log(f"loading model {det_cfg['model']} ...")
    model = YOLO(det_cfg["model"])
    log("model ready")

    if args.once or args.annotate:
        return one_shot(cfg, model, args)

    store = SnapshotStore(HERE / cfg["snapshots"]["save_dir"], cfg["snapshots"]["keep_last"])
    store.feedback = FeedbackStore(HERE / "feedback.json")
    store.stars = StarStore(HERE / "stars.json")
    state = SystemState(cfg.get("armed_by_default", True))
    grabber = FrameGrabber(cfg["_rtsp_url"])
    grabber.start()

    rcfg = cfg.get("recording") or {}
    segs, incidents = None, None
    if rcfg.get("enabled", True):
        clips_dir = HERE / rcfg.get("save_dir", "clips")
        segs = SegmentRecorder(cfg["_rtsp_url"], clips_dir / ".buffer")
        segs.start()
        incidents = IncidentRecorder(rcfg, clips_dir, segs)
        store.clips_dir = clips_dir
        incidents.annotator = ClipAnnotator(cfg, clips_dir)
        incidents.stars = store.stars
        incidents.worker.submit(incidents._enforce_cap)  # apply a lowered cap right away
        log(f"[clips] incident clips on: {incidents.pre:g}s before, {incidents.post:g}s after, "
            f"cap {rcfg.get('max_storage_gb', 15)} GB in {clips_dir}")

    server = ThreadingHTTPServer(("127.0.0.1", cfg["dashboard"]["port"]),
                                 make_handler(cfg, state, grabber, store, incidents))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True, name="dashboard").start()
    log(f"dashboard on {cfg['_view_url']}")

    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())

    has_parking = any(z["type"] == "parking" for z in cfg["zones"])
    parking = ParkingWatcher(cfg["parking"])
    brand_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="brand")
    if has_parking:
        brand_worker.submit(parking.classifier)  # warm up in the background

    def identify_and_alert(track: CarTrack, frame: np.ndarray, dets: list[Detection]) -> None:
        try:
            brand, conf, top3 = parking.identify(frame, track.box)
        except Exception as e:
            log(f"brand identification failed: {e}")
            brand, conf, top3 = "Unknown", 0.0, []
        track.brand, track.brand_conf, track.top3, track.status = brand, conf, top3, "identified"
        log(f"parked car #{track.id}: {brand} {conf:.0%} (top: {top3})")
        # A car already parked when the watcher (re)starts isn't news.
        # Car alerts toggle off: the live view still shows the brand, no picture or push.
        if not state.armed or not state.car_alerts or track.first_seen - started < startup_grace:
            return
        label = f"{brand} {conf:.0%}" if brand != "Unknown" else f"Unknown (best {top3[0][0]} {conf:.0%})" if top3 else "Unknown"
        jpeg = to_jpeg(crop_to_subject(draw(frame, cfg, dets, highlight=track.box,
                                            labels={track.box: label}), track.box))
        snap = store.save(jpeg, f"parking_{brand}".lower().replace(" ", "-"))
        message = f"{conf:.0%} confidence" if brand != "Unknown" else f"best guess {conf:.0%}"
        notify_all(cfg, "Parking", f"Car parked: {brand}", message, TAGS["Vehicle"], jpeg,
                   stem=snap.stem, priority=priority_for("Vehicle"))

    def priority_for(category: str) -> str:
        with state.lock:
            mode = state.mode
        return cfg["alerts"]["priority"].get(mode, {}).get(category, "default")

    if cfg["_remote_base"]:
        remote_handler = make_handler(cfg, state, grabber, store, incidents, remote=True)
        ts_host, ts_port = cfg["go2rtc"]["tailscale_host"], cfg["remote"]["port"]

        def serve_remote() -> None:
            # Tailscale may come up after us (e.g. at login): keep trying to bind.
            while True:
                try:
                    rs = ThreadingHTTPServer((ts_host, ts_port), remote_handler)
                except OSError as e:
                    log(f"[remote] can't listen on {ts_host}:{ts_port} yet ({e.strerror}), retrying in 30s")
                    time.sleep(30)
                    continue
                rs.daemon_threads = True
                log(f"[remote] phone view on {cfg['_remote_base']} (Tailscale only, login required)")
                rs.serve_forever()

        threading.Thread(target=serve_remote, daemon=True, name="remote").start()

    if cfg["_https_name"]:
        serve_port = int(cfg["remote"]["serve_port"])
        ss = ThreadingHTTPServer(("127.0.0.1", serve_port),
                                 make_handler(cfg, state, grabber, store, incidents, remote=True, via_serve=True))
        ss.daemon_threads = True
        threading.Thread(target=ss.serve_forever, daemon=True, name="serve").start()
        log(f"[remote] https://{cfg['_https_name']} via Tailscale Serve -> 127.0.0.1:{serve_port} (login required)")

    started, startup_grace = time.monotonic(), 30.0
    # A "visit" lasts until nobody has been in a zone for new_visit_after_seconds.
    # Each zone + Person/Pet alerts once per visit, so someone lingering doesn't
    # spam you, but stepping from the Yard onto the Walkway always alerts.
    visit_gap = float(cfg["alerts"]["new_visit_after_seconds"])
    visit: dict = {"keys": set(), "last_seen": -1e18, "stem": None}
    wd = cfg["alerts"]["walkway_direction"]
    walk_track = WalkwayTrack(float(wd["min_move"]), float(wd["lost_after_seconds"]))
    # A walkway alert waits a moment for the track to show which way they're
    # going, so it can say Inbound or Outbound (usually 1-2 seconds).
    walk_wait = float(wd["max_wait_seconds"])
    walk_pending: dict | None = None

    def send_walkway(alert: dict, direction: str | None) -> None:
        with state.lock:
            if not state.armed:  # disarmed while we were waiting
                return
        title, subtitle = walkway_text(direction, alert["from_yard"])
        notify_all(cfg, title, subtitle, f"{alert['conf']:.0%} confidence", TAGS["Person"],
                   alert["jpeg"], stem=alert["stem"], priority=priority_for("Person"))

    poll = det_cfg["poll_interval_seconds"]
    log(f"watching {cfg['_rtsp_url']}, zones={[z['name'] for z in cfg['zones']]}, "
        f"on {det_cfg.get('device') or 'cpu'}, "
        f"every {poll}s, channels={cfg['notify']['channels']}, armed={state.armed}")

    last_seq = -1
    while not stop.is_set():
        loop_start = time.monotonic()
        frame, seq = grabber.latest()
        if frame is not None and seq != last_seq:
            last_seq = seq
            now = time.monotonic()
            dets = detect(model, frame, cfg)

            # Parking first, so the dashboard can show each car's status.
            cars = [d for d in dets if d.zone and d.zone["type"] == "parking"]
            for track in parking.update(frame, cars, now):
                brand_worker.submit(identify_and_alert, track, frame.copy(), list(dets))

            h, w = frame.shape[:2]
            public = []
            for d in dets:
                item = det_public(d, w, h)
                t = parking.track_for(d.box) if d.category == "Vehicle" else None
                if t:
                    item["parking"] = {"status": t.status, "brand": t.brand, "brand_conf": round(t.brand_conf, 3),
                                       "parked_seconds": int(now - t.since)}
                public.append(item)
            with state.lock:
                state.snapshot = {"detections": public, "frame": [w, h], "updated": time.time()}
                armed = state.armed

            # Presence zones: best Person/Pet per zone label.
            best: dict[tuple, Detection] = {}
            if armed:
                for d in dets:
                    if d.zone and d.zone["type"] == "presence":
                        key = (d.zone["label"], d.category)
                        if key not in best or d.conf > best[key].conf:
                            best[key] = d
            pictures: dict[tuple, bytes] = {}

            def picture(key: tuple) -> bytes:
                if key not in pictures:
                    pictures[key] = to_jpeg(crop_to_subject(draw(frame, cfg, dets, highlight=best[key].box),
                                                            best[key].box))
                return pictures[key]

            if best:
                if now - visit["last_seen"] > visit_gap:
                    visit = {"keys": set(), "last_seen": now, "stem": None}
                visit["last_seen"] = now
            new_keys = [k for k in best if k not in visit["keys"]]

            # One saved picture (+ clip) per incident, however long it lasts.
            if best and incidents and incidents.active is None:
                key = max(best, key=lambda k: best[k].conf)
                snap_path = store.save(picture(key), f"{key[0]}_{key[1]}".lower())
                incidents.start(snap_path.stem, f"{key[0]} {key[1]}", time.time())
                visit["stem"] = snap_path.stem
            elif new_keys and not incidents:
                key = max(new_keys, key=lambda k: best[k].conf)
                visit["stem"] = store.save(picture(key), f"{key[0]}_{key[1]}".lower()).stem
            if incidents and incidents.active:
                visit["stem"] = incidents.active.stem

            # Walkway direction filters (people on the Walkway only). Both
            # directions checked = alert the moment they step on, as before.
            # Otherwise wait until the track shows which way they're walking,
            # and alert only for a checked direction (once per visit each).
            with state.lock:
                high_alert = state.high_alert
                dirs_armed = {d for d, on in state.walkway_armed.items() if on}
                dirs_high = {d for d, on in state.walkway_high.items() if on}
            walk_feet = [((d.box[0] + d.box[2]) / 2 / w, d.box[3] / h) for d in dets
                         if armed and d.category == "Person" and d.zone and d.zone["label"] == "Walkway"]
            direction = walk_track.update(walk_feet, now)
            if direction:
                log(f"walkway person {direction}")
            walk_entered = WALK in new_keys
            all_dirs = set(SystemState.DIRECTIONS)

            def walkway_fires(allowed: set, tag: str) -> str | None:
                """'enter' / 'inbound' / 'outbound' if this filter fires on this frame."""
                if allowed == all_dirs:
                    return "enter" if walk_entered else None
                if direction in allowed and (tag, direction) not in visit["keys"]:
                    visit["keys"].add((tag, direction))
                    return direction
                return None

            if high_alert and walkway_fires(dirs_high, "pop"):
                threading.Thread(target=pop_open_app, daemon=True).start()
            walk_push = walkway_fires(dirs_armed, "push")
            if walk_entered:
                visit["keys"].add(WALK)
            if walk_push:
                # "enter": both directions are on, so the direction isn't known yet.
                alert = {"conf": best[WALK].conf, "jpeg": picture(WALK), "stem": visit["stem"], "since": now,
                         "from_yard": ("Yard", "Person") in visit["keys"]}
                if walk_push == "enter":
                    walk_pending = alert
                else:
                    send_walkway(alert, walk_push)
            if walk_entered:
                new_keys.remove(WALK)  # handled above
            if walk_pending and direction:
                send_walkway(walk_pending, direction)
                walk_pending = None

            for key in new_keys:
                visit["keys"].add(key)
                label, category = key
                d = best[key]
                subtitle = f"{category} detected"
                notify_all(cfg, label, subtitle, f"{d.conf:.0%} confidence", TAGS.get(category, "warning"),
                           picture(key), stem=visit["stem"], priority=priority_for(category))
            seen = bool(best)
        else:
            seen = False  # no new frame: the incident ends post_seconds after it was last seen

        # Standing still (or gone, or the camera froze): send it anyway.
        if walk_pending and time.monotonic() - walk_pending["since"] >= walk_wait:
            send_walkway(walk_pending, None)
            walk_pending = None

        if incidents:
            try:
                incidents.tick(seen, time.time())
            except Exception as e:
                log(f"[clips] tick error: {e!r}")

        stop.wait(max(0.0, poll - (time.monotonic() - loop_start)))

    if segs:
        segs.shutdown()
    grabber.stop.set()
    server.shutdown()
    brand_worker.shutdown(wait=False, cancel_futures=True)
    log("stopped")


if __name__ == "__main__":
    main()
