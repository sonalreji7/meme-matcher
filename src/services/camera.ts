/**
 * Camera service (PROJECT.md §5 Step 5). Browser-only.
 * Owns getUserMedia, typed errors, and a stop() that releases tracks.
 * No frame ever leaves the device — this module only hands a MediaStream
 * to a <video> element on this page.
 */

export type CameraErrorKind = "denied" | "missing" | "in-use" | "unsupported" | "unknown";

export class CameraError extends Error {
  readonly kind: CameraErrorKind;
  override cause?: unknown;

  constructor(kind: CameraErrorKind, message: string, cause?: unknown) {
    super(message);
    this.name = "CameraError";
    this.kind = kind;
    this.cause = cause;
  }
}

export interface CameraHandle {
  stream: MediaStream;
  /** Stop all tracks and release the camera. Idempotent. */
  stop(): void;
  /** Fires when the stream ends unexpectedly (device unplugged, OS revoked). */
  onEnded(cb: () => void): () => void;
}

export interface CameraOptions {
  /** Facing mode; defaults to "user" (front camera). */
  facingMode?: ConstrainDOMString;
  width?: number;
  height?: number;
}

function mapGetUserMediaError(err: unknown): CameraError {
  if (err instanceof CameraError) return err;
  const name = err instanceof DOMException ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return new CameraError(
        "denied",
        "Camera permission was denied. Allow camera access in your browser and try again.",
        err,
      );
    case "NotFoundError":
    case "DevicesNotFoundError":
      return new CameraError("missing", "No camera was found on this device.", err);
    case "NotReadableError":
    case "AbortError":
      return new CameraError(
        "in-use",
        "The camera is in use by another app. Close it and try again.",
        err,
      );
    case "OverconstrainedError":
      return new CameraError(
        "missing",
        "No camera matches the requested settings (front camera).",
        err,
      );
    default:
      return new CameraError("unknown", "The camera could not be started. Please try again.", err);
  }
}

export class CameraService {
  private handle: CameraHandle | null = null;

  /** True when getUserMedia exists (secure context + supporting browser). */
  static isSupported(): boolean {
    return (
      typeof navigator !== "undefined" &&
      !!navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function"
    );
  }

  /**
   * Start the front camera. Throws a typed CameraError on failure;
   * callers map `kind` to the matching player error state.
   */
  async start(options: CameraOptions = {}): Promise<CameraHandle> {
    if (!CameraService.isSupported()) {
      throw new CameraError(
        "unsupported",
        "This browser does not support camera access (getUserMedia). Try Chrome or Safari on a secure (HTTPS) page.",
      );
    }
    // Release any previous stream first so we never hold two.
    this.stop();

    const constraints: MediaStreamConstraints = {
      audio: false,
      video: {
        facingMode: options.facingMode ?? "user",
        width: options.width ? { ideal: options.width } : undefined,
        height: options.height ? { ideal: options.height } : undefined,
      },
    };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      throw mapGetUserMediaError(err);
    }

    const endedListeners = new Set<() => void>();
    const onTrackEnded = () => {
      for (const cb of [...endedListeners]) cb();
    };
    for (const track of stream.getTracks()) {
      track.addEventListener("ended", onTrackEnded);
    }

    const handle: CameraHandle = {
      stream,
      stop: () => {
        for (const track of stream.getTracks()) {
          track.removeEventListener("ended", onTrackEnded);
          track.stop();
        }
        endedListeners.clear();
        if (this.handle === handle) this.handle = null;
      },
      onEnded: (cb) => {
        endedListeners.add(cb);
        return () => endedListeners.delete(cb);
      },
    };
    this.handle = handle;
    return handle;
  }

  /** Stop the current stream, if any. Safe to call repeatedly. */
  stop(): void {
    this.handle?.stop();
    this.handle = null;
  }

  get active(): boolean {
    return this.handle !== null;
  }
}
