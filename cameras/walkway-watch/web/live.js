// Live view: the camera's own video, straight from go2rtc over WebRTC (every
// frame, about 1 Mbit/s). Our server only passes the connection setup through,
// so the phone keeps the same login. If WebRTC can't connect, falls back to the
// slower picture stream (/video.mjpg) and tries again a minute later.
window.TMLive = (() => {
  const style = document.createElement("style");
  style.textContent = `
    .tml > video, .tml > img { display: block; width: 100%; height: 100%; background: #000; object-fit: var(--fit, contain); }
    .tml > span { position: absolute; left: 8px; bottom: 8px; padding: 3px 7px; border-radius: 6px; background: rgba(11,13,16,.72);
      color: #cbd5e1; font: 600 11px/1.2 -apple-system, system-ui, sans-serif; }`;
  document.head.appendChild(style);

  const CONNECT_MS = 8000, STALL_MS = 10000, RETRY_MS = 60000, HIDDEN_MS = 60000;

  function start(box) {
    box.classList.add("tml");
    let pc = null, video = null, run = 0, started = 0, moved = 0, lastTime = 0, retry = null, away = null;

    function stop() {
      run++;
      clearTimeout(retry);
      if (pc) pc.close();
      const img = box.querySelector("img");
      if (img) { img.onerror = null; img.removeAttribute("src"); } // ends the picture stream
      pc = video = null;
    }

    function fallback() {
      stop();
      const img = document.createElement("img");
      img.alt = "Live view";
      img.src = "/video.mjpg?" + Date.now();
      img.onerror = () => setTimeout(() => { if (img.isConnected) img.src = "/video.mjpg?" + Date.now(); }, 3000);
      const note = document.createElement("span");
      note.textContent = "Basic view";
      box.replaceChildren(img, note);
      retry = setTimeout(connect, RETRY_MS);
    }

    async function connect() {
      stop();
      if (!window.RTCPeerConnection) return fallback();
      const mine = run;
      video = document.createElement("video");
      video.muted = video.autoplay = video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("aria-label", "Live view");
      video.poster = "/frame.jpg?" + Date.now();
      box.replaceChildren(video);
      started = performance.now();
      lastTime = 0;
      moved = 0;
      try {
        const conn = pc = new RTCPeerConnection();
        const el = video;
        conn.addTransceiver("video", { direction: "recvonly" });
        conn.ontrack = (ev) => {
          try { ev.receiver.jitterBufferTarget = 0; } catch (e) {} // stay as close to "now" as the browser allows
          el.srcObject = new MediaStream([ev.track]);
          el.play().catch(() => {});
        };
        await conn.setLocalDescription(await conn.createOffer());
        await new Promise((done) => {
          if (conn.iceGatheringState === "complete") return done();
          conn.onicegatheringstatechange = () => { if (conn.iceGatheringState === "complete") done(); };
          setTimeout(done, 1000);
        });
        if (mine !== run) return;
        const r = await fetch("/api/webrtc", { method: "POST", headers: { "Content-Type": "application/json", "X-Front-Door": "1" },
          body: JSON.stringify({ sdp: conn.localDescription.sdp }) });
        if (!r.ok) throw new Error("no answer");
        const { sdp } = await r.json();
        if (mine !== run) return;
        await conn.setRemoteDescription({ type: "answer", sdp });
      } catch (e) {
        if (mine === run) fallback();
      }
    }

    // Reconnect if the picture stops moving; give up on WebRTC if it never starts.
    setInterval(() => {
      if (!video || document.hidden) return;
      const now = performance.now();
      if (video.currentTime !== lastTime) { lastTime = video.currentTime; moved = now; return; }
      if (!moved && now - started > CONNECT_MS) fallback();
      else if (moved && now - moved > STALL_MS) connect();
    }, 1000);

    // Stay connected through short switches away (so High alert shows video at
    // once); let go after a minute in the background.
    document.addEventListener("visibilitychange", () => {
      clearTimeout(away);
      if (document.hidden) { away = setTimeout(stop, HIDDEN_MS); return; }
      if (!video || !pc || ["failed", "closed", "disconnected"].includes(pc.connectionState)) return connect();
      started = moved = performance.now();
      video.play().catch(() => {});
    });

    connect();
  }

  return { start };
})();
