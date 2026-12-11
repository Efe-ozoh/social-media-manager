import type { MetadataRoute } from "next";

/**
 * /manifest.webmanifest
 *
 * Next.js serves this route with `application/manifest+json`, which is why the
 * manifest is a route instead of a static file. The install prompt needs a
 * name, a start URL inside the scope, and 192/512 px icons with a maskable
 * variant for Android.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CodeSync Hub",
    short_name: "CodeSync",
    description: "Write once, publish to LinkedIn, Facebook and Instagram.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    theme_color: "#18181b",
    background_color: "#ffffff",
    lang: "en",
    dir: "ltr",
    categories: ["productivity", "social"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Compose",
        short_name: "Compose",
        url: "/compose",
        description: "Write a new post.",
      },
    ],
  };
}
