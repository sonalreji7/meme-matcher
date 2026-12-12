import type { PlayerState } from "@/core/machine";
import type { Messages } from "@/services/i18n";

export interface ErrorCopy {
  title: string;
  cause: string;
  fix: string;
}

/**
 * Plain-language error content per error state (PROJECT §9/§10):
 * icon + one sentence on what happened + one step to fix + Retry.
 * Camera-denied explains how to re-allow it in the browser.
 */
export function errorCopyFor(state: PlayerState, messages: Messages): ErrorCopy {
  switch (state) {
    case "errCameraDenied":
      return {
        title: "Camera blocked",
        cause: "Your browser said no to the camera, so we can't see your face.",
        fix: "In Chrome: click the camera icon in the address bar → Allow → then press Retry. (Safari: Settings → Websites → Camera → Allow.)",
      };
    case "errCameraMissing":
      return {
        title: "No camera found",
        cause: "This device doesn't seem to have a working camera.",
        fix: "Plug in a webcam (or check it's enabled in system settings), then press Retry.",
      };
    case "errModel":
      return {
        title: "Face reader didn't load",
        cause: "The on-device face model failed to start.",
        fix: "Press Retry. If it keeps failing, reload the page on a stronger connection once.",
      };
    case "errPack":
      return {
        title: "Memes didn't load",
        cause: "The meme library couldn't be read.",
        fix: "Press Retry. On the stall laptop, check the pack folder is in place.",
      };
    case "errUnsupported":
      return {
        title: "Browser not supported",
        cause: "This browser can't run the camera game (it needs camera + WebAssembly).",
        fix: "Open this page in a recent Chrome, Edge, Firefox, or Safari on HTTPS.",
      };
    case "errOffline":
      return {
        title: "You're offline",
        cause: "The game needs one online load before it can run fully offline.",
        fix: "Reconnect, reload once, then it works without internet. Press Retry.",
      };
    default:
      return {
        title: "Something went wrong",
        cause: "An unexpected problem stopped the game.",
        fix: messages.retry ? "Press Retry to try again." : "Please try again.",
      };
  }
}

const ICONS: Partial<Record<PlayerState, string>> = {
  errCameraDenied: "🚫",
  errCameraMissing: "📷",
  errModel: "🧠",
  errPack: "🃏",
  errUnsupported: "🌐",
  errOffline: "📴",
};

interface ErrorScreenProps {
  state: PlayerState;
  messages: Messages;
  onRetry: () => void;
}

/** Every failure has a plain-language screen with a next step. No blank screens, no alerts (§2). */
export function ErrorScreen({ state, messages, onRetry }: ErrorScreenProps) {
  const copy = errorCopyFor(state, messages);
  return (
    <main className="screen screen-error" role="alert">
      <span className="error-icon" aria-hidden="true">
        {ICONS[state] ?? "⚠️"}
      </span>
      <h1>{copy.title}</h1>
      <p className="error-cause">{copy.cause}</p>
      <p className="error-fix">{copy.fix}</p>
      <button type="button" className="start-button" onClick={onRetry} autoFocus>
        {messages.retry}
      </button>
    </main>
  );
}
