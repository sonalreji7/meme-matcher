/**
 * Audio service (PROJECT.md §5 Step 7). Browser-only.
 * One persistent HTMLAudioElement reused for all playback — clips never
 * overlap, and the element is unlocked by the first user gesture (Start).
 * Frames/face data never involved: this only plays the meme's audio line.
 */

export type AudioErrorKind = "autoplay" | "load" | "unknown";

export class AudioError extends Error {
  readonly kind: AudioErrorKind;
  override cause?: unknown;

  constructor(kind: AudioErrorKind, message: string, cause?: unknown) {
    super(message);
    this.name = "AudioError";
    this.kind = kind;
    this.cause = cause;
  }
}

export interface AudioServiceOptions {
  /** Factory for the audio element (tests inject a fake). */
  createElement?: () => HTMLAudioElement;
}

export class AudioService {
  private element: HTMLAudioElement | null = null;
  private createElement: () => HTMLAudioElement;
  private muted = false;
  /** Bumped on every play/stop so stale `ended` handlers can't advance twice. */
  private generation = 0;
  private unlocked = false;
  /** In-flight play() so stop()/replay can settle it quietly instead of leaking. */
  private pending: { resolve: () => void; cleanup: () => void } | null = null;

  constructor(options: AudioServiceOptions = {}) {
    this.createElement =
      options.createElement ??
      (() => {
        const el = new Audio();
        el.preload = "auto";
        return el;
      });
  }

  /** Lazily create the one persistent element (created on first gesture). */
  private ensureElement(): HTMLAudioElement {
    if (!this.element) this.element = this.createElement();
    return this.element;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.element) this.element.muted = muted;
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Call from the Start-button gesture so autoplay policies let later
   * play() calls through. Plays a silent priming blip on the shared
   * element, then pauses and rewinds.
   */
  async unlock(): Promise<void> {
    const el = this.ensureElement();
    if (this.unlocked) return;
    try {
      el.muted = true;
      el.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
      await el.play();
      el.pause();
      el.currentTime = 0;
      this.unlocked = true;
    } catch {
      // Still mark attempted; a later real play() will surface typed errors.
      this.unlocked = true;
    } finally {
      el.muted = this.muted;
    }
  }

  /**
   * Play a clip. Resolves when it ends (or is stopped), rejects with a
   * typed AudioError (autoplay / load) so the caller can show a plain-
   * language screen. Never overlaps: any current clip is stopped first.
   */
  /** Resolve (never reject) the in-flight play() promise, if any. */
  private settlePendingQuietly(): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    pending.cleanup();
    pending.resolve();
  }

  play(src: string): Promise<void> {
    const el = this.ensureElement();
    this.stop();
    const gen = ++this.generation;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        el.removeEventListener("ended", onEnded);
        el.removeEventListener("error", onError);
        if (this.pending?.cleanup === cleanup) this.pending = null;
      };
      this.pending = { resolve, cleanup };
      const onEnded = () => {
        if (settled || gen !== this.generation) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onError = () => {
        if (settled || gen !== this.generation) return;
        settled = true;
        cleanup();
        reject(
          new AudioError("load", "The meme's audio could not be loaded.", el.error ?? undefined),
        );
      };
      el.addEventListener("ended", onEnded);
      el.addEventListener("error", onError);

      el.src = src;
      el.muted = this.muted;
      el.currentTime = 0;
      const attempt = el.play();
      if (attempt && typeof attempt.catch === "function") {
        attempt.catch((err: unknown) => {
          if (settled || gen !== this.generation) return;
          settled = true;
          cleanup();
          const name = err instanceof DOMException ? err.name : "";
          if (name === "NotAllowedError") {
            reject(
              new AudioError(
                "autoplay",
                "Audio was blocked by the browser. Tap Start once, then try again.",
                err,
              ),
            );
          } else {
            reject(new AudioError("unknown", "Audio could not be played.", err));
          }
        });
      }
    });
  }

  /** Stop playback. The pending play() promise (if any) resolves quietly. */
  stop(): void {
    this.settlePendingQuietly();
    this.generation++;
    if (this.element) {
      try {
        this.element.pause();
        this.element.currentTime = 0;
      } catch {
        // element may not have a src yet — fine
      }
    }
  }

  /**
   * Warm the HTTP cache for likely next clips without playing them.
   * Fire-and-forget; failures are ignored (prefetch is best-effort).
   */
  prefetch(srcs: readonly string[]): void {
    for (const src of srcs) {
      try {
        const el = this.createElement();
        el.preload = "auto";
        el.src = src;
        // Deliberately no play(). Some browsers need load() to fetch.
        el.load();
      } catch {
        // best effort only
      }
    }
  }

  dispose(): void {
    this.stop();
    this.element = null;
    this.unlocked = false;
  }
}
