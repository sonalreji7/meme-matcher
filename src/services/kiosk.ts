/**
 * Kiosk helpers (PROJECT.md §10, Step 13). Browser-only, best-effort:
 * fullscreen, screen wake lock, cursor/selection/context-menu handling.
 * The ?kiosk=1 flag itself lives in the player page; this module owns
 * the imperative bits so the controller stays declarative.
 */

export function isKioskUrl(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("kiosk") === "1";
}

/** Enter fullscreen (must be called from a user gesture). Resolves false on failure. */
export async function enterFullscreen(el: Element = document.documentElement): Promise<boolean> {
  try {
    if (document.fullscreenElement) return true;
    await el.requestFullscreen();
    return !!document.fullscreenElement;
  } catch {
    return false;
  }
}

export async function exitFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
  } catch {
    // fullscreen is best-effort on the stall laptop
  }
}

/** Screen wake lock: keeps the display on during unattended attract/idle. */
export class WakeLock {
  private sentinel: WakeLockSentinel | null = null;
  private releasedHandler: (() => void) | null = null;

  get active(): boolean {
    return this.sentinel !== null;
  }

  /** Request the lock. Resolves false when unavailable (older browser). */
  async acquire(): Promise<boolean> {
    if (!("wakeLock" in navigator)) return false;
    if (this.sentinel) return true;
    try {
      this.sentinel = await navigator.wakeLock.request("screen");
      this.releasedHandler = () => {
        this.sentinel = null;
      };
      this.sentinel.addEventListener("release", this.releasedHandler);
      return true;
    } catch {
      return false;
    }
  }

  /** Re-acquire after the browser auto-releases (tab hidden → visible). */
  async refresh(): Promise<void> {
    if (!this.sentinel) await this.acquire();
  }

  async release(): Promise<void> {
    if (!this.sentinel) return;
    try {
      if (this.releasedHandler) this.sentinel.removeEventListener("release", this.releasedHandler);
      await this.sentinel.release();
    } catch {
      // already released
    }
    this.sentinel = null;
    this.releasedHandler = null;
  }
}

/**
 * Kiosk chrome suppression: hidden cursor after idle, no text selection,
 * context menu disabled — all scoped to the root element while active.
 * Returns a cleanup function. Pure DOM, no React.
 */
export function installKioskChrome(root: HTMLElement): () => void {
  const prevUserSelect = root.style.userSelect;
  const prevCursor = root.style.cursor;
  root.style.userSelect = "none";

  let idleTimer: number | null = null;
  const armCursorHide = () => {
    root.style.cursor = "";
    if (idleTimer !== null) window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      root.style.cursor = "none";
    }, 3000);
  };
  const onMove = () => armCursorHide();
  const onContextMenu = (e: Event) => e.preventDefault();
  const onSelectStart = (e: Event) => e.preventDefault();

  armCursorHide();
  window.addEventListener("pointermove", onMove);
  root.addEventListener("contextmenu", onContextMenu);
  root.addEventListener("selectstart", onSelectStart);

  return () => {
    window.removeEventListener("pointermove", onMove);
    root.removeEventListener("contextmenu", onContextMenu);
    root.removeEventListener("selectstart", onSelectStart);
    if (idleTimer !== null) window.clearTimeout(idleTimer);
    root.style.userSelect = prevUserSelect;
    root.style.cursor = prevCursor;
  };
}
