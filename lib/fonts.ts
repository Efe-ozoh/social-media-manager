/**
 * The bundled fonts a slide style may choose from.
 *
 * Every family here ships its own regular and bold files, and italic variants
 * only where the upstream project really drew them — bold and italic are never
 * synthesised. A font without a variant reports it, so the Compose UI disables
 * that toggle and the style validator rejects it.
 *
 * Licences (all SIL Open Font License 1.1, files under node_modules):
 *   - Inter            © The Inter Project Authors
 *   - Lora             © The Lora Project Authors
 *   - Source Sans 3    © Google Inc.
 *   - Merriweather     © The Merriweather Project Authors
 *   - JetBrains Mono   © The JetBrains Mono Project Authors
 *   - Geist Sans/Mono  © Vercel, bundled with the app since the first renderer
 *
 * The four selectable body fonts (Inter, Lora, Source Sans 3, Merriweather)
 * each ship real 400/700 normal and italic files. Geist Sans/Mono stay bundled
 * for the credits, footer indicator and as the upright-only code choice.
 *
 * The average width per weight is the splitter's character-width estimate. Bold
 * glyphs are wider than regular ones, so the bold ratio is always larger; the
 * renderer still bounds each line with `lineEm` so a run of wide glyphs cannot
 * leave the card.
 */

export type BodyFontId = "inter" | "lora" | "source-sans-3" | "merriweather";
export type CodeFontId = "geist-mono" | "jetbrains-mono";
export type ChromeFontId = "geist-sans" | "geist-mono";
export type FontId = BodyFontId | CodeFontId | ChromeFontId;

export type FontWeightName = "normal" | "bold";

export type BundledFont = {
  id: FontId;
  /** Shown in the Compose picker. */
  label: string;
  /** Satori family name; also the CSS family for the picker preview. */
  family: string;
  /** @fontsource package that ships the files. */
  pkg: string;
  /** Prefix of the file names inside `<pkg>/files`. */
  slug: string;
  /** SPDX identifier; every family here is OFL-1.1. */
  license: "OFL-1.1";
  kind: "sans" | "serif" | "mono";
  hasBold: boolean;
  hasItalic: boolean;
  /** Average glyph advance in em, per weight (the splitter's estimate). */
  averageEm: Record<FontWeightName, number>;
};

export const FONTS: Record<FontId, BundledFont> = {
  "geist-sans": {
    id: "geist-sans",
    label: "Geist Sans",
    family: "Geist Sans",
    pkg: "@fontsource/geist-sans",
    slug: "geist-sans",
    license: "OFL-1.1",
    kind: "sans",
    hasBold: true,
    // Geist Sans ships no italic face, so the toggle stays off for it.
    hasItalic: false,
    averageEm: { normal: 0.55, bold: 0.6 },
  },
  inter: {
    id: "inter",
    label: "Inter",
    family: "Inter",
    pkg: "@fontsource/inter",
    slug: "inter",
    license: "OFL-1.1",
    kind: "sans",
    hasBold: true,
    hasItalic: true,
    averageEm: { normal: 0.55, bold: 0.6 },
  },
  lora: {
    id: "lora",
    label: "Lora",
    family: "Lora",
    pkg: "@fontsource/lora",
    slug: "lora",
    license: "OFL-1.1",
    kind: "serif",
    hasBold: true,
    hasItalic: true,
    averageEm: { normal: 0.52, bold: 0.56 },
  },
  "source-sans-3": {
    id: "source-sans-3",
    label: "Source Sans 3",
    family: "Source Sans 3",
    pkg: "@fontsource/source-sans-3",
    slug: "source-sans-3",
    license: "OFL-1.1",
    kind: "sans",
    hasBold: true,
    hasItalic: true,
    averageEm: { normal: 0.53, bold: 0.57 },
  },
  merriweather: {
    id: "merriweather",
    label: "Merriweather",
    family: "Merriweather",
    pkg: "@fontsource/merriweather",
    slug: "merriweather",
    license: "OFL-1.1",
    kind: "serif",
    hasBold: true,
    hasItalic: true,
    averageEm: { normal: 0.58, bold: 0.63 },
  },
  "geist-mono": {
    id: "geist-mono",
    label: "Geist Mono",
    family: "Geist Mono",
    pkg: "@fontsource/geist-mono",
    slug: "geist-mono",
    license: "OFL-1.1",
    kind: "mono",
    hasBold: true,
    // Fontsource ships oblique files, but Geist Mono has no drawn italic, so it
    // is offered as upright only rather than faked.
    hasItalic: false,
    averageEm: { normal: 0.6, bold: 0.6 },
  },
  "jetbrains-mono": {
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    family: "JetBrains Mono",
    pkg: "@fontsource/jetbrains-mono",
    slug: "jetbrains-mono",
    license: "OFL-1.1",
    kind: "mono",
    hasBold: true,
    hasItalic: true,
    averageEm: { normal: 0.6, bold: 0.6 },
  },
};

export const BODY_FONT_IDS: readonly BodyFontId[] = [
  "inter",
  "lora",
  "source-sans-3",
  "merriweather",
];

export const CODE_FONT_IDS: readonly CodeFontId[] = [
  "geist-mono",
  "jetbrains-mono",
];

export function isBodyFontId(value: unknown): value is BodyFontId {
  return typeof value === "string" && BODY_FONT_IDS.includes(value as BodyFontId);
}

export function isCodeFontId(value: unknown): value is CodeFontId {
  return typeof value === "string" && CODE_FONT_IDS.includes(value as CodeFontId);
}

export function fontById(id: FontId): BundledFont {
  return FONTS[id];
}

export function averageEmFor(id: FontId, weight: FontWeightName): number {
  return FONTS[id].averageEm[weight];
}

export type FontFileVariant = {
  weight: 400 | 700;
  style: "normal" | "italic";
};

/**
 * Every variant that really exists for a family. A family without italics
 * returns upright only, which is what the UI and validator check against.
 */
export function fontVariants(font: BundledFont): FontFileVariant[] {
  const variants: FontFileVariant[] = [{ weight: 400, style: "normal" }];
  if (font.hasBold) variants.push({ weight: 700, style: "normal" });
  if (font.hasItalic) {
    variants.push({ weight: 400, style: "italic" });
    if (font.hasBold) variants.push({ weight: 700, style: "italic" });
  }
  return variants;
}

/** File name inside `@fontsource/<pkg>/files` for one variant. */
export function fontFileName(
  font: BundledFont,
  variant: FontFileVariant,
): string {
  return `${font.slug}-latin-${variant.weight}-${variant.style}.woff2`;
}
