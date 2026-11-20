/**
 * Production file tracing for the bundled slide fonts.
 *
 * The renderer reads woff2 files from node_modules at runtime (a computed path
 * the bundler cannot follow), so every route handler that can load them has to
 * declare the files in `outputFileTracingIncludes`. A font that is valid in
 * development therefore has to be traced in the serverless build too, or the
 * first render on a deployed instance fails with ENOENT.
 *
 * Routes that need the files:
 *   - /api/render/preview   renders previews straight from the editor
 *   - /api/posts            renders the slides of a new post
 *   - /api/posts/[id]       re-renders when a draft's content changes
 *   - /api/health           reads every file to verify the deployment
 *
 * `lib/font-tracing.test.ts` fails if a font in the registry is not covered, so
 * adding a family cannot silently break the deployed build.
 */

import { FONTS } from "./fonts";

export const FONT_TRACING_ROUTES = [
  "/api/render/preview",
  "/api/posts",
  "/api/posts/[id]",
  "/api/health",
] as const;

/** Every @fontsource package the registry can load files from. */
export function fontPackages(): string[] {
  return [...new Set(Object.values(FONTS).map((font) => font.pkg))];
}

/**
 * The `outputFileTracingIncludes` map for the font files. Only the woff2 files
 * of the packages the registry references are traced, not the whole packages.
 */
export function fontTracingIncludes(): Record<string, string[]> {
  const globs = fontPackages().map(
    (pkg) => `./node_modules/${pkg}/files/*.woff2`,
  );
  return Object.fromEntries(
    FONT_TRACING_ROUTES.map((route) => [route, [...globs]]),
  );
}
