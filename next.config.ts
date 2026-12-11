import type { NextConfig } from "next";
import { fontTracingIncludes } from "./lib/font-tracing";

const nextConfig: NextConfig = {
  // resvg and sharp both ship native .node addons, which cannot be inlined
  // into an ESM server chunk; keep them as runtime requires.
  serverExternalPackages: ["@resvg/resvg-js", "sharp"],
  // The renderer reads bundled woff2 files from node_modules at runtime, so
  // every route that can render (or verify) fonts must ship them. The shared
  // config lists the exact registry packages; lib/font-tracing.test.ts fails
  // if a bundled font is left out.
  outputFileTracingIncludes: fontTracingIncludes(),
  // A service worker is only useful when the browser re-checks it, otherwise
  // an update can be a day late. The file keeps its own version and only
  // takes over when the user accepts.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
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
