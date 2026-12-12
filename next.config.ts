import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // MediaPipe wasm is self-hosted from /public/mediapipe (Step 5).
  // Security headers + CSP land in Step 15; kept minimal for now.
};

export default nextConfig;
