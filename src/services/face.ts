import { boundsFromLandmarks, type NormalizedBounds } from "@/core/face-selection";
import { toVector, type BlendshapeCategory } from "@/core/features";
import type { FeatureVector } from "@/core/pack-schema";
import {
  detectAppearance,
  type LandmarkPoint,
  type PersonAttributes,
  type PixelSampler,
} from "@/core/appearance";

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
  /**
   * Appearance read from pixels at landmark regions (skin tone, beard,
   * mustache, glasses, hairstyle) — see core/appearance.ts. Sparse:
   * fields that could not be judged are absent (matcher treats absent
   * as "unknown", never as a mismatch).
   */
  attributes: PersonAttributes;
  /** Raw normalized landmarks (for the admin still-extraction path). */
  landmarks: LandmarkPoint[];
}

export interface FaceRunner {
  /** Run VIDEO-mode detection on a frame; returns the 14-vector or null (no face). */
  detectForVideo(video: HTMLVideoElement, timestampMs: number): FeatureVector | null;
  /** All faces in the frame (vector + bounds + appearance). Crowded-stall selection lives in the controller. */
  detectFacesForVideo(video: HTMLVideoElement, timestampMs: number): DetectedFace[];
  /** Run IMAGE-mode detection on an uploaded image; returns the 14-vector or null. */
  detectForImage(image: HTMLImageElement | ImageBitmap): FeatureVector | null;
  /**
   * IMAGE-mode full read (vector + auto-detected appearance tags) for the
   * admin upload flow — pre-fills the meme's attribute form. Returns null
   * when no face is found.
   */
  detectFaceForImage(
    image: HTMLImageElement | ImageBitmap,
  ): { vector: FeatureVector; attributes: PersonAttributes; landmarks: LandmarkPoint[] } | null;
  close(): void;
}

/* LandmarkPoint is imported from core/appearance (shared vocabulary). */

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

/**
 * Canvas-backed pixel sampler over a video/ImageBitmap source.
 * Draws the frame into a small offscreen canvas (≤320px wide — appearance
 * heuristics only need region averages, and the frame loop stays cheap)
 * and reads pixels from its 2D context. Returns nulls when the source is
 * not ready / tainted, which degrades appearance to "unknown".
 *
 * Note the coordinate space: sampler.pixelAt uses SOURCE pixels; the pure
 * heuristics in core/appearance.ts multiply normalized landmark coords by
 * sampler.width/height, so a downscaled canvas is transparent to them.
 */
function makePixelSampler(
  source: HTMLVideoElement | HTMLImageElement | ImageBitmap,
): PixelSampler | null {
  try {
    const srcW = (source as HTMLVideoElement).videoWidth || (source as ImageBitmap).width || 0;
    const srcH = (source as HTMLVideoElement).videoHeight || (source as ImageBitmap).height || 0;
    if (srcW <= 0 || srcH <= 0) return null;
    const scale = Math.min(1, 320 / srcW);
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source as CanvasImageSource, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    return {
      width: w,
      height: h,
      pixelAt(x, y) {
        if (x < 0 || y < 0 || x >= w || y >= h) return null;
        const i = (y * w + x) * 4;
        return { r: data[i] ?? 0, g: data[i + 1] ?? 0, b: data[i + 2] ?? 0 };
      },
    };
  } catch {
    return null;
  }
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
      // One downscaled frame grab per tick serves every face's appearance
      // read (~15 samples each) — negligible vs the landmarker itself.
      const sampler = makePixelSampler(video);
      for (let i = 0; i < blendshapes.length; i++) {
        const categories = blendshapes[i]?.categories;
        if (!categories || categories.length === 0) continue;
        const lm: LandmarkPoint[] = landmarks[i] ?? [];
        faces.push({
          vector: toVector(categories),
          bounds: lm.length > 0 ? boundsFromLandmarks(lm) : null,
          attributes: sampler && lm.length > 0 ? detectAppearance(sampler, lm) : {},
          landmarks: lm,
        });
      }
      return faces;
    } catch {
      return [];
    }
  }

  /** IMAGE-mode detection (admin signature extraction, Step 11). */
  detectForImage(image: HTMLImageElement | ImageBitmap): FeatureVector | null {
    return this.detectFaceForImage(image)?.vector ?? null;
  }

  /** IMAGE-mode full read: expression vector + auto-detected appearance. */
  detectFaceForImage(
    image: HTMLImageElement | ImageBitmap,
  ): { vector: FeatureVector; attributes: PersonAttributes; landmarks: LandmarkPoint[] } | null {
    if (!this.landmarker) return null;
    try {
      const result = this.landmarker.detect(image);
      const categories = result.faceBlendshapes?.[0]?.categories;
      if (!categories || categories.length === 0) return null;
      const lm: LandmarkPoint[] = result.faceLandmarks?.[0] ?? [];
      const sampler = makePixelSampler(image);
      return {
        vector: toVector(categories),
        attributes: sampler && lm.length > 0 ? detectAppearance(sampler, lm) : {},
        landmarks: lm,
      };
    } catch {
      return null;
    }
  }

  private runner(): FaceRunner {
    return {
      detectForVideo: (video, ts) => this.detectForVideo(video, ts),
      detectFacesForVideo: (video, ts) => this.detectFacesForVideo(video, ts),
      detectForImage: (image) => this.detectForImage(image),
      detectFaceForImage: (image) => this.detectFaceForImage(image),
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
