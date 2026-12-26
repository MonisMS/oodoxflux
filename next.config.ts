import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen is behind a login and must show the latest data, so no page caching.
  cacheComponents: false,
  partialPrefetching: false,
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
