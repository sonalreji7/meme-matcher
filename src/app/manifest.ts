import type { MetadataRoute } from "next";

/**
 * PWA manifest (PROJECT.md §14 / Next PWA guide in installed docs).
 * Icons are generated placeholder PNGs (scripts/make-placeholder-pack
 * style) — swap in designed icons before the stall if desired.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Meme Matcher",
    short_name: "Meme Matcher",
    description:
      "A camera game: pull a face, get matched to a Malayalam meme. Your camera stays on this device.",
    start_url: "/",
    display: "standalone",
    background_color: "#0e3b2e",
    theme_color: "#0e3b2e",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
