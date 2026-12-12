import { boundsFromLandmarks, type NormalizedBounds } from "@/core/face-selection";
import { toVector, type BlendshapeCategory } from "@/core/features";
import type { FeatureVector } from "@/core/pack-schema";

/**
 * Face service (PROJECT.md §5 Step 5). Browser-only.
 *
 * MediaPipe runs ONLY in the browser: `@mediapipe/tasks-vision` is loaded
 * with a dynamic import inside `load()`, never at module top level, never
 * on the server. Wasm and model are self-hosted from `/public/mediapipe`
 * (fetched by scripts/fetch-mediapipe.mjs) so the game works offline.
 *
 * All inference is on-device; no frame ever leaves the browser.
 */

export interface FaceServiceOptions {
  /** Base path for the self-hosted wasm fileset. Default "/mediapipe/wasm". */
  wasmPath?: string;
  /** URL of the face_landmarker.task model. Default "/mediapipe/face_landmarker.task". */
  modelPath?: string;
  /** Prefer GPU delegate, fall back to CPU automatically. Default true. */
  preferGpu?: boolean;
}

export type FaceLoadState = "idle" | "loading" | "ready" | "failed";

export interface DetectedFace {
  /** 14-feature expression vector for this face. */
  vector: FeatureVector;
  /** Normalized landmark bounds (0..1, pre-mirror) for the tracking box. */
  bounds: NormalizedBounds | null;
}

export interface FaceRunner {
  /** Run VIDEO-mode detection on a frame; returns the 14-vector or null (no face). */
  detectForVideo(video: HTMLVideoElement, timestampMs: number): FeatureVector | null;
  /** All faces in the frame (vector + bounds). Crowded-stall selection lives in the controller. */
  detectFacesForVideo(video: HTMLVideoElement, timestampMs: number): DetectedFace[];
  /** Run IMAGE-mode detection on an uploaded image; returns the 14-vector or null. */
  detectForImage(image: HTMLImageElement | ImageBitmap): FeatureVector | null;
  close(): void;
}

interface LandmarkPoint {
  x: number;
  y: number;
}

/** Structural minimum of a tasks-vision FaceLandmarker instance. */
interface LandmarkerLike {
  detectForVideo(
    source: unknown,
    timestamp: number,
  ): {
    faceBlendshapes?: { categories: BlendshapeCategory[] }[];
    faceLandmarks?: LandmarkPoint[][];
  };
  detect(source: unknown): {
    faceBlendshapes?: { categories: BlendshapeCategory[] }[];
    faceLandmarks?: LandmarkPoint[][];
  };
  setOptions(options: unknown): Promise<void>;
  close(): void;
}

interface TasksVisionModule {
  FilesetResolver: {
    forVisionTasks(path: string): Promise<unknown>;
  };
  FaceLandmarker: {
    createFromOptions(fileset: unknown, options: unknown): Promise<LandmarkerLike>;
  };
}

const DEFAULT_WASM_PATH = "/mediapipe/wasm";
const DEFAULT_MODEL_PATH = "/mediapipe/face_landmarker.task";

export class FaceError extends Error {
  override cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "FaceError";
    this.cause = cause;
  }
}

export class FaceService {
  private state: FaceLoadState = "idle";
  private landmarker: LandmarkerLike | null = null;
  private lastVideoTimestamp = -1;

  get loadState(): FaceLoadState {
    return this.state;
  }

  get ready(): boolean {
    return this.state === "ready" && this.landmarker !== null;
  }

  /**
   * Load the model (dynamic import + wasm + task file).
   * GPU delegate first, CPU fallback on failure. Throws FaceError on failure.
   */
  async load(options: FaceServiceOptions = {}): Promise<FaceRunner> {
    if (this.ready && this.landmarker) {
      return this.runner();
    }
    this.state = "loading";
    const wasmPath = options.wasmPath ?? DEFAULT_WASM_PATH;
    const modelPath = options.modelPath ?? DEFAULT_MODEL_PATH;
    const preferGpu = options.preferGpu ?? true;

    try {
      // Dynamic import INSIDE the function only — never top-level (PROJECT §3).
      const vision: TasksVisionModule =
        (await import("@mediapipe/tasks-vision")) as unknown as TasksVisionModule;

      const fileset = await vision.FilesetResolver.forVisionTasks(wasmPath);

      const makeOptions = (runningMode: "VIDEO" | "IMAGE", delegate: "GPU" | "CPU") => ({
        baseOptions: { modelAssetPath: modelPath, delegate },
        runningMode,
        // Live mode may see several people at a crowded stall; the
        // controller selects ONE tracked face (see face-selection.ts).
        // IMAGE mode (admin stills) only needs the dominant face.
        numFaces: runningMode === "VIDEO" ? 3 : 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: false,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      let landmarker: LandmarkerLike | null = null;
      const attempts: Array<"GPU" | "CPU"> = preferGpu ? ["GPU", "CPU"] : ["CPU"];
      let lastError: unknown = null;
      for (const delegate of attempts) {
        try {
          landmarker = await vision.FaceLandmarker.createFromOptions(
            fileset,
            makeOptions("VIDEO", delegate),
          );
          break;
        } catch (err) {
          lastError = err;
        }
      }
      if (!landmarker) {
        throw new FaceError(
          "Could not load the face model. Check your connection and reload.",
          lastError,
        );
      }
      this.landmarker = landmarker;
      this.state = "ready";
      return this.runner();
    } catch (err) {
      this.state = "failed";
      this.landmarker = null;
      if (err instanceof FaceError) throw err;
      throw new FaceError("Could not load the face model.", err);
    }
  }

  /** Switch the loaded landmarker between VIDEO and IMAGE modes. */
  async setRunningMode(mode: "VIDEO" | "IMAGE"): Promise<void> {
    if (!this.landmarker) throw new FaceError("Face model is not loaded yet.");
    await this.landmarker.setOptions({ runningMode: mode });
  }

  /** VIDEO-mode detection wrapper: video frame + timestamp → 14-vector | null. */
  detectForVideo(video: HTMLVideoElement, timestampMs: number): FeatureVector | null {
    const faces = this.detectFacesForVideo(video, timestampMs);
    return faces[0]?.vector ?? null;
  }

  /**
   * All faces in the frame with vectors + landmark bounds.
   * Bounds are normalized (0..1) in the UNMIRRORED camera frame;
   * the UI mirrors x when drawing (video is CSS scaleX(-1)).
   */
  detectFacesForVideo(video: HTMLVideoElement, timestampMs: number): DetectedFace[] {
    if (!this.landmarker) return [];
    // MediaPipe VIDEO mode requires strictly increasing timestamps.
    const ts = Math.max(timestampMs, this.lastVideoTimestamp + 1);
    this.lastVideoTimestamp = ts;
    try {
      const result = this.landmarker.detectForVideo(video, ts);
      const blendshapes = result.faceBlendshapes ?? [];
      const landmarks = result.faceLandmarks ?? [];
      const faces: DetectedFace[] = [];
      for (let i = 0; i < blendshapes.length; i++) {
        const categories = blendshapes[i]?.categories;
        if (!categories || categories.length === 0) continue;
        faces.push({
          vector: toVector(categories),
          bounds: landmarks[i] ? boundsFromLandmarks(landmarks[i]) : null,
        });
      }
      return faces;
    } catch {
      return [];
    }
  }

  /** IMAGE-mode detection (admin signature extraction, Step 11). */
  detectForImage(image: HTMLImageElement | ImageBitmap): FeatureVector | null {
    if (!this.landmarker) return null;
    try {
      const result = this.landmarker.detect(image);
      const categories = result.faceBlendshapes?.[0]?.categories;
      if (!categories || categories.length === 0) return null;
      return toVector(categories);
    } catch {
      return null;
    }
  }

  private runner(): FaceRunner {
    return {
      detectForVideo: (video, ts) => this.detectForVideo(video, ts),
      detectFacesForVideo: (video, ts) => this.detectFacesForVideo(video, ts),
      detectForImage: (image) => this.detectForImage(image),
      close: () => this.close(),
    };
  }

  close(): void {
    try {
      this.landmarker?.close();
    } catch {
      // already closed / never loaded — safe to ignore
    }
    this.landmarker = null;
    this.state = "idle";
    this.lastVideoTimestamp = -1;
  }
}
