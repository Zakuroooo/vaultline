import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emits .next/standalone (server.js + only the needed node_modules) for the Docker image.
  output: "standalone",
  // Security headers on every response:
  // - no-referrer: the temporary-link token lives in the /s/<token> URL; never leak it via the Referer header
  // - SAMEORIGIN framing (our own PDF preview iframe only; blocks clickjacking), nosniff (no MIME guessing)
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
  // All pages are per-user and fetch from our API; no static/partial prerendering wanted.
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
