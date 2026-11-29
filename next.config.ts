import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emits .next/standalone (a tiny server.js + only the needed node_modules) for Docker.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
