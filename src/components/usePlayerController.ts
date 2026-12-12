"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { initialMachineState, reduce, type MachineState, type PlayerEvent } from "@/core/machine";
import {
  distance,
  expressiveness,
  matchPercentFor,
  pickMeme,
  prepareVector,
  rankMemes,
} from "@/core/matcher";
import {
  selectTrackedFace,
  type DetectedFaceCandidate,
  type NormalizedBounds,
} from "@/core/face-selection";
import type { FeatureVector, Meme } from "@/core/pack-schema";
import type { Settings } from "@/core/settings";
import { AudioService } from "@/services/audio";
import { CameraService, CameraError } from "@/services/camera";
import { FaceService } from "@/services/face";
import { loadPack, type LoadedPack } from "@/services/pack-client";

/**
 * Player controller (PROJECT §5/§8): owns timers + side effects, components
 * stay presentational. The pure reducer in core/machine.ts decides state;
 * this hook executes its actions (camera, model, pack, audio, timers)
 * and feeds FRAME vectors in.
 *
 * Flow: intro → requestingCamera → loadingModel (pack in parallel) → ready
 * → holding → revealing → cooldown → ready. See docs/state-machine.md.
 *
 * Implementation notes (React 19 lint): refs are written only inside
 * callbacks/effects (never during render). The revealed meme is derived
 * from `machine.ctx.currentMemeId` — no effect-synced mirror state.
 */

export interface PlayerView {
  machine: MachineState;
  state: MachineState["state"];
  /** Currently revealed meme (revealing/cooldown), else null. */
  currentMeme: Meme | null;
  matchPercent: number;
  /** 0..1 hold progress while holding, else null. */
  holdProgress: number | null;
  facePresent: boolean;
  /** Bounds of the tracked face for the gold box; null when none/attract. */
  trackedBounds: NormalizedBounds | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  muted: boolean;
  toggleMute: () => void;
  start: () => void;
  /** Back out of a loading screen to the intro (timeout escape hatch). */
  cancel: () => void;
  retry: () => void;
  pack: LoadedPack | null;
  settings: Settings | null;
  liveVector: FeatureVector | null;
  /** Nearest 3 memes for the debug overlay (admin only, Step 12). */
  nearestDebug: Array<{ id: string; title: string; distance: number }>;
}

export const HINT_ROTATE_MS = 6000;

/** Loader timeouts (the "Start does nothing" hangs): a permission prompt
 * left unanswered, a stalled model download, or a slow pack fetch now
 * resolves to the matching error screen instead of spinning forever. */
export const CAMERA_TIMEOUT_MS = 15_000;
export const MODEL_TIMEOUT_MS = 30_000;
export const PACK_TIMEOUT_MS = 20_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = window.setTimeout(
      () => reject(new Error(`${label} timed out after ${ms} ms`)),
      ms,
    );
    promise.then(
      (v) => {
        window.clearTimeout(id);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(id);
        reject(e);
      },
    );
  });
}

export function usePlayerController(kiosk: boolean): PlayerView {
  const [machine, setMachine] = useState<MachineState>(() => initialMachineState({ kiosk }));
  const [loadedPack, setLoadedPack] = useState<LoadedPack | null>(null);
  const [matchPercent, setMatchPercent] = useState(0);
  const [holdProgress, setHoldProgress] = useState<number | null>(null);
  const [facePresent, setFacePresent] = useState(false);
  const [trackedBounds, setTrackedBounds] = useState<NormalizedBounds | null>(null);
  const [muted, setMuted] = useState(false);
  const [liveVector, setLiveVector] = useState<FeatureVector | null>(null);

  // Mutable controller internals (services, timers, hold bookkeeping).
  // Written in callbacks/effects only — never during render.
  const machineRef = useRef<MachineState>(machine);
  const loadedPackRef = useRef<LoadedPack | null>(null);
  const settingsRef = useRef<Settings | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraRef = useRef<CameraService | null>(null);
  const faceRef = useRef<FaceService | null>(null);
  const audioRef = useRef<AudioService | null>(null);
  const rafRef = useRef<number | null>(null);
  const documentVisibleRef = useRef(true);
  const anchorRef = useRef<FeatureVector | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const smoothedRef = useRef<FeatureVector | null>(null);
  const recentRef = useRef<string[]>([]);
  const timersRef = useRef<{ cooldown: number | null; idle: number | null }>({
    cooldown: null,
    idle: null,
  });
  // The live camera stream, kept across renders so it can be (re)attached
  // whenever the <video> element mounts (see attach effect below). This is
  // the fix for "black video after granting permission": getUserMedia often
  // resolves while the player is still on a loading screen with no <video>
  // in the DOM, so attaching there silently dropped the stream.
  const activeStreamRef = useRef<MediaStream | null>(null);
  // Baseline calibration (matcher v2): running average of calm/ready
  // frames = the visitor's resting face. Accumulates only while the face
  // is below the expressiveness gate in ready/attract; frozen otherwise.
  const baselineRef = useRef<FeatureVector | null>(null);
  const baselineSamplesRef = useRef(0);
  // Last tracked face bounds (selection hysteresis across frames/people).
  const trackedBoundsRef = useRef<NormalizedBounds | null>(null);
  // Bumped on every start/cancel/retry: a loader that resolves after the
  // user cancelled (or after a timeout already failed the flow) must not
  // dispatch into a state it no longer belongs to.
  const generationRef = useRef(0);

  const settings = loadedPack?.settings ?? null;

  const clearTimer = useCallback((key: "cooldown" | "idle") => {
    const id = timersRef.current[key];
    if (id !== null) {
      window.clearTimeout(id);
      timersRef.current[key] = null;
    }
  }, []);

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) audioRef.current = new AudioService();
    return audioRef.current;
  }, []);

  const stopFrameLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  /* ---------------- service starters (hoisted via refs) ---------------- */

  const startCameraRef = useRef<() => Promise<void>>(async () => undefined);
  const startModelRef = useRef<() => Promise<void>>(async () => undefined);
  const startPackLoadRef = useRef<() => Promise<void>>(async () => undefined);
  const playMemeRef = useRef<(meme: Meme) => Promise<void>>(async () => undefined);
  const startFrameLoopRef = useRef<() => void>(() => undefined);
  const dispatchRef = useRef<(event: PlayerEvent) => void>(() => undefined);

  const startCamera = useCallback(async () => {
    const gen = generationRef.current;
    const camera = new CameraService();
    cameraRef.current = camera;
    try {
      const handle = await withTimeout(camera.start(), CAMERA_TIMEOUT_MS, "camera");
      if (generationRef.current !== gen) {
        // Cancelled (or superseded) while waiting: release the camera we
        // just acquired and dispatch nothing.
        handle.stop();
        return;
      }
      // Keep the stream alive across renders; the attach effect below puts
      // it on the <video> whenever that element is mounted (it is NOT
      // mounted during requestingCamera/loadingModel screens).
      activeStreamRef.current = handle.stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = handle.stream;
        await video.play().catch(() => undefined);
      }
      handle.onEnded(() => {
        // Stream died (unplugged/revoked): stop the loop and surface the
        // camera-denied screen so the stall staff can fix + Retry (§9).
        activeStreamRef.current = null;
        stopFrameLoop();
        cameraRef.current?.stop();
        const m = machineRef.current;
        if (m.state === "ready" || m.state === "holding" || m.state === "revealing") {
          const errState: MachineState = { state: "errCameraDenied", ctx: m.ctx, actions: [] };
          machineRef.current = errState;
          setMachine(errState);
        }
      });
      dispatchRef.current({ type: "CAMERA_OK" });
    } catch (err) {
      if (generationRef.current !== gen) return;
      if (err instanceof CameraError) {
        if (err.kind === "denied" || err.kind === "unknown")
          dispatchRef.current({ type: "CAMERA_DENIED" });
        else dispatchRef.current({ type: "CAMERA_MISSING" });
      } else {
        dispatchRef.current({ type: "CAMERA_DENIED" });
      }
    }
  }, [stopFrameLoop]);

  const startModel = useCallback(async () => {
    const gen = generationRef.current;
    const face = new FaceService();
    faceRef.current = face;
    try {
      await withTimeout(face.load({ preferGpu: true }), MODEL_TIMEOUT_MS, "model");
      if (generationRef.current !== gen) return;
      dispatchRef.current({ type: "MODEL_OK" });
    } catch {
      if (generationRef.current !== gen) return;
      dispatchRef.current({ type: "MODEL_FAIL" });
    }
  }, []);

  const startPackLoad = useCallback(async () => {
    const gen = generationRef.current;
    try {
      const loaded = await withTimeout(loadPack(), PACK_TIMEOUT_MS, "pack");
      if (generationRef.current !== gen) return;
      loadedPackRef.current = loaded;
      settingsRef.current = loaded.settings;
      setLoadedPack(loaded);
      ensureAudio().prefetch(
        loaded.pack.memes.slice(0, 5).map((m) => loaded.mediaUrl(m.audio.src)),
      );
      dispatchRef.current({ type: "PACK_OK" });
    } catch {
      if (generationRef.current !== gen) return;
      dispatchRef.current({ type: "PACK_FAIL" });
    }
  }, [ensureAudio]);

  const playMeme = useCallback(
    async (meme: Meme) => {
      const loaded = loadedPackRef.current;
      if (!loaded) return;
      const svc = ensureAudio();
      recentRef.current = [meme.id, ...recentRef.current.filter((id) => id !== meme.id)].slice(
        0,
        32,
      );
      try {
        await svc.play(loaded.mediaUrl(meme.audio.src));
      } catch {
        // Audio failure must never block the reveal flow: treat as ended.
      }
      dispatchRef.current({ type: "AUDIO_ENDED" });
    },
    [ensureAudio],
  );

  /* ---------------- frame handling ---------------- */

  const handleFrame = useCallback((raw: FeatureVector | null) => {
    const s = settingsRef.current;
    const m = machineRef.current;
    if (!s) {
      setLiveVector(raw);
      setFacePresent(raw !== null);
      return;
    }

    if (!raw) {
      smoothedRef.current = null;
      setLiveVector(null);
      setFacePresent(false);
      if (m.state === "holding") {
        anchorRef.current = null;
        holdStartRef.current = null;
        setHoldProgress(null);
      }
      dispatchRef.current({ type: "FRAME", vector: null });
      return;
    }

    // Baseline calibration (matcher v2): while in ready/attract and the
    // face is calm (sum below the gate on the RAW vector), fold this frame
    // into the running resting-face average. Once the visitor pulls a
    // face, the baseline freezes at their neutral.
    const rawSum = expressiveness(raw);
    if (
      s.baselineCalibration > 0 &&
      rawSum < s.minExpressiveness &&
      (m.state === "ready" || m.state === "attract")
    ) {
      const n = baselineSamplesRef.current;
      const prev = baselineRef.current;
      baselineRef.current = prev ? raw.map((v, i) => ((prev[i] ?? 0) * n + v) / (n + 1)) : [...raw];
      baselineSamplesRef.current = n + 1;
    }

    const prepared = prepareVector(smoothedRef.current, raw, s, baselineRef.current);
    smoothedRef.current = prepared;
    setLiveVector(prepared);
    setFacePresent(true);

    const expressive = expressiveness(prepared) >= s.minExpressiveness;
    if (!expressive) {
      if (m.state === "holding") {
        anchorRef.current = null;
        holdStartRef.current = null;
        setHoldProgress(null);
      }
      dispatchRef.current({ type: "FRAME", vector: null });
      return;
    }

    if (m.state === "ready" || m.state === "attract" || m.state === "cooldown") {
      anchorRef.current = [...prepared];
      holdStartRef.current = performance.now();
      setHoldProgress(0);
      dispatchRef.current({ type: "FRAME", vector: prepared });
      return;
    }

    if (m.state === "holding") {
      const anchor = anchorRef.current;
      const startAt = holdStartRef.current;
      if (!anchor || startAt === null) {
        anchorRef.current = [...prepared];
        holdStartRef.current = performance.now();
        setHoldProgress(0);
        return;
      }
      if (distance(prepared, anchor, s) > s.stableTolerance) {
        anchorRef.current = [...prepared];
        holdStartRef.current = performance.now();
        setHoldProgress(0);
        return;
      }
      const elapsed = performance.now() - startAt;
      const progress = s.holdMs > 0 ? Math.min(1, elapsed / s.holdMs) : 1;
      setHoldProgress(progress);
      if (progress >= 1) {
        const loaded = loadedPackRef.current;
        if (loaded) {
          const meme = pickMeme(prepared, loaded.pack.memes, s, {
            recentIds: recentRef.current,
          });
          if (meme) {
            const nearestDist = distance(prepared, meme.signature, s);
            setMatchPercent(matchPercentFor(nearestDist, s.maxDistance));
            setHoldProgress(null);
            anchorRef.current = null;
            holdStartRef.current = null;
            dispatchRef.current({ type: "MATCHED", meme: { id: meme.id } });
            return;
          }
        }
        // No meme within maxDistance: keep holding — exaggerate more.
      }
    }
    // revealing: frames ignored by the reducer; view still updated above.
  }, []);

  const startFrameLoop = useCallback(() => {
    stopFrameLoop();
    const tick = () => {
      rafRef.current = requestAnimationFrame(tick);
      if (!documentVisibleRef.current) return; // tab-hidden pause (Step 9)
      const video = videoRef.current;
      const face = faceRef.current;
      if (!video || !face || video.readyState < 2) return;
      // Crowded-stall face selection: MediaPipe may return up to 3 faces.
      // Select ONE tracked face (hysteresis prevents flicker between
      // people) and feed only its vector to the matcher; draw its box.
      const detected = face.detectFacesForVideo(video, performance.now());
      const candidates: DetectedFaceCandidate<FeatureVector>[] = detected
        .filter((f) => f.bounds)
        .map((f) => ({ bounds: f.bounds!, payload: f.vector }));
      const selected =
        candidates.length > 0 ? selectTrackedFace(candidates, trackedBoundsRef.current) : null;
      const vec = selected?.payload ?? detected[0]?.vector ?? null;

      if (selected?.bounds) {
        trackedBoundsRef.current = selected.bounds;
        setTrackedBounds(selected.bounds);
      } else {
        trackedBoundsRef.current = null;
        setTrackedBounds(null);
      }

      if (machineRef.current.state === "attract") {
        const s = settingsRef.current;
        if (vec && (!s || expressiveness(vec) >= 0.15)) handleFrame(vec);
        return;
      }
      handleFrame(vec);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [handleFrame, stopFrameLoop]);

  /* ---------------- dispatch ---------------- */

  const dispatch = useCallback(
    (event: PlayerEvent) => {
      const prev = machineRef.current;
      const next = reduce(prev, event, { kiosk });
      machineRef.current = next;
      setMachine(next);
      for (const action of next.actions) {
        switch (action.type) {
          case "requestCamera":
            void startCameraRef.current();
            break;
          case "loadModel":
            void startModelRef.current();
            break;
          case "loadPack":
            void startPackLoadRef.current();
            break;
          case "startFrames":
            startFrameLoopRef.current();
            break;
          case "stopFrames":
            stopFrameLoop();
            break;
          case "resetHold":
            anchorRef.current = null;
            holdStartRef.current = null;
            setHoldProgress(null);
            break;
          case "playMemeAudio": {
            const meme = loadedPackRef.current?.pack.memes.find((mm) => mm.id === action.memeId);
            if (meme) void playMemeRef.current(meme);
            break;
          }
          case "stopAudio":
            audioRef.current?.stop();
            break;
          case "startCooldown": {
            clearTimer("cooldown");
            timersRef.current.cooldown = window.setTimeout(() => {
              dispatchRef.current({ type: "COOLDOWN_DONE" });
            }, settingsRef.current?.cooldownMs ?? 800);
            break;
          }
          case "startIdleTimer": {
            clearTimer("idle");
            timersRef.current.idle = window.setTimeout(() => {
              dispatchRef.current({ type: "IDLE_TIMEOUT" });
            }, settingsRef.current?.idleResetMs ?? 20_000);
            break;
          }
          case "cancelIdleTimer":
            clearTimer("idle");
            break;
        }
      }
    },
    [clearTimer, kiosk, stopFrameLoop],
  );

  /* ---------------- wire refs in an effect (never during render) ---------------- */

  useEffect(() => {
    startCameraRef.current = startCamera;
    startModelRef.current = startModel;
    startPackLoadRef.current = startPackLoad;
    playMemeRef.current = playMeme;
    startFrameLoopRef.current = startFrameLoop;
    dispatchRef.current = dispatch;
  }, [startCamera, startModel, startPackLoad, playMeme, startFrameLoop, dispatch]);

  /* Attach the live stream whenever <video> mounts (entering the stage).
     Runs after every state change; cheap no-op when already attached.
     This is what fixes the black-video-after-permission bug: the stream
     is acquired during requestingCamera (no <video> in DOM yet) and must
     be attached when ready/holding/revealing/cooldown first render it. */
  useEffect(() => {
    const video = videoRef.current;
    const stream = activeStreamRef.current;
    if (!video || !stream) return;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
      void video.play().catch(() => undefined);
    }
  }, [machine.state]);

  /* ---------------- public controls ---------------- */

  const start = useCallback(() => {
    void ensureAudio().unlock(); // must happen in the click gesture
    const m = machineRef.current;
    if (m.state === "boot" || m.state === "intro" || m.state === "attract") {
      generationRef.current += 1; // fresh generation for this run's loaders
      dispatchRef.current({ type: "START" });
    } else {
      // Loud, not silent: a Start click that does nothing is a bug report
      // waiting to happen. (Expected cases: double-click while loading.)
      console.warn(`[meme-matcher] Start ignored in state "${m.state}"`);
    }
  }, [ensureAudio]);

  const cancel = useCallback(() => {
    generationRef.current += 1; // invalidate in-flight loaders
    cameraRef.current?.stop();
    activeStreamRef.current = null;
    stopFrameLoop();
    dispatchRef.current({ type: "CANCEL" });
  }, [stopFrameLoop]);

  const retry = useCallback(() => {
    void ensureAudio().unlock();
    generationRef.current += 1;
    dispatchRef.current({ type: "RETRY" });
  }, [ensureAudio]);

  const toggleMute = useCallback(() => {
    setMuted(ensureAudio().toggleMuted());
  }, [ensureAudio]);

  /* ---------------- lifecycle ---------------- */

  useEffect(() => {
    const onVis = () => {
      documentVisibleRef.current = !document.hidden;
      if (document.hidden) {
        stopFrameLoop(); // tab-hidden pause (Step 9)
      } else {
        const st = machineRef.current.state;
        if (st === "ready" || st === "holding" || st === "attract") startFrameLoopRef.current();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [stopFrameLoop]);

  useEffect(() => {
    return () => {
      stopFrameLoop();
      clearTimer("cooldown");
      clearTimer("idle");
      activeStreamRef.current = null;
      cameraRef.current?.stop();
      faceRef.current?.close();
      audioRef.current?.dispose();
    };
  }, [clearTimer, stopFrameLoop]);

  /* ---------------- derived view ---------------- */

  const nearestDebug = useMemo<PlayerView["nearestDebug"]>(() => {
    if (!liveVector || !loadedPack || !settings) return [];
    return rankMemes(liveVector, loadedPack.pack.memes, settings)
      .slice(0, 3)
      .map((s) => ({
        id: s.meme.id,
        title: (s.meme as Meme).title ?? s.meme.id,
        distance: s.distance,
      }));
  }, [liveVector, loadedPack, settings]);

  const currentMeme = useMemo<Meme | null>(() => {
    const id = machine.ctx.currentMemeId;
    if (!id || !loadedPack) return null;
    if (machine.state !== "revealing" && machine.state !== "cooldown") return null;
    return loadedPack.pack.memes.find((mm) => mm.id === id) ?? null;
  }, [machine.ctx.currentMemeId, machine.state, loadedPack]);

  return useMemo<PlayerView>(
    () => ({
      machine,
      state: machine.state,
      currentMeme,
      matchPercent,
      holdProgress: machine.state === "holding" ? holdProgress : null,
      facePresent,
      trackedBounds: machine.state === "attract" ? null : trackedBounds,
      videoRef,
      muted,
      toggleMute,
      start,
      cancel,
      retry,
      pack: loadedPack,
      settings,
      liveVector,
      nearestDebug,
    }),
    [
      machine,
      currentMeme,
      matchPercent,
      holdProgress,
      facePresent,
      trackedBounds,
      muted,
      toggleMute,
      start,
      cancel,
      retry,
      loadedPack,
      settings,
      liveVector,
      nearestDebug,
    ],
  );
}
