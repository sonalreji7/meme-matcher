import type { FeatureVector } from "@/core/pack-schema";
import { FEATURE_NAMES } from "@/core/pack-schema";
import { describeAttributes, type PersonAttributes } from "@/core/appearance";

/**
 * Debug overlay (PROJECT §9 Step 12): live 14 values, sum, nearest 3
 * memes with distances, hold progress. Shown only when an admin session
 * exists and the organizer pressed D. Purely presentational.
 */
interface DebugOverlayProps {
  vector: FeatureVector | null;
  nearest: Array<{ id: string; title: string; distance: number }>;
  holdProgress: number | null;
  /** Visitor's detected appearance (skin tone/beard/glasses/...). */
  attributes?: PersonAttributes | null;
}

export function DebugOverlay({ vector, nearest, holdProgress, attributes }: DebugOverlayProps) {
  const sum = vector ? vector.reduce((acc, v) => acc + v, 0) : 0;
  return (
    <section
      aria-label="Debug overlay"
      style={{
        position: "fixed",
        right: 12,
        bottom: 12,
        zIndex: 50,
        maxWidth: 340,
        background: "rgba(10, 30, 24, 0.92)",
        border: "2px solid #e0b44c",
        borderRadius: 12,
        padding: 12,
        fontSize: 12,
        color: "#fff7e0",
        fontFamily: "ui-monospace, monospace",
      }}
    >
      <strong>Debug (D to hide)</strong>
      <p style={{ margin: "8px 0 4px" }}>
        Sum: {vector ? sum.toFixed(2) : "—"}
        {holdProgress !== null ? ` · hold ${(holdProgress * 100).toFixed(0)}%` : ""}
      </p>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <tbody>
          {FEATURE_NAMES.map((name, i) => (
            <tr key={name}>
              <td style={{ paddingRight: 8 }}>{name}</td>
              <td style={{ textAlign: "right" }}>{vector ? (vector[i] ?? 0).toFixed(3) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ margin: "8px 0 0" }}>
        Detected: {describeAttributes(attributes ?? null)}
      </p>
      <p style={{ margin: "8px 0 0" }}>
        <strong>Nearest:</strong>
      </p>
      {nearest.length === 0 ? (
        <p style={{ margin: 0 }}>—</p>
      ) : (
        <ol style={{ margin: "4px 0 0", paddingLeft: 18 }}>
          {nearest.map((n) => (
            <li key={n.id}>
              {n.title} ({n.id}) — {n.distance.toFixed(3)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
