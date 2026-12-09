import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Produces a small self-contained server in .next/standalone, which the Dockerfile copies into the image.
  output: "standalone",
};

export default nextConfig;
