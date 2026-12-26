import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen is behind a login and must show the latest data, so no page caching.
  cacheComponents: false,
  partialPrefetching: false,
  headers: () => [
    {
      source: "/:path*",
      headers: [
        // No other site may show these screens inside its own page.
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        // The map needs to know which site asks, but nobody needs a farmer's link.
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
  ],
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
