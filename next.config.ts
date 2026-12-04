import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static HTML/JS/CSS in `out/`, including files from `public/` (the preloaded CSVs).
  output: "export",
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
