"use strict";

// Live webcam on the Remote control page. bench_web.py relays the Pi's MJPEG stream at /camera.
(() => {
  const img = document.getElementById("camera");
  const message = document.getElementById("camera-message");
  const state = document.getElementById("camera-state");
  const RETRY_MS = 3000;
  const CHECK_MS = 3000;
  let attempt = 0;
  let retry = null;
  let live = false;

  function show(isLive, text) {
    live = isLive;
    img.hidden = !isLive;
    message.hidden = isLive;
    if (text) message.textContent = text;
    state.textContent = isLive ? "Live" : "Offline";
    state.dataset.live = String(isLive);
  }

  function connect() {
    clearTimeout(retry);
    retry = null;
    if (document.hidden) return;
    attempt += 1;
    img.src = `/camera?attempt=${attempt}`;
  }

  function disconnect() {
    clearTimeout(retry);
    retry = null;
    img.removeAttribute("src");
  }

  function retryLater(text) {
    disconnect();
    show(false, text);
    retry = setTimeout(connect, RETRY_MS);
  }

  img.addEventListener("load", () => show(true));
  img.addEventListener("error", () => retryLater("Camera offline. Retrying…"));

  // An MJPEG image freezes on its last frame when the stream stops, without an error.
  // The Pi reports whether frames are still arriving.
  setInterval(async () => {
    if (!live || document.hidden) return;
    try {
      const response = await fetch("/api/camera", { cache: "no-store" });
      if (!(await response.json()).live) retryLater("Camera stream stopped. Reconnecting…");
    } catch {
      retryLater("Lost the Pi. Reconnecting…");
    }
  }, CHECK_MS);

  // Don't use Wi-Fi for video while the tab is hidden.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      disconnect();
      show(false, "Paused while the page is hidden.");
    } else {
      show(false, "Looking for the camera…");
      connect();
    }
  });

  connect();
})();
