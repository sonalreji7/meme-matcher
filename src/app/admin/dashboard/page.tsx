"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Meme, Pack } from "@/core/pack-schema";
import {
  ATTRIBUTE_LABELS,
  HAIR_STYLES,
  SKIN_TONES,
  describeAttributes,
  smoothAttributes,
  type PersonAttributes,
} from "@/core/appearance";
import { prepareVector, rankMemes } from "@/core/matcher";
import { resolveSettings } from "@/core/settings";
import { validatePackData } from "@/core/validate-pack";
import { AudioService } from "@/services/audio";
import { CameraService } from "@/services/camera";
import { FaceService } from "@/services/face";

/**
 * Admin dashboard (PROJECT §9, Steps 11–12).
 * - Drop image+audio pairs (paired by filename) → client-side signature
 *   extraction (Face Landmarker IMAGE mode) → editable metadata → upload.
 * - Meme list with enable/disable, remove, preview + play, status chips.
 * - "Test with my face": live camera + real matcher, nearest 3 + distances.
 * - Tuning sliders saved into pack.json settings (no redeploy).
 */

interface AdminMeme extends Meme {
  imageUrl?: string;
  audioUrl?: string;
}

interface Draft {
  key: string;
  image: File;
  audio: File | null;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  signature: number[] | null;
  /** Appearance tags (auto-detected from the still, then editable). */
  attributes: PersonAttributes;
  status: "extracting" | "ready" | "no-face" | "missing-audio" | "too-large";
  id: string;
  title: string;
  titleMl: string;
  film: string;
  year: string;
  caption: string;
  tags: string;
  audioDurationMs: number;
}

const MAX_BYTES = 150 * 1024;

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function baseName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [pack, setPack] = useState<Pack | null>(null);
  const [memes, setMemes] = useState<AdminMeme[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [replaceId, setReplaceId] = useState<string | null>(null);

  // Test-with-my-face state (Step 12).
  const [testing, setTesting] = useState(false);
  const [nearest, setNearest] = useState<Array<{ id: string; title: string; distance: number }>>(
    [],
  );
  const testVideoRef = useRef<HTMLVideoElement | null>(null);
  const testCameraRef = useRef<CameraService | null>(null);
  const testFaceRef = useRef<FaceService | null>(null);
  const testRafRef = useRef<number | null>(null);
  const audioRef = useRef<AudioService | null>(null);

  // Tuning state (Step 12).
  const [tuning, setTuning] = useState({
    gain: 1.2,
    minExpressiveness: 0.9,
    holdMs: 500,
    topK: 3,
    maxDistance: 1.2,
    attributeWeight: 0.06,
  });

  // Test-with-my-face detected appearance (smoothed), shown under the list.
  const [testAttributes, setTestAttributes] = useState<PersonAttributes>({});

  const loadPack = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/pack", { cache: "no-cache" });
      if (res.status === 401) {
        router.push("/admin/login?next=/admin/dashboard");
        return;
      }
      const data = (await res.json()) as { pack: Pack; memes: AdminMeme[] };
      setPack(data.pack);
      setMemes(data.memes);
      const validation = validatePackData(data.pack);
      setWarnings(validation.warnings);
      const s = data.pack.settings;
      if (s) {
        setTuning({
          gain: s.gain ?? 1.2,
          minExpressiveness: s.minExpressiveness ?? 0.9,
          holdMs: s.holdMs ?? 500,
          topK: s.topK ?? 3,
          maxDistance: s.maxDistance ?? 1.2,
          attributeWeight: s.attributeWeight ?? 0.06,
        });
      }
    } catch {
      setError("Could not load the pack. Is the server running?");
    }
  }, [router]);

  // Initial pack load: the fetch is async (setState runs after await,
  // never synchronously in the effect body). The .then wrapper keeps that
  // obvious to the React 19 set-state-in-effect rule.
  useEffect(() => {
    void Promise.resolve().then(loadPack);
  }, [loadPack]);

  useEffect(() => {
    return () => {
      if (testRafRef.current !== null) cancelAnimationFrame(testRafRef.current);
      testCameraRef.current?.stop();
      testFaceRef.current?.close();
    };
  }, []);

  /* ---------------- signature extraction ---------------- */

  const extractSignature = useCallback(
    async (
      imageFile: File,
    ): Promise<{ vector: number[]; attributes: PersonAttributes } | null> => {
      const face = new FaceService();
      try {
        await face.load({ preferGpu: true });
        await face.setRunningMode("IMAGE");
        const bitmap = await createImageBitmap(imageFile);
        const read = face.detectFaceForImage(bitmap);
        bitmap.close();
        return read ? { vector: read.vector, attributes: read.attributes } : null;
      } catch {
        return null;
      } finally {
        face.close();
      }
    },
    [],
  );

  /* ---------------- drop handling ---------------- */

  const onDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files);
      if (files.length === 0) return;

      const images = files.filter((f) => f.type.startsWith("image/"));
      const audios = files.filter((f) => f.type.startsWith("audio/"));
      const audioByBase = new Map(audios.map((f) => [baseName(f.name), f]));

      const newDrafts: Draft[] = images.map((image) => {
        const base = baseName(image.name);
        const audio = audioByBase.get(base) ?? null;
        const tooLarge = image.size > MAX_BYTES || (audio !== null && audio.size > MAX_BYTES);
        return {
          key: `${image.name}-${image.lastModified}`,
          image,
          audio,
          imageUrl: URL.createObjectURL(image),
          imageWidth: 0,
          imageHeight: 0,
          signature: null,
          attributes: {},
          status: tooLarge ? "too-large" : audio ? "extracting" : "missing-audio",
          id: slugify(base),
          title: base.replace(/[-_]+/g, " "),
          titleMl: "",
          film: "",
          year: "",
          caption: "",
          tags: "",
          audioDurationMs: 0,
        } satisfies Draft;
      });

      // Orphan audios (no matching image) can't form a meme — note it.
      const usedBases = new Set(newDrafts.map((d) => baseName(d.image.name)));
      const orphans = audios.filter((f) => !usedBases.has(baseName(f.name)));
      if (orphans.length > 0) {
        setMessage(
          `Ignored ${orphans.length} audio file(s) without a matching image (pair by filename): ${orphans
            .map((f) => f.name)
            .join(", ")}`,
        );
      }

      setDrafts((prev) => [...prev, ...newDrafts]);

      // Measure real pixel dimensions (the pack schema requires > 0). The
      // server re-derives them from the bytes, but send truthful values too.
      for (const draft of newDrafts) {
        try {
          const bitmap = await createImageBitmap(draft.image);
          const { width, height } = bitmap;
          bitmap.close();
          setDrafts((prev) =>
            prev.map((d) => (d.key === draft.key ? { ...d, imageWidth: width, imageHeight: height } : d)),
          );
        } catch {
          // Undecodable image: leave 0s — the server will report the real problem.
        }
      }

      // Extract signatures (+ auto appearance tags) + durations.
      for (const draft of newDrafts) {
        const [extracted, durationMs] = await Promise.all([
          draft.status === "extracting" || draft.status === "missing-audio"
            ? extractSignature(draft.image)
            : Promise.resolve(null),
          draft.audio
            ? new Promise<number>((resolve) => {
                const el = document.createElement("audio");
                el.preload = "metadata";
                el.onloadedmetadata = () => resolve(Math.round(el.duration * 1000));
                el.onerror = () => resolve(0);
                el.src = URL.createObjectURL(draft.audio!);
              })
            : Promise.resolve(0),
        ]);
        setDrafts((prev) =>
          prev.map((d) =>
            d.key === draft.key
              ? {
                  ...d,
                  signature: extracted?.vector ?? null,
                  // Auto-detected appearance pre-fills the tag form; the
                  // admin can correct any field before uploading.
                  attributes: extracted?.attributes ?? {},
                  audioDurationMs: durationMs,
                  status:
                    d.status === "too-large"
                      ? "too-large"
                      : !d.audio
                        ? "missing-audio"
                        : extracted
                          ? "ready"
                          : "no-face",
                }
              : d,
          ),
        );
      }
    },
    [extractSignature],
  );

  const updateDraft = useCallback((key: string, patch: Partial<Draft>) => {
    setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  }, []);

  const uploadDraft = useCallback(
    async (draft: Draft) => {
      if (!draft.audio || !draft.signature) {
        setError(
          "A meme needs an image with a detected face and an audio clip paired by filename.",
        );
        return;
      }
      const meme = {
        id: slugify(draft.id) || slugify(baseName(draft.image.name)),
        title: draft.title || baseName(draft.image.name),
        ...(draft.titleMl.trim() ? { titleMl: draft.titleMl.trim() } : {}),
        film: draft.film.trim(),
        ...(draft.year.trim() && !Number.isNaN(Number(draft.year))
          ? { year: Number(draft.year) }
          : {}),
        caption: draft.caption.trim(),
        tags: draft.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        ...(Object.keys(draft.attributes).length > 0
          ? { attributes: draft.attributes }
          : {}),
        enabled: true,
        image: {
          src: draft.image.name,
          width: draft.imageWidth || 1,
          height: draft.imageHeight || 1,
        },
        audio: { src: draft.audio.name, durationMs: draft.audioDurationMs || 1000 },
        signature: draft.signature,
      };

      const form = new FormData();
      form.append("image", draft.image);
      form.append("audio", draft.audio);
      form.append("meme", JSON.stringify(meme));
      if (replaceId === meme.id) form.append("replace", "1");

      try {
        const res = await fetch("/api/admin/upload", { method: "POST", body: form });
        const data = (await res.json().catch(() => ({}))) as {
          message?: string;
          issues?: string[];
          pack?: Pack;
        };
        if (!res.ok) {
          if (data.issues?.includes("slug_collision")) {
            setReplaceId(meme.id);
            setError(`"${meme.id}" already exists. Click Upload again to replace it.`);
          } else {
            setError(data.message ?? "Upload failed.");
          }
          return;
        }
        setMessage(`Saved meme "${meme.id}".`);
        setError("");
        setReplaceId(null);
        setDrafts((prev) => prev.filter((d) => d.key !== draft.key));
        await loadPack();
      } catch {
        setError("Upload failed — could not reach the server.");
      }
    },
    [replaceId, loadPack],
  );

  /* ---------------- pack actions ---------------- */

  const toggleEnabled = useCallback(
    async (meme: AdminMeme) => {
      try {
        const res = await fetch("/api/admin/pack", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: meme.id, enabled: !meme.enabled }),
        });
        if (!res.ok) throw new Error("patch failed");
        await loadPack();
      } catch {
        setError("Could not update the meme. Try again.");
      }
    },
    [loadPack],
  );

  /** Tag an existing meme's appearance without re-uploading (PATCH). */
  const setMemeAttributes = useCallback(
    async (id: string, attributes: PersonAttributes) => {
      try {
        const res = await fetch("/api/admin/pack", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, attributes }),
        });
        if (!res.ok) throw new Error("patch failed");
        await loadPack();
      } catch {
        setError("Could not save appearance tags. Try again.");
      }
    },
    [loadPack],
  );

  const removeMeme = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/admin/pack?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if (!res.ok) throw new Error("delete failed");
        setMessage(`Removed "${id}".`);
        await loadPack();
      } catch {
        setError("Could not remove the meme. Try again.");
      }
    },
    [loadPack],
  );

  const playAudio = useCallback(async (src: string) => {
    if (!audioRef.current) audioRef.current = new AudioService();
    const svc = audioRef.current;
    await svc.unlock();
    try {
      await svc.play(src);
    } catch {
      setError("Audio could not be played.");
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => undefined);
    router.push("/admin/login");
  }, [router]);

  /* ---------------- test with my face (Step 12) ---------------- */

  const stopTesting = useCallback(() => {
    if (testRafRef.current !== null) {
      cancelAnimationFrame(testRafRef.current);
      testRafRef.current = null;
    }
    testCameraRef.current?.stop();
    testFaceRef.current?.close();
    setTesting(false);
    setNearest([]);
    setTestAttributes({});
  }, []);

  const startTesting = useCallback(async () => {
    setError("");
    const camera = new CameraService();
    const face = new FaceService();
    testCameraRef.current = camera;
    testFaceRef.current = face;
    try {
      const handle = await camera.start();
      const video = testVideoRef.current;
      if (!video) throw new Error("Video element missing.");
      video.srcObject = handle.stream;
      await video.play().catch(() => undefined);
      await face.load({ preferGpu: true });
      setTesting(true);
    } catch {
      setError("Could not start the test camera. Allow camera access and try again.");
      camera.stop();
      face.close();
      return;
    }

    // The REAL player pipeline (matcher v2): smooth → baseline-subtract →
    // gain, then the blended scorer — so tuning here tunes what players
    // actually get. (This panel briefly used raw weighted-Euclidean v1,
    // whose distances drifted from the player.)
    const settings = resolveSettings(pack?.settings);
    let smoothed: ReturnType<typeof prepareVector> | null = null;
    const attrHistory: PersonAttributes[] = [];
    const tick = () => {
      testRafRef.current = requestAnimationFrame(tick);
      const video = testVideoRef.current;
      const f = testFaceRef.current;
      if (!video || !f || video.readyState < 2) return;
      const faces = f.detectFacesForVideo(video, performance.now());
      const vec = faces[0]?.vector ?? null;
      if (faces[0]) {
        attrHistory.push(faces[0].attributes);
        if (attrHistory.length > 30) attrHistory.splice(0, attrHistory.length - 30);
      }
      if (!vec || !pack) {
        setNearest([]);
        return;
      }
      const prepared = prepareVector(smoothed, vec, settings);
      smoothed = prepared;
      const visitorAttrs = smoothAttributes(attrHistory);
      setTestAttributes(visitorAttrs);
      const scored = rankMemes(prepared, pack.memes, settings, undefined, visitorAttrs)
        .slice(0, 3)
        .map((s) => ({ id: s.meme.id, title: s.meme.title, distance: s.distance }));
      setNearest(scored);
    };
    testRafRef.current = requestAnimationFrame(tick);
  }, [pack]);

  const saveTuning = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(tuning),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(data.message ?? "Could not save tuning.");
        return;
      }
      setMessage("Tuning saved into pack.json — no redeploy needed.");
      await loadPack();
    } catch {
      setError("Could not save tuning.");
    }
  }, [tuning, loadPack]);

  const statusChip = (status: Draft["status"]) => {
    switch (status) {
      case "ready":
        return "✓ Ready";
      case "extracting":
        return "Extracting face…";
      case "no-face":
        return "No face found";
      case "missing-audio":
        return "Missing audio (pair by filename)";
      case "too-large":
        return "Too large (>150 KB)";
    }
  };

  return (
    <main
      style={{
        maxWidth: 1100,
        margin: "0 auto",
        padding: 20,
        fontFamily: "system-ui, sans-serif",
        background: "#0e3b2e",
        color: "#fff7e0",
        minHeight: "100dvh",
      }}
    >
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <h1 style={{ margin: 0 }}>Admin dashboard</h1>
        <button type="button" onClick={logout} style={btnSecondary}>
          Log out
        </button>
      </header>
      <p style={{ color: "#e0b44c" }}>
        Pack:{" "}
        {pack ? `${pack.name} (${memes.length} memes, updated ${pack.updatedAt})` : "loading…"}
      </p>

      {error ? (
        <p role="alert" style={{ color: "#ffb4a2" }}>
          {error}
        </p>
      ) : null}
      {message ? (
        <p aria-live="polite" style={{ color: "#e0b44c" }}>
          {message}
        </p>
      ) : null}
      {warnings.length > 0 ? (
        <section aria-label="Pack warnings" style={cardStyle}>
          <h2 style={{ marginTop: 0 }}>Pack warnings</h2>
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Upload */}
      <section
        aria-label="Upload memes"
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
        style={{ ...cardStyle, border: "3px dashed #e0b44c", textAlign: "center" }}
      >
        <h2 style={{ marginTop: 0 }}>Add memes</h2>
        <p>
          Drop image + audio pairs here (paired by filename, e.g. <code>shocked.jpg</code> +{" "}
          <code>shocked.mp3</code>). The face signature is extracted on this device; nothing is
          uploaded until you press Upload.
        </p>
      </section>

      {drafts.length > 0 ? (
        <section aria-label="Pending uploads" style={{ display: "grid", gap: 12 }}>
          {drafts.map((draft) => (
            <article key={draft.key} style={cardStyle}>
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={draft.imageUrl}
                  alt=""
                  style={{ width: 140, height: 140, objectFit: "cover", borderRadius: 10 }}
                />
                <div style={{ flex: 1, minWidth: 260, display: "grid", gap: 8 }}>
                  <p style={{ margin: 0 }}>
                    <strong>{draft.image.name}</strong> + {draft.audio ? draft.audio.name : "—"} ·{" "}
                    <span aria-live="polite">{statusChip(draft.status)}</span>
                    {draft.audioDurationMs > 0
                      ? ` · audio ${(draft.audioDurationMs / 1000).toFixed(1)}s`
                      : ""}
                  </p>
                  <label>
                    Meme ID (slug)
                    <input
                      value={draft.id}
                      onChange={(e) => updateDraft(draft.key, { id: e.target.value })}
                      style={inputStyle}
                    />
                  </label>
                  <label>
                    Title
                    <input
                      value={draft.title}
                      onChange={(e) => updateDraft(draft.key, { title: e.target.value })}
                      style={inputStyle}
                    />
                  </label>
                  <label>
                    Film (required credit)
                    <input
                      value={draft.film}
                      onChange={(e) => updateDraft(draft.key, { film: e.target.value })}
                      style={inputStyle}
                    />
                  </label>
                  <label>
                    Caption (spoken line)
                    <input
                      value={draft.caption}
                      onChange={(e) => updateDraft(draft.key, { caption: e.target.value })}
                      style={inputStyle}
                    />
                  </label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <label>
                      Year
                      <input
                        value={draft.year}
                        onChange={(e) => updateDraft(draft.key, { year: e.target.value })}
                        style={inputStyle}
                        inputMode="numeric"
                      />
                    </label>
                    <label>
                      Title (Malayalam, optional)
                      <input
                        value={draft.titleMl}
                        onChange={(e) => updateDraft(draft.key, { titleMl: e.target.value })}
                        style={inputStyle}
                      />
                    </label>
                    <label>
                      Tags (comma separated)
                      <input
                        value={draft.tags}
                        onChange={(e) => updateDraft(draft.key, { tags: e.target.value })}
                        style={inputStyle}
                      />
                    </label>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      disabled={draft.status !== "ready"}
                      onClick={() => void uploadDraft(draft)}
                      style={btnPrimary}
                    >
                      {replaceId === slugify(draft.id) ? "Replace existing meme" : "Upload meme"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrafts((prev) => prev.filter((d) => d.key !== draft.key))}
                      style={btnSecondary}
                    >
                      Discard
                    </button>
                  </div>
                  {/* Person attributes: auto-detected from the still above;
                      correct anything here — mismatched tags only nudge the
                      matcher (soft penalty), they never block a match. */}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))",
                      gap: 8,
                    }}
                  >
                    <label>
                      Skin tone
                      <select
                        value={draft.attributes.skinTone ?? ""}
                        onChange={(e) =>
                          updateDraft(draft.key, {
                            attributes: {
                              ...draft.attributes,
                              skinTone: (e.target.value || undefined) as
                                | PersonAttributes["skinTone"]
                                | undefined,
                            },
                          })
                        }
                        style={inputStyle}
                      >
                        <option value="">— not tagged —</option>
                        {SKIN_TONES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Hairstyle
                      <select
                        value={draft.attributes.hairStyle ?? ""}
                        onChange={(e) =>
                          updateDraft(draft.key, {
                            attributes: {
                              ...draft.attributes,
                              hairStyle: (e.target.value || undefined) as
                                | PersonAttributes["hairStyle"]
                                | undefined,
                            },
                          })
                        }
                        style={inputStyle}
                      >
                        <option value="">— not tagged —</option>
                        {HAIR_STYLES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                    {(["beard", "mustache", "glasses"] as const).map((key) => (
                      <label key={key}>
                        {ATTRIBUTE_LABELS[key]}
                        <select
                          value={
                            draft.attributes[key] === undefined
                              ? ""
                              : draft.attributes[key]
                                ? "yes"
                                : "no"
                          }
                          onChange={(e) =>
                            updateDraft(draft.key, {
                              attributes: {
                                ...draft.attributes,
                                [key]:
                                  e.target.value === ""
                                    ? undefined
                                    : e.target.value === "yes",
                              },
                            })
                          }
                          style={inputStyle}
                        >
                          <option value="">— not tagged —</option>
                          <option value="yes">yes</option>
                          <option value="no">no</option>
                        </select>
                      </label>
                    ))}
                  </div>
                  <p style={{ margin: 0, fontSize: 12, color: "#e0b44c" }}>
                    Detected: {describeAttributes(draft.attributes)}
                  </p>
                  {draft.signature ? (
                    <p style={{ margin: 0, fontSize: 13, color: "#e0b44c" }}>
                      Signature: {draft.signature.map((v) => v.toFixed(2)).join(", ")}
                    </p>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </section>
      ) : null}

      {/* Current memes */}
      <section aria-label="Current memes" style={{ ...cardStyle, marginTop: 20 }}>
        <h2 style={{ marginTop: 0 }}>In the pack ({memes.length})</h2>
        {memes.length === 0 ? <p>No memes yet — drop your first pair above.</p> : null}
        <div style={{ display: "grid", gap: 10 }}>
          {memes.map((meme) => (
            <article
              key={meme.id}
              style={{
                display: "flex",
                gap: 12,
                alignItems: "center",
                flexWrap: "wrap",
                borderBottom: "1px solid #164d3c",
                paddingBottom: 10,
              }}
            >
              {meme.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={meme.imageUrl}
                  alt=""
                  style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8 }}
                />
              ) : null}
              <div style={{ flex: 1, minWidth: 200 }}>
                <strong>{meme.title}</strong> — {meme.film}
                {meme.year ? ` (${meme.year})` : ""} · <em>“{meme.caption}”</em>
                <div style={{ fontSize: 13, color: meme.enabled ? "#e0b44c" : "#ffb4a2" }}>
                  {meme.enabled ? "Enabled" : "Disabled"} · {meme.id}
                </div>
                <div style={{ fontSize: 12, color: "#e0b44c", marginTop: 2 }}>
                  Appearance:{" "}
                  {meme.attributes && Object.keys(meme.attributes).length > 0
                    ? describeAttributes(meme.attributes)
                    : "not tagged"}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                  <label style={{ fontSize: 12 }}>
                    Skin{" "}
                    <select
                      value={meme.attributes?.skinTone ?? ""}
                      onChange={(e) =>
                        void setMemeAttributes(meme.id, {
                          skinTone: (e.target.value || undefined) as
                            | PersonAttributes["skinTone"]
                            | undefined,
                        })
                      }
                      style={miniSelect}
                    >
                      <option value="">—</option>
                      {SKIN_TONES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: 12 }}>
                    Hair{" "}
                    <select
                      value={meme.attributes?.hairStyle ?? ""}
                      onChange={(e) =>
                        void setMemeAttributes(meme.id, {
                          hairStyle: (e.target.value || undefined) as
                            | PersonAttributes["hairStyle"]
                            | undefined,
                        })
                      }
                      style={miniSelect}
                    >
                      <option value="">—</option>
                      {HAIR_STYLES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                  {(["beard", "mustache", "glasses"] as const).map((key) => (
                    <label key={key} style={{ fontSize: 12 }}>
                      {ATTRIBUTE_LABELS[key].toLowerCase()}{" "}
                      <select
                        value={
                          meme.attributes?.[key] === undefined
                            ? ""
                            : meme.attributes[key]
                              ? "yes"
                              : "no"
                        }
                        onChange={(e) =>
                          void setMemeAttributes(meme.id, {
                            [key]:
                              e.target.value === ""
                                ? undefined
                                : e.target.value === "yes",
                          })
                        }
                        style={miniSelect}
                      >
                        <option value="">—</option>
                        <option value="yes">yes</option>
                        <option value="no">no</option>
                      </select>
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {meme.audioUrl ? (
                  <button
                    type="button"
                    onClick={() => void playAudio(meme.audioUrl!)}
                    style={btnSecondary}
                  >
                    ▶ Play
                  </button>
                ) : null}
                <button type="button" onClick={() => void toggleEnabled(meme)} style={btnSecondary}>
                  {meme.enabled ? "Disable" : "Enable"}
                </button>
                <button type="button" onClick={() => void removeMeme(meme.id)} style={btnDanger}>
                  Remove
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Test with my face */}
      <section aria-label="Test with my face" style={{ ...cardStyle, marginTop: 20 }}>
        <h2 style={{ marginTop: 0 }}>Test with my face</h2>
        <p>
          Live camera + the real matcher against the current pack. Nearest 3 with distances update
          as you pull faces.
        </p>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <button
            type="button"
            onClick={() => void startTesting()}
            disabled={testing}
            style={btnPrimary}
          >
            Start camera test
          </button>
          <button type="button" onClick={stopTesting} disabled={!testing} style={btnSecondary}>
            Stop
          </button>
        </div>
        <video
          ref={testVideoRef}
          autoPlay
          playsInline
          muted
          style={{
            width: 420,
            maxWidth: "100%",
            transform: "scaleX(-1)",
            background: "#000",
            borderRadius: 10,
            display: testing ? "block" : "none",
          }}
        />
        {testing ? (
          <>
            <p aria-live="polite" style={{ margin: "0 0 6px", color: "#e0b44c" }}>
              Detected: {describeAttributes(testAttributes)}
            </p>
            <ol aria-live="polite">
              {nearest.length === 0 ? <li>No face detected — look at the camera.</li> : null}
              {nearest.map((n, i) => (
                <li key={n.id}>
                  #{i + 1} {n.title} ({n.id}) — distance {n.distance.toFixed(3)}
                </li>
              ))}
            </ol>
          </>
        ) : null}
      </section>

      {/* Tuning */}
      <section aria-label="Tuning" style={{ ...cardStyle, marginTop: 20 }}>
        <h2 style={{ marginTop: 0 }}>Tuning (saved into pack.json)</h2>
        <div style={{ display: "grid", gap: 10, maxWidth: 520 }}>
          <Slider
            label={`Gain (${tuning.gain.toFixed(2)})`}
            min={0.5}
            max={3}
            step={0.05}
            value={tuning.gain}
            onChange={(v) => setTuning((t) => ({ ...t, gain: v }))}
          />
          <Slider
            label={`Min expressiveness (${tuning.minExpressiveness.toFixed(2)})`}
            min={0}
            max={3}
            step={0.05}
            value={tuning.minExpressiveness}
            onChange={(v) => setTuning((t) => ({ ...t, minExpressiveness: v }))}
          />
          <Slider
            label={`Hold time (${tuning.holdMs} ms)`}
            min={100}
            max={2000}
            step={50}
            value={tuning.holdMs}
            onChange={(v) => setTuning((t) => ({ ...t, holdMs: Math.round(v) }))}
          />
          <Slider
            label={`Top-K (${tuning.topK})`}
            min={1}
            max={6}
            step={1}
            value={tuning.topK}
            onChange={(v) => setTuning((t) => ({ ...t, topK: Math.round(v) }))}
          />
          <Slider
            label={`Max distance (${tuning.maxDistance.toFixed(2)})`}
            min={0.3}
            max={3}
            step={0.05}
            value={tuning.maxDistance}
            onChange={(v) => setTuning((t) => ({ ...t, maxDistance: v }))}
          />
          <Slider
            label={`Appearance weight (${tuning.attributeWeight.toFixed(2)}) — skin tone / beard / mustache / glasses / hair`}
            min={0}
            max={0.5}
            step={0.01}
            value={tuning.attributeWeight}
            onChange={(v) => setTuning((t) => ({ ...t, attributeWeight: Number(v.toFixed(2)) }))}
          />
        </div>
        <button
          type="button"
          onClick={() => void saveTuning()}
          style={{ ...btnPrimary, marginTop: 12 }}
        >
          Save tuning
        </button>
      </section>

      <p style={{ color: "#e0b44c", marginTop: 20 }}>
        Tip: prepare pairs as <code>name.jpg</code> + <code>name.mp3</code> (identical base names),
        clear front-facing stills, audio under 150 KB and ~5 s. See docs/meme-prep.md.
      </p>
    </main>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {label}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

const cardStyle: React.CSSProperties = {
  background: "#164d3c",
  border: "3px double #e0b44c",
  borderRadius: 14,
  padding: 18,
  marginBottom: 16,
};

/** Compact select for per-meme attribute tags in the pack list. */
const miniSelect: React.CSSProperties = {
  marginLeft: 4,
  padding: "2px 4px",
  borderRadius: 6,
  border: "1px solid #e0b44c",
  background: "#0e3b2e",
  color: "#fff7e0",
  fontSize: 12,
};

const inputStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  marginTop: 4,
  fontSize: 15,
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid #e0b44c",
  background: "#0e3b2e",
  color: "#fff7e0",
};

const btnPrimary: React.CSSProperties = {
  fontSize: 15,
  fontWeight: 700,
  padding: "10px 20px",
  borderRadius: 999,
  border: "2px solid #e0b44c",
  background: "#d6402f",
  color: "#fff7e0",
  cursor: "pointer",
};

const btnSecondary: React.CSSProperties = {
  fontSize: 14,
  padding: "9px 16px",
  borderRadius: 999,
  border: "2px solid #e0b44c",
  background: "transparent",
  color: "#fff7e0",
  cursor: "pointer",
};

const btnDanger: React.CSSProperties = {
  ...btnSecondary,
  borderColor: "#ffb4a2",
  color: "#ffb4a2",
};
