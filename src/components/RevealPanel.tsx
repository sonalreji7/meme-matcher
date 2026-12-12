import type { Meme } from "@/core/pack-schema";

interface RevealPanelProps {
  meme: Meme;
  imageUrl: string;
  /** 0..100, nearest distance → match percentage. */
  matchPercent: number;
  matchLabel: string;
}

/**
 * Reveal: meme beside the camera with title + film + caption subtitle
 * and match percentage (PROJECT §10). The zoom-in animation is the one
 * orchestrated motion moment; reduced-motion is handled in globals.css.
 */
export function RevealPanel({ meme, imageUrl, matchPercent, matchLabel }: RevealPanelProps) {
  return (
    <section className="panel reveal-panel" aria-label={meme.title}>
      {/* eslint-disable-next-line @next/next/no-img-element -- pack media is local/dynamic */}
      <img
        src={imageUrl}
        alt={meme.title}
        width={meme.image.width}
        height={meme.image.height}
        className="reveal-image"
      />
      <div className="reveal-copy">
        <h2 className="reveal-title">{meme.title}</h2>
        <p className="reveal-film">
          {meme.film}
          {meme.year ? ` (${meme.year})` : ""}
        </p>
        <p className="reveal-caption">“{meme.caption}”</p>
        <p className="reveal-match">
          {Math.round(matchPercent)}% {matchLabel}
        </p>
      </div>
    </section>
  );
}
