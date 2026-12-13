"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CameraError, CameraService } from "@/services/camera";
import { AudioService } from "@/services/audio";
import { FaceError, FaceService } from "@/services/face";
import { FEATURE_NAMES } from "@/core/pack-schema";
import type { FeatureVector } from "@/core/pack-schema";
import { isOfflineReady } from "@/components/ServiceWorkerRegister";

/**
 * /debug — developer check for camera + Face Landmarker (Step 5).
 * Shows the mirrored camera, the live 14 blendshape-derived values,
 * their sum (expressiveness), and the frame-loop FPS.
 */

type DebugStatus = "idle" | "starting" | "running" | "error";

export default function DebugPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraRef = useRef<CameraService | null>(null);
  const faceRef = useRef<FaceService | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const framesRef = useRef<number>(0);
  const fpsWindowStartRef = useRef<number>(0);

  const [status, setStatus] = useState<DebugStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [vector, setVector] = useState<FeatureVector | null>(null);
  const [faceFound, setFaceFound] = useState<boolean>(false);
  const [fps, setFps] = useState<number>(0);
  const [delegateNote, setDelegateNote] = useState<string>("");
  const audioRef = useRef<AudioService | null>(null);
  const [audioMuted, setAudioMuted] = useState(false);
  const [audioMessage, setAudioMessage] = useState<string>("");
  const [offlineReady, setOfflineReady] = useState(false);

  useEffect(() => {
    const check = () => setOfflineReady(isOfflineReady());
    check();
    const id = window.setInterval(check, 2000);
    return () => window.clearInterval(id);
  }, []);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const stopAll = useCallback(() => {
    stopLoop();
    cameraRef.current?.stop();
    faceRef.current?.close();
    if (videoRef.current) videoRef.current.srcObject = null;
    setVector(null);
    setFaceFound(false);
    setFps(0);
  }, [stopLoop]);

  useEffect(() => {
    return () => stopAll();
  }, [stopAll]);

  const start = useCallback(async () => {
    setStatus("starting");
    setErrorMessage("");
    setDelegateNote("");
    try {
      const camera = new CameraService();
      const face = new FaceService();
      cameraRef.current = camera;
      faceRef.current = face;

      const handle = await camera.start();
      const video = videoRef.current;
      if (!video) throw new Error("Video element missing.");
      video.srcObject = handle.stream;
      await video.play().catch(() => undefined);
      handle.onEnded(() => {
        setErrorMessage("Camera stream ended (device disconnected?). Press Start to retry.");
        stopLoop();
        setStatus("error");
      });

      const runner = await face.load({ preferGpu: true });
      setDelegateNote("Face model loaded (GPU preferred, CPU fallback).");
      void runner;

      setStatus("running");
      framesRef.current = 0;
      fpsWindowStartRef.current = performance.now();
      lastTimeRef.current = performance.now();

      const tick = () => {
        const v = videoRef.current;
        if (!v || v.readyState < 2) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        const now = performance.now();
        const vec = faceRef.current?.detectForVideo(v, now) ?? null;
        setVector(vec);
        setFaceFound(vec !== null);

        framesRef.current += 1;
        const elapsed = now - fpsWindowStartRef.current;
        if (elapsed >= 500) {
          setFps(Math.round((framesRef.current * 1000) / elapsed));
          framesRef.current = 0;
          fpsWindowStartRef.current = now;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopAll();
      setStatus("error");
      if (err instanceof CameraError) {
        setErrorMessage(err.message);
      } else if (err instanceof FaceError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Something went wrong starting the debug camera. Please try again.");
      }
    }
  }, [stopAll, stopLoop]);

  const sum = vector ? vector.reduce((acc, x) => acc + x, 0) : 0;

  return (
    <main style={{ padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <h1>Debug — camera + face values</h1>
      <p>
        Mirrored camera (this is only a transform — MediaPipe sees the true frame), live 14-feature
        vector, sum and FPS. Nothing leaves this device.
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button
          type="button"
          onClick={start}
          disabled={status === "starting" || status === "running"}
        >
          {status === "starting" ? "Starting…" : "Start"}
        </button>
        <button
          type="button"
          onClick={() => {
            stopAll();
            setStatus("idle");
          }}
          disabled={status === "idle"}
        >
          Stop
        </button>
        <span aria-live="polite">
          Status: {status}
          {status === "running" ? ` · ${fps} fps · ${faceFound ? "face found" : "no face"}` : ""}
        </span>
      </div>

      {errorMessage ? (
        <p role="alert" style={{ color: "#b00020" }}>
          {errorMessage}
        </p>
      ) : null}
      {delegateNote ? <p>{delegateNote}</p> : null}

      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          width: 480,
          maxWidth: "100%",
          transform: "scaleX(-1)",
          background: "#111",
          borderRadius: 8,
        }}
      />

      <h2>Live 14 values (sum {sum.toFixed(2)})</h2>
      <table style={{ borderCollapse: "collapse", minWidth: 320 }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left", paddingRight: 16 }}>Feature</th>
            <th style={{ textAlign: "left" }}>Value</th>
          </tr>
        </thead>
        <tbody>
          {FEATURE_NAMES.map((name, i) => (
            <tr key={name}>
              <td style={{ paddingRight: 16 }}>{name}</td>
              <td>{vector ? vector[i]?.toFixed(3) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Sum row: {vector ? sum.toFixed(3) : "—"} (neutral faces stay below ~0.9.)</p>
      <p aria-live="polite">
        Offline ready:{" "}
        <strong>
          {offlineReady
            ? "yes — service worker active, hard reload works offline"
            : "not yet (load once online, then reload)"}
        </strong>
      </p>

      <h2>Audio (Step 7)</h2>
      <p style={{ maxWidth: 640 }}>
        One persistent element, unlocked by the Start gesture above. Play a sample clip, mute, or
        stop. Clips never overlap.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        {["shocked", "laughing", "angry", "sad"].map((id) => (
          <button
            key={id}
            type="button"
            onClick={async () => {
              if (!audioRef.current) audioRef.current = new AudioService();
              const svc = audioRef.current;
              await svc.unlock();
              setAudioMessage(`Playing ${id}…`);
              try {
                await svc.play(`/api/media/sample/${id}.wav`);
                setAudioMessage(`Finished ${id}.`);
              } catch (err) {
                setAudioMessage(err instanceof Error ? err.message : "Audio failed.");
              }
            }}
          >
            Play {id}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            if (!audioRef.current) audioRef.current = new AudioService();
            const next = audioRef.current.toggleMuted();
            setAudioMuted(next);
            setAudioMessage(next ? "Muted." : "Unmuted.");
          }}
        >
          {audioMuted ? "Unmute" : "Mute"}
        </button>
        <button
          type="button"
          onClick={() => {
            audioRef.current?.stop();
            setAudioMessage("Stopped.");
          }}
        >
          Stop
        </button>
      </div>
      {audioMessage ? (
        <p aria-live="polite" style={{ marginTop: 4 }}>
          {audioMessage}
        </p>
      ) : null}
    </main>
  );
}
