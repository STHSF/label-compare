import type { NextConfig } from "next";

// Project site is served at https://sthsf.github.io/label-compare/
const basePath = "/label-compare";

const nextConfig: NextConfig = {
  // Static HTML/JS/CSS in `out/`, including files from `public/` (the preloaded CSVs).
  output: "export",
  basePath,
  assetPrefix: basePath,
  trailingSlash: true,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
  devIndicators: false,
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
