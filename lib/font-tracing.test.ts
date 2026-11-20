import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import {
  checkFonts,
} from "./health";
import {
  FONTS,
  fontFileName,
  fontVariants,
  type BundledFont,
} from "./fonts";
import {
  FONT_TRACING_ROUTES,
  fontPackages,
  fontTracingIncludes,
} from "./font-tracing";
import { bundledFontsStatus } from "./renderer";

/**
 * A font the registry can load but the production build does not trace would
 * fail on the first render in a serverless deployment. These tests pin the
 * include list to the registry, and pin the health check to the real files.
 */

/** Minimal glob support: `**` crosses directories, `*` does not. */
function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\u0000/g, ".*");
  return new RegExp(`^${escaped}$`);
}

function matches(pattern: string, value: string): boolean {
  return globToRegExp(pattern).test(value);
}

function tracedIncludes(): Record<string, string[]> {
  return (
    (nextConfig.outputFileTracingIncludes as
      | Record<string, string[]>
      | undefined) ?? {}
  );
}

function includesForRoute(route: string): string[] {
  return Object.entries(tracedIncludes())
    .filter(([key]) => key === route || matches(key, route))
    .flatMap(([, patterns]) => patterns ?? []);
}

function fontFile(font: BundledFont, variantIndex: number): string {
  const variant = fontVariants(font)[variantIndex];
  return `./node_modules/${font.pkg}/files/${fontFileName(font, variant)}`;
}

describe("font file tracing", () => {
  it("covers every registry package in the production config", () => {
    const packages = fontPackages();
    expect(packages.length).toBeGreaterThanOrEqual(6);

    for (const route of FONT_TRACING_ROUTES) {
      const patterns = includesForRoute(route);
      expect(patterns.length).toBeGreaterThan(0);

      for (const pkg of packages) {
        expect(
          patterns.some((pattern) => matches(pattern, `./node_modules/${pkg}/files/x.woff2`)),
          `${route} does not trace ${pkg}`,
        ).toBe(true);
      }
    }
  });

  it("covers every file the registry can load on every route that reads fonts", () => {
    for (const font of Object.values(FONTS)) {
      const variants = fontVariants(font);
      expect(variants.length).toBeGreaterThan(0);

      for (let index = 0; index < variants.length; index += 1) {
        const file = fontFile(font, index);
        for (const route of FONT_TRACING_ROUTES) {
          const patterns = includesForRoute(route);
          expect(
            patterns.some((pattern) => matches(pattern, file)),
            `${file} is not traced for ${route}`,
          ).toBe(true);
        }
      }
    }
  });

  it("checks the routes that actually render or verify fonts", () => {
    expect([...FONT_TRACING_ROUTES]).toEqual(
      expect.arrayContaining([
        "/api/render/preview",
        "/api/posts",
        "/api/posts/[id]",
        "/api/health",
      ]),
    );
  });

  it("would fail for a package that is not in the config", () => {
    const patterns = includesForRoute("/api/health");
    const uncovered = "./node_modules/@fontsource/not-bundled/files/x.woff2";
    expect(patterns.some((pattern) => matches(pattern, uncovered))).toBe(false);
  });

  it("generates the includes from the registry itself", () => {
    const generated = fontTracingIncludes();
    expect(Object.keys(generated)).toEqual([...FONT_TRACING_ROUTES]);
    for (const patterns of Object.values(generated)) {
      for (const pkg of fontPackages()) {
        expect(patterns).toContain(`./node_modules/${pkg}/files/*.woff2`);
      }
    }
  });
});

describe("runtime font check", () => {
  const originalCwd = process.cwd();
  const tempDirs: string[] = [];

  afterEach(async () => {
    if (process.cwd() !== originalCwd) process.chdir(originalCwd);
    await Promise.all(
      tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
    );
  });

  it("finds every registered file", async () => {
    const status = await bundledFontsStatus();
    expect(status.ok).toBe(true);
    if (!status.ok) return;

    const expected = Object.values(FONTS).reduce(
      (total, font) => total + fontVariants(font).length,
      0,
    );
    expect(status.fileCount).toBe(expected);

    const health = await checkFonts();
    expect(health).toEqual({
      ok: true,
      message: `Bundled fonts were found (${expected} files).`,
    });
  });

  it("names the first missing file when node_modules is not there", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "codesync-fonts-"));
    tempDirs.push(dir);
    process.chdir(dir);

    const status = await bundledFontsStatus();
    expect(status.ok).toBe(false);
    if (status.ok) return;

    // A plain file name from the registry, never an absolute path.
    expect(status.missing).toMatch(/^[a-z0-9-]+-latin-\d{3}-(normal|italic)\.woff2$/);
    expect(status.missing).not.toContain("/");

    const health = await checkFonts();
    expect(health.ok).toBe(false);
    expect(health.message).toContain(status.missing);
    expect(health.message.startsWith("Bundled font file is missing: ")).toBe(true);
  });
});
