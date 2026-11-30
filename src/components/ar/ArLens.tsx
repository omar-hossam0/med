"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Medora Lens — a marker-anchored AR prototype.
 *
 * Core loop: point the rear camera at a teal Medora marker, and a holographic
 * record core rises out of the card. It is not a video overlay: the object's
 * position and scale are driven by where the marker actually is in the frame,
 * so moving the phone moves the object with the physical card.
 *
 * Detection is done here, in the browser, with no library and no network:
 * the frame is downsampled to 160px wide, every pixel is compared against the
 * marker's teal, and the bounding box of the matches becomes the anchor. It is
 * a colour fiducial rather than a printed QR — coarser than AR.js, but it runs
 * at ~15 Hz on a phone and needs nothing installed.
 *
 * `getUserMedia` only works in a secure context, so this needs HTTPS (or
 * localhost). If the camera is refused or unavailable the component falls back
 * to a synthetic marker that drifts, so the interaction can still be reviewed
 * on a desktop.
 */

const MARKER = { r: 20, g: 184, b: 166 };
const TOLERANCE = 54;

type Lock = { x: number; y: number; scale: number };
type Status = "idle" | "starting" | "live" | "demo" | "error";

const STAGES = [
  {
    id: "visit",
    label: "Visit",
    detail: "The consultation is captured and transcribed as it happens.",
    angle: 0,
  },
  {
    id: "draft",
    label: "Draft",
    detail: "The agent structures it. Nothing is trusted until a doctor reads it.",
    angle: 120,
  },
  {
    id: "approved",
    label: "Approved",
    detail: "Signed by the doctor, then — and only then — released to the patient.",
    angle: 240,
  },
] as const;

/** Bounding box of the marker colour, normalised to the video rect. */
function detect(video: HTMLVideoElement, canvas: HTMLCanvasElement): Lock | null {
  if (!video.videoWidth || !video.videoHeight) return null;

  const width = 160;
  const height = Math.max(60, Math.round((video.videoHeight / video.videoWidth) * width));

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let count = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const dr = data[i] - MARKER.r;
      const dg = data[i + 1] - MARKER.g;
      const db = data[i + 2] - MARKER.b;

      if (dr * dr + dg * dg + db * db < TOLERANCE * TOLERANCE) {
        count += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (count < width * height * 0.012) return null;

  const spanX = (maxX - minX) / width;
  const spanY = (maxY - minY) / height;
  const size = Math.max(spanX, spanY);

  return {
    x: (minX + maxX) / 2 / width,
    y: (minY + maxY) / 2 / height,
    scale: Math.min(1.5, Math.max(0.55, size * 2.4)),
  };
}

export function ArLens() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [status, setStatus] = useState<Status>("idle");
  const [lock, setLock] = useState<Lock | null>(null);
  const [active, setActive] = useState<string | null>(null);

  const stop = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const start = useCallback(async () => {
    setStatus("starting");

    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("demo");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });

      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) return;

      video.srcObject = stream;
      await video.play().catch(() => undefined);
      setStatus("live");
    } catch {
      setStatus("demo");
    }
  }, []);

  // Detection loop — throttled, and it stops the moment the camera stops.
  useEffect(() => {
    if (status !== "live") return;

    let frame = 0;

    const tick = () => {
      frame += 1;

      if (frame % 3 === 0 && videoRef.current && canvasRef.current) {
        const next = detect(videoRef.current, canvasRef.current);
        setLock((prev) => {
          if (!next) return prev ? null : prev;
          return next;
        });
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [status]);

  // Fallback: a marker that drifts, so the interaction is still demonstrable.
  useEffect(() => {
    if (status !== "demo") return;

    let t = 0;
    const id = window.setInterval(() => {
      t += 0.035;
      setLock({
        x: 0.5 + Math.sin(t) * 0.05,
        y: 0.45 + Math.cos(t * 0.8) * 0.035,
        scale: 1 + Math.sin(t * 1.4) * 0.04,
      });
    }, 60);

    return () => window.clearInterval(id);
  }, [status]);

  useEffect(() => stop, [stop]);

  const running = status === "live" || status === "demo";
  const activeStage = STAGES.find((stage) => stage.id === active) ?? null;

  return (
    <div className="arlens">
      <video
        ref={videoRef}
        className="arlens-video"
        playsInline
        muted
        autoPlay
        data-visible={status === "live" ? "true" : "false"}
      />
      <canvas ref={canvasRef} className="arlens-canvas" aria-hidden />

      {/* Stand-in backdrop for demo mode so the scene is not a black rectangle. */}
      <div className="arlens-room" data-visible={status === "demo" ? "true" : "false"} aria-hidden />

      {running && lock && (
        <div
          className="arlens-anchor"
          style={{
            left: `${lock.x * 100}%`,
            top: `${lock.y * 100}%`,
            transform: `translate(-50%, -50%) scale(${lock.scale.toFixed(3)})`,
          }}
        >
          <span className="arlens-base" aria-hidden />

          <div className="arlens-core">
            <span className="arlens-orb" aria-hidden />

            <div className="arlens-orbit">
              {STAGES.map((stage) => (
                <button
                  key={stage.id}
                  type="button"
                  className="arlens-node"
                  data-active={active === stage.id ? "true" : "false"}
                  style={{ ["--a" as string]: `${stage.angle}deg` }}
                  onClick={() => setActive(active === stage.id ? null : stage.id)}
                  aria-label={stage.label}
                >
                  <span className="arlens-node-dot" />
                  <span className="arlens-node-label">{stage.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* HUD */}
      <div className="arlens-hud">
        <span className="arlens-pill" data-state={lock ? "locked" : "searching"}>
          <span className="arlens-pill-dot" />
          {status === "live"
            ? lock
              ? "Marker locked"
              : "Searching for marker"
            : status === "demo"
              ? "Demo mode"
              : status === "starting"
                ? "Starting camera"
                : "Idle"}
        </span>

        <span className="arlens-title">Medora Lens</span>
      </div>

      {activeStage && (
        <div className="arlens-sheet">
          <span className="arlens-sheet-eyebrow">{activeStage.label}</span>
          <p className="arlens-sheet-text">{activeStage.detail}</p>
          <button type="button" className="arlens-sheet-close" onClick={() => setActive(null)}>
            Close
          </button>
        </div>
      )}

      {status === "idle" && (
        <div className="arlens-intro">
          <span className="arlens-eyebrow">AR prototype</span>
          <h1 className="arlens-heading">
            Point the phone at the card.
            <br />
            The record stands up.
          </h1>
          <p className="arlens-copy">
            The marker is the anchor, not the subject. Move the phone and the hologram
            stays on the card; tap a node to open that stage of the visit.
          </p>

          <div className="arlens-marker">
            <svg viewBox="0 0 120 120" role="img" aria-label="Medora AR marker">
              <rect width="120" height="120" rx="14" fill="#14b8a6" />
              <rect x="18" y="18" width="84" height="84" rx="8" fill="#052e2b" />
              <path
                d="M40 82V44l22 24 22-24v38"
                fill="none"
                stroke="#5eead4"
                strokeWidth="9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <p className="arlens-marker-note">
              Show this on another screen, or print it. Teal is the only colour the
              detector looks for.
            </p>
          </div>

          <button type="button" className="arlens-cta" onClick={start}>
            Launch AR
          </button>
          <p className="arlens-hint">
            Needs HTTPS or localhost — the browser will not open the camera otherwise.
          </p>
        </div>
      )}

      {running && (
        <div className="arlens-controls">
          <button
            type="button"
            className="arlens-control"
            onClick={() => {
              stop();
              setStatus("idle");
              setLock(null);
              setActive(null);
            }}
          >
            Stop
          </button>
          <span className="arlens-control-note">
            {status === "demo" ? "No camera — synthetic marker" : "Rear camera"}
          </span>
        </div>
      )}
    </div>
  );
}
