// Zone outlines + detection boxes with confidence, drawn over a picture or video.
// Used by the dashboard's clip player and the alert page. The parent element
// must be position:relative with the camera's aspect ratio, so 0..1 coordinates
// line up with the pixels.
window.TMOverlay = (() => {
  const CAT = { Person: "#facc15", Pet: "#f472b6", Vehicle: "#38bdf8" };
  const ZONE = { Walkway: "#ef4444", Yard: "#22c55e", Parking: "#f59e0b" };

  const style = document.createElement("style");
  style.textContent = `
    .tmo { position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 1; }
    .tmo.hidden { display: none; }
    .tmo svg { position: absolute; inset: 0; width: 100%; height: 100%; }
    .tmo polygon { stroke-width: 1.5; vector-effect: non-scaling-stroke; fill-opacity: .07; stroke-opacity: .55; stroke-dasharray: 6 4; }
    .tmo .z { position: absolute; transform: translate(-50%, -50%) scale(calc(1 / var(--z, 1))); opacity: .65; text-transform: uppercase; letter-spacing: .6px;
      font: 600 10px/1 -apple-system, system-ui, sans-serif; text-shadow: 0 1px 2px #000; white-space: nowrap; }
    .tmo .b { position: absolute; border: calc(2px / var(--z, 1)) solid var(--c); border-radius: 4px; box-shadow: 0 0 0 1px rgba(0,0,0,.4); }
    .tmo .t { position: absolute; left: -2px; bottom: 100%; margin-bottom: 2px; transform: scale(calc(1 / var(--z, 1))); transform-origin: 0 100%; padding: 1px 5px; border-radius: 4px; background: var(--c);
      color: #0b0d10; font: 700 11px/1.4 -apple-system, system-ui, sans-serif; white-space: nowrap; }
    .tmo .b.top .t { bottom: auto; top: 0; left: 0; margin: 0; transform-origin: 0 0; }`;
  document.head.appendChild(style);

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function create(parent) {
    const el = document.createElement("div");
    el.className = "tmo";
    el.innerHTML = `<svg viewBox="0 0 1 1" preserveAspectRatio="none"></svg><div></div><div></div>`;
    parent.appendChild(el);
    const [svg, labels, boxes] = el.children;
    let drawn = false;
    return {
      zones(zones) {
        if (drawn || !zones || !zones.length) return;
        drawn = true;
        let text = "";
        svg.innerHTML = zones.map((z) => {
          const c = ZONE[z.label] || "#94a3b8";
          const cx = z.polygon.reduce((a, p) => a + p[0], 0) / z.polygon.length;
          const cy = z.polygon.reduce((a, p) => a + p[1], 0) / z.polygon.length;
          if (z.name !== "walkway_side") text += `<div class="z" style="left:${cx * 100}%;top:${cy * 100}%;color:${c}">${esc(z.label)}</div>`;
          return `<polygon points="${z.polygon.map((p) => p.join(",")).join(" ")}" style="fill:${c};stroke:${c}"/>`;
        }).join("");
        labels.innerHTML = text;
      },
      boxes(dets) {
        boxes.innerHTML = (dets || []).map((d) => {
          const [x1, y1, x2, y2] = d.box;
          const name = d.category === "Vehicle" ? "Car" : d.category;
          return `<div class="b${y1 < 0.07 ? " top" : ""}" style="--c:${CAT[d.category] || "#fff"};left:${x1 * 100}%;top:${y1 * 100}%;width:${(x2 - x1) * 100}%;height:${(y2 - y1) * 100}%"><div class="t">${esc(name)} ${Math.round(d.conf * 100)}%</div></div>`;
        }).join("");
      },
      visible(on) { el.classList.toggle("hidden", !on); },
    };
  }

  // Keeps a layer's boxes in step with a saved clip. Stops when the video is removed.
  async function follow(video, layer, stem, status = () => {}, loaded = () => {}) {
    let data = null;
    for (let i = 0; i < 120 && video.isConnected; i++) {
      try {
        const r = await fetch("/api/boxes/" + encodeURIComponent(stem), { cache: "no-store" });
        if (!r.ok) break;
        const j = await r.json();
        if (!j.pending) { data = j; break; }
        status("Finding detections in this clip…");
      } catch (e) {}
      await new Promise((done) => setTimeout(done, 1000));
    }
    if (!video.isConnected) return;
    if (!data) return status("Boxes aren't available for this clip.");
    status("");
    loaded(data);
    let last;
    const tick = () => {
      if (!video.isConnected) return;
      const t = video.currentTime;
      let best = null;
      for (const f of data.frames) {
        if (!best || Math.abs(f.t - t) < Math.abs(best.t - t)) best = f;
      }
      if (best && Math.abs(best.t - t) > data.step + 0.4) best = null;
      if (best !== last) { last = best; layer.boxes(best ? best.d : []); }
      requestAnimationFrame(tick);
    };
    tick();
  }

  return { create, follow };
})();
