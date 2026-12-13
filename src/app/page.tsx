"use client";

import { useEffect, useState } from "react";
import { ErrorScreen } from "@/components/ErrorScreen";
import { MuteButton } from "@/components/MuteButton";
import { RevealPanel } from "@/components/RevealPanel";
import { ScreenAttract } from "@/components/ScreenAttract";
import { ScreenIntro } from "@/components/ScreenIntro";
import { ScreenLoading } from "@/components/ScreenLoading";
import { StatusLine } from "@/components/StatusLine";
import { VideoPanel } from "@/components/VideoPanel";
import { DebugOverlay } from "@/components/DebugOverlay";
import { HINT_ROTATE_MS, usePlayerController } from "@/components/usePlayerController";
import { isErrorState } from "@/core/machine";
import { detectLocale, getMessages, type Locale } from "@/services/i18n";
import { WakeLock, enterFullscreen, installKioskChrome } from "@/services/kiosk";

/**
 * Player shell (PROJECT §10). All logic lives in usePlayerController +
 * core/machine; this file only picks which screen to show.
 * Keyboard: Space/Enter start, M mute, F fullscreen (§10).
 */
export default function HomePage() {
  // Lazy initializers read browser globals once (client-only page);
  // no effect-synced state (React 19 lint: set-state-in-effect).
  const [locale, setLocale] = useState<Locale>(() => detectLocale());
  const [kiosk] = useState<boolean>(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("kiosk") === "1",
  );
  const [hintIndex, setHintIndex] = useState(0);
  const [debugOpen, setDebugOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  // Debug overlay (Step 12): only with an admin session. Probe cheaply
  // via a HEAD-ish GET that 401s without a session (proxy enforces it).
  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/pack", { method: "GET" })
      .then((res) => {
        if (!cancelled && res.ok) setIsAdmin(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const messages = getMessages(locale);
  const player = usePlayerController(kiosk);
  const { state } = player;

  // Kiosk chrome (Step 13): while ?kiosk=1 is active, suppress cursor
  // (after 3 s idle), text selection and the context menu on the stage.
  // Cleanup runs on leaving kiosk/unmount. Fullscreen + wake lock are
  // acquired inside the Start gesture (see handleStart below) because
  // browsers require a user activation.
  useEffect(() => {
    if (!kiosk) return;
    const el = document.querySelector<HTMLElement>(".screen-player");
    if (!el) return;
    const cleanup = installKioskChrome(el);
    const lock = new WakeLock();
    void lock.acquire();
    const onVis = () => {
      if (!document.hidden) void lock.refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      void lock.release();
      cleanup();
    };
  }, [kiosk, state]);

  // Rotating hints in ready (every 6 s, PROJECT §10).
  useEffect(() => {
    if (state !== "ready") return;
    const id = window.setInterval(() => {
      setHintIndex((i) => (i + 1) % Math.max(1, messages.hintRotate.length));
    }, HINT_ROTATE_MS);
    return () => window.clearInterval(id);
  }, [state, messages.hintRotate.length]);

  // Keyboard controls.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      const onButton = target?.closest("button");
      if (e.key === "m" || e.key === "M") {
        if (!onButton || target?.tagName !== "INPUT") player.toggleMute();
      } else if ((e.key === "d" || e.key === "D") && isAdmin) {
        setDebugOpen((open) => !open);
      } else if (e.key === "f" || e.key === "F") {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        else void document.documentElement.requestFullscreen().catch(() => undefined);
      } else if ((e.key === " " || e.key === "Enter") && !onButton) {
        if (state === "intro" || state === "boot" || state === "attract") {
          e.preventDefault();
          player.start();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [player, state, isAdmin]);

  if (isErrorState(state)) {
    return <ErrorScreen state={state} messages={messages} onRetry={player.retry} />;
  }

  const handleStart = () => {
    if (kiosk) void enterFullscreen();
    player.start();
  };

  if (state === "boot" || state === "intro") {
    return (
      <ScreenIntro
        messages={messages}
        locale={locale}
        onStart={handleStart}
        onLocaleChange={setLocale}
      />
    );
  }

  if (state === "requestingCamera") {
    return (
      <ScreenLoading
        message={messages.loadingCamera}
        onCancel={player.cancel}
        cancelLabel={messages.cancel}
      />
    );
  }

  if (state === "loadingModel") {
    return (
      <ScreenLoading
        message={messages.loadingModel}
        onCancel={player.cancel}
        cancelLabel={messages.cancel}
      />
    );
  }

  if (state === "attract") {
    return <ScreenAttract messages={messages} onStart={handleStart} />;
  }

  // ready / holding / revealing / cooldown — the game stage.
  const statusText =
    state === "holding"
      ? messages.holdStatus
      : state === "revealing"
        ? messages.revealedStatus
        : state === "cooldown"
          ? messages.cooldownStatus
          : messages.readyStatus;

  const hint =
    state === "ready"
      ? (messages.hintRotate[hintIndex % messages.hintRotate.length] ?? "")
      : state === "holding"
        ? messages.holdHint
        : "";

  const showReveal =
    (state === "revealing" || state === "cooldown") && player.currentMeme && player.pack;

  return (
    <main className={`screen screen-player${kiosk ? " kiosk" : ""}`}>
      <div className="player-stage">
        <VideoPanel
          videoRef={player.videoRef}
          holdProgress={player.holdProgress}
          facePresent={player.facePresent}
          trackedBounds={player.trackedBounds}
        />
        {showReveal ? (
          <RevealPanel
            meme={player.currentMeme!}
            imageUrl={player.pack!.mediaUrl(player.currentMeme!.image.src)}
            matchPercent={player.matchPercent}
            matchLabel={messages.matchLabel}
          />
        ) : (
          <section className="panel reveal-placeholder" aria-hidden="true">
            <span className="attract-pulse">🎭</span>
          </section>
        )}
      </div>
      <div className="player-footer">
        <StatusLine text={statusText} />
        {hint ? <p className="hint-line">{hint}</p> : null}
        <MuteButton
          muted={player.muted}
          onToggle={player.toggleMute}
          labels={{ mute: messages.mute, unmute: messages.unmute }}
        />
      </div>
      {isAdmin && debugOpen ? (
        <DebugOverlay
          vector={player.liveVector}
          nearest={player.nearestDebug}
          holdProgress={player.holdProgress}
          attributes={player.liveAttributes}
        />
      ) : null}
    </main>
  );
}
