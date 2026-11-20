/**
 * Slide renderer — SPEC section 8, "Slide format" and "Rendering and storage".
 *
 * Takes the splitter's slides and renders each one to a fixed-size PNG with
 * Satori (JSX -> SVG, text embedded as glyph paths) and resvg (SVG -> PNG).
 * Shiki colors code cards; cards carry bundled Geist fonts, line numbers for
 * code, and a "2 / 5" footer indicator when the splitter set showIndicator.
 *
 * An optional background photo is drawn full-bleed under a dark overlay, with
 * a text shadow and a "Photo by {name} on Unsplash" credit on the first slide.
 * Code cards stay solid unless `usePhotoBehindCode` is set.
 *
 * Each slide is drawn to PNG by resvg and then re-encoded as JPEG, because
 * Instagram documents JPEG as the only image format it accepts and JPEG has no
 * alpha channel to composite. resvg cannot emit JPEG, so `sharp` does the last
 * step: it is the encoder Next itself uses on Vercel, it ships prebuilt
 * binaries for the serverless runtime, and it flattens, colour-converts and
 * encodes in a single pass, which no pure-JS encoder matches. PNG output stays
 * available for the dashboard preview and the sample script, which only need
 * something a browser can open.
 *
 * Pure rendering: the image bytes are returned to the caller. No image upload,
 * no database, no network — a background is passed in as bytes.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ReactNode } from "react";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import { createHighlighter, type BundledLanguage, type Highlighter } from "shiki";
import {
  FONTS,
  fontFileName,
  fontVariants,
  type BundledFont,
} from "./fonts";
import {
  DEFAULT_SLIDE_STYLE,
  resolveTextColor,
  titleBlockHeight,
  titleMetrics,
  titleShownOnSlide,
  wrapTitle,
  type SizeMode,
  type SlideStyle,
} from "./slide-style";
import {
  linesForSlide,
  type ResolvedSplitterConfig,
  type Slide,
  type SplitContentType,
  type SplitResult,
} from "./splitter";

/** SPEC section 8: fixed size 1080 x 1350 px (4:5) for all slides. */
export const SLIDE_WIDTH = 1080;
export const SLIDE_HEIGHT = 1350;

/**
 * JPEG quality for uploaded slides. 91 keeps type edges clean at 1080 x 1350,
 * and a slide encoded this way lands in the low hundreds of kilobytes — far
 * below Instagram's documented 8 MB ceiling.
 */
export const SLIDE_JPEG_QUALITY = 91;

/** What `renderPost` uploads, and the format both Meta publishers accept. */
export const SLIDE_JPEG_CONTENT_TYPE = "image/jpeg";

const MONO_FAMILY = "Geist Mono";
const SANS_FAMILY = "Geist Sans";

/** Shiki theme for the dark code card. */
const CODE_THEME = "github-dark";

type SlideTheme = {
  background: string;
  foreground: string;
  /** Line numbers and the footer indicator. */
  muted: string;
  fontFamily: string;
};

/** Themed background per card type (SPEC: "Themed background"). */
const THEMES: Record<SplitContentType, SlideTheme> = {
  code: {
    background: "#0d1117",
    foreground: "#e6edf3",
    muted: "#7d8590",
    fontFamily: MONO_FAMILY,
  },
  text: {
    background: "#faf9f7",
    foreground: "#18181b",
    muted: "#71717a",
    fontFamily: SANS_FAMILY,
  },
};

/**
 * A background photo, already cropped to the slide size by the caller (the
 * Unsplash URLs in lib/unsplash.ts ask imgix for 1080 x 1350). Bytes or a data
 * URI only: the renderer never fetches anything.
 */
export type BackgroundImage = {
  /** JPEG, PNG or WebP bytes, or an already-built `data:image/...` URI. */
  data: Buffer | Uint8Array | string;
  /** Unsplash credit, drawn on the first slide only. */
  attribution?: { name: string; url?: string };
};

export type SlideBackgroundOptions = {
  background?: BackgroundImage | null;
  /** Off by default: code cards keep their solid theme (SPEC slide format). */
  usePhotoBehindCode?: boolean;
};

/** ~55% black keeps light slide text readable over any photo. */
const PHOTO_OVERLAY = "rgba(0, 0, 0, 0.55)";
const PHOTO_TEXT_SHADOW = "0 2px 12px rgba(0, 0, 0, 0.6)";

/**
 * Colours for one slide. Text cards take their background and ink from the
 * style; code cards keep their dark theme and Shiki palette. A photo wins over
 * the background colour, and the ink falls back to white when it would not
 * read against the overlay.
 */
function resolveTheme(
  contentType: SplitContentType,
  usesPhoto: boolean,
  style: SlideStyle,
): SlideTheme {
  const base = THEMES[contentType];
  if (contentType === "code") {
    return usesPhoto ? { ...base, muted: "#c9d1d9" } : base;
  }

  const background = style.body.backgroundColor;
  const foreground = resolveTextColor(style.body.textColor, background, usesPhoto);
  return {
    background,
    foreground,
    muted: foreground,
    fontFamily: FONTS[style.body.fontFamily].family,
  };
}

type SatoriFont = {
  name: string;
  data: Buffer;
  weight: 400 | 700;
  style: "normal" | "italic";
};

type ColoredToken = { content: string; color?: string };

/**
 * Satori needs the raw woff2 bytes, so fonts are read from node_modules at
 * runtime. Resolving them through the bundler would make Turbopack try to
 * inline every candidate path (a computed require it cannot resolve).
 */
function fontFile(font: BundledFont, file: string): string {
  return path.join(
    process.cwd(),
    "node_modules",
    ...font.pkg.split("/"),
    "files",
    file,
  );
}

let fontsPromise: Promise<SatoriFont[]> | undefined;

/**
 * Every real variant of every bundled family. Only variants that exist are
 * loaded, so Satori can never fake a bold or an italic the font does not have.
 */
function getFonts(): Promise<SatoriFont[]> {
  fontsPromise ??= (async () => {
    const loaded: SatoriFont[] = [];
    for (const font of Object.values(FONTS)) {
      for (const variant of fontVariants(font)) {
        loaded.push({
          name: font.family,
          weight: variant.weight,
          style: variant.style,
          data: await readFile(fontFile(font, fontFileName(font, variant))),
        });
      }
    }
    return loaded;
  })();
  return fontsPromise;
}

export type BundledFontsStatus =
  | { ok: true; fileCount: number }
  | { ok: false; missing: string };

/**
 * Verifies every file the registry can ask Satori to load. A serverless build
 * can trace a package the renderer never reads in development, so the health
 * endpoint checks the real files rather than assuming node_modules is present.
 * The missing entry is a plain file name from this package, which is safe to
 * show in a health response.
 */
export async function bundledFontsStatus(): Promise<BundledFontsStatus> {
  let fileCount = 0;

  for (const font of Object.values(FONTS)) {
    for (const variant of fontVariants(font)) {
      const file = fontFileName(font, variant);
      try {
        await readFile(fontFile(font, file));
      } catch {
        return { ok: false, missing: file };
      }
      fileCount += 1;
    }
  }

  return { ok: true, fileCount };
}

export async function bundledFontsAvailable(): Promise<boolean> {
  try {
    return (await bundledFontsStatus()).ok;
  } catch {
    return false;
  }
}

const CODE_LANGS: BundledLanguage[] = [
  "typescript",
  "javascript",
  "json",
  "css",
  "html",
  "bash",
  "python",
  "markdown",
  "yaml",
  "sql",
];

const LANG_ALIASES: Record<string, BundledLanguage> = {
  ts: "typescript",
  js: "javascript",
  jsx: "jsx",
  tsx: "tsx",
  py: "python",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  yml: "yaml",
  md: "markdown",
};

let highlighterPromise: Promise<Highlighter> | undefined;

function getHighlighter(): Promise<Highlighter> {
  highlighterPromise ??= createHighlighter({ themes: [CODE_THEME], langs: CODE_LANGS });
  return highlighterPromise;
}

/**
 * Colorizes one slide. Tokenizing the slide's own lines keeps multi-line
 * constructs (strings, comments) colored inside the slide; a slide that
 * starts mid-block restarts the grammar, which is the trade-off of taking
 * only slides as input.
 */
async function tokensForSlide(
  slide: Slide,
  language: string | null,
  fallback: string,
): Promise<ColoredToken[][]> {
  const plain = (): ColoredToken[][] =>
    slide.lines.map((line) => [{ content: line.text, color: fallback }]);

  if (!language || slide.lines.length === 0) return plain();

  try {
    const highlighter = await getHighlighter();
    const loaded: string[] = highlighter.getLoadedLanguages();
    const wanted: string[] = [language, LANG_ALIASES[language]].filter(
      (candidate): candidate is string => typeof candidate === "string",
    );
    const lang = wanted.find((candidate) => loaded.includes(candidate));
    if (!lang) return plain();

    const source = slide.lines.map((line) => line.text).join("\n");
    // Safe: `lang` came from getLoadedLanguages(), so Shiki can load it.
    const { tokens } = highlighter.codeToTokens(source, {
      lang: lang as BundledLanguage,
      theme: CODE_THEME,
    });

    return slide.lines.map((line, index) => {
      const tokensForLine = tokens[index];
      return tokensForLine && tokensForLine.length > 0
        ? tokensForLine.map((token) => ({ content: token.content, color: token.color }))
        : [{ content: line.text, color: fallback }];
    });
  } catch {
    return plain();
  }
}

export type SlideRenderInput = {
  /** One slide straight out of `splitSlides()`. */
  slide: Slide;
  /** 0-based position of the slide in the post. */
  index: number;
  /** Total slide count, shown in the "2 / 5" indicator. */
  slideCount: number;
  /** From the splitter; false means a single slide and no indicator. */
  showIndicator: boolean;
  contentType: SplitContentType;
  /** Language for Shiki, when the content is code. */
  language: string | null;
  /** The splitter's resolved config, so layout and capacity always agree. */
  config: ResolvedSplitterConfig;
  /** Body, code and title styling stored with the post. */
  style: SlideStyle;
} & SlideBackgroundOptions;

/** Options shared by every render of a split. */
export type SlideRenderOptions = SlideBackgroundOptions & {
  /** Defaults to the stock style, so existing callers keep their look. */
  style?: SlideStyle;
};

/**
 * The data URI for a usable background, or null to fall back to the solid
 * theme. Invalid or unsupported image bytes fall back instead of throwing.
 */
function backgroundDataUri(input: SlideRenderInput): string | null {
  if (!input.background?.data) return null;
  // A photo behind code is opt-in; text cards take a photo by default.
  if (input.contentType === "code" && input.usePhotoBehindCode !== true) return null;
  return toDataUri(input.background.data);
}

/**
 * Renders a single slide to PNG bytes.
 *
 * A background that even Satori/resvg cannot decode (a truncated download,
 * say) degrades to the solid theme instead of failing the post.
 */
export async function renderSlidePng(input: SlideRenderInput): Promise<Buffer> {
  try {
    return await renderSlideWithBackground(input, backgroundDataUri(input));
  } catch (error) {
    if (!input.background?.data) throw error;
    return renderSlideWithBackground({ ...input, background: null }, null);
  }
}

async function renderSlideWithBackground(
  input: SlideRenderInput,
  backgroundSrc: string | null,
): Promise<Buffer> {
  const usesPhoto = backgroundSrc !== null;
  const theme = resolveTheme(input.contentType, usesPhoto, input.style);
  const isCode = input.contentType === "code";
  const tokens = isCode
    ? await tokensForSlide(input.slide, input.language, theme.foreground)
    : [];

  const element = slideElement(input, theme, tokens, backgroundSrc);
  const svg = await satori(element, {
    width: input.config.slideWidth,
    height: input.config.slideHeight,
    fonts: await getFonts(),
  });

  return new Resvg(svg).render().asPng();
}

/** Renders every slide of a split to PNG bytes, in slide order. */
export async function renderSlidesPng(
  result: SplitResult,
  options: SlideRenderOptions = {},
): Promise<Buffer[]> {
  const style = options.style ?? DEFAULT_SLIDE_STYLE;
  const pngs: Buffer[] = [];
  // Sequential: the first render warms up Satori's layout engine and Shiki.
  for (const [index, slide] of result.slides.entries()) {
    pngs.push(
      await renderSlidePng({
        slide,
        index,
        slideCount: result.slideCount,
        showIndicator: result.showIndicator,
        contentType: result.contentType,
        language: result.language,
        config: result.config,
        style,
        ...options,
      }),
    );
  }
  return pngs;
}

/**
 * The solid colour a card is drawn on. JPEG has no alpha channel, so this is
 * what a transparent pixel gets flattened onto.
 */
export function slideBackgroundColor(
  contentType: SplitContentType,
  style: SlideStyle = DEFAULT_SLIDE_STYLE,
): string {
  return contentType === "code"
    ? THEMES.code.background
    : style.body.backgroundColor;
}

/**
 * Re-encodes a rendered PNG as JPEG.
 *
 * `flatten` composites any alpha onto the card's own background colour rather
 * than onto white, so a soft overlay edge keeps the colour of the card it sits
 * on. `toColourspace("srgb")` pins the colour space, since Instagram converts
 * and re-encodes whatever it downloads and an untagged image invites a shift
 * in the theme colours.
 */
export async function pngToJpeg(png: Buffer, background: string): Promise<Buffer> {
  return sharp(png)
    .flatten({ background })
    .toColourspace("srgb")
    .jpeg({ quality: SLIDE_JPEG_QUALITY, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

/** Renders a single slide straight to the JPEG bytes that get uploaded. */
export async function renderSlideJpeg(input: SlideRenderInput): Promise<Buffer> {
  const png = await renderSlidePng(input);
  return pngToJpeg(png, slideBackgroundColor(input.contentType, input.style));
}

/**
 * Renders every slide of a split to JPEG, in slide order. The encoding runs in
 * parallel: sharp releases the event loop, so the slides overlap instead of
 * being encoded one after another.
 */
export async function renderSlidesJpeg(
  result: SplitResult,
  options: SlideRenderOptions = {},
): Promise<Buffer[]> {
  const pngs = await renderSlidesPng(result, options);
  const background = slideBackgroundColor(
    result.contentType,
    options.style ?? DEFAULT_SLIDE_STYLE,
  );
  return Promise.all(pngs.map((png) => pngToJpeg(png, background)));
}

/**
 * Wraps raw image bytes as a data URI. Returns null for anything the renderer
 * cannot safely hand to Satori, so a missing or bad photo degrades to the
 * solid background instead of failing the render.
 */
function toDataUri(data: Buffer | Uint8Array | string): string | null {
  if (typeof data === "string") {
    return data.startsWith("data:image/") ? data : null;
  }
  const bytes = data instanceof Uint8Array ? data : null;
  if (!bytes || bytes.length < 12) return null;

  const mime = sniffImageMime(bytes);
  if (!mime) return null;
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

/**
 * Advance widths in em per character class, used only to bound the scaled font
 * size. These are rough, but erring high is the safe direction: the bound is
 * there to stop a line leaving the card, so an over-estimate costs a couple of
 * pixels of type size and an under-estimate costs clipped text.
 */
const NARROW_GLYPHS = "iljtfr.,;:!'\"|()[]{}/\\`- ";
const WIDE_GLYPHS = "MWmw@%&#";

/** Estimated rendered width of `text`, in em. */
export function lineEm(text: string): number {
  let em = 0;
  for (const char of text) {
    if (NARROW_GLYPHS.includes(char)) em += 0.32;
    else if (WIDE_GLYPHS.includes(char)) em += 0.95;
    else if (char >= "0" && char <= "9") em += 0.62;
    else if (char !== char.toLowerCase()) em += 0.72;
    else em += 0.54;
  }
  return em;
}

/** Floor for the scaled size: text never gets smaller than this, because a
 * slide that dense has already been split into more slides by the splitter. */
export const TEXT_FONT_MIN = 36;
/** Ceiling for the scaled size: a card with two lines should not turn into a
 * billboard. */
export const TEXT_FONT_MAX = 64;

/**
 * Text cards scale their font to how much text the slide carries: a slide with
 * two lines is drawn larger than a nearly full one. Code cards keep the
 * splitter's monospace size, because their breaks are exact character cuts
 * rather than word wrapping, so their line lengths are already maximal.
 *
 * Exported bounds are the min and max of that scale.
 *
 * The growth is bounded by two things: the vertical room left on the slide,
 * and the width of the longest line. That second bound is what keeps a
 * scaled-up line inside the card. It can only bind below the base size for a
 * line the splitter could not wrap (a single long token), and it is stricter
 * than the splitter's flat `charAspectRatio` for wide glyph runs.
 */
export function computePerSlideFont(
  slide: Slide,
  isText: boolean,
  config: ResolvedSplitterConfig,
): number {
  if (!isText) return config.fontSize;

  const baseFont = config.fontSize;

  // Vertical room: fewer lines on the slide => grow toward TEXT_FONT_MAX.
  const linesPerSlide = Math.max(
    1,
    Math.floor((config.slideHeight - config.verticalPadding) / config.lineHeight),
  );
  const fillRatio = Math.min(1, (slide.lines.length || 1) / linesPerSlide);
  const byHeight = Math.max(
    TEXT_FONT_MIN,
    baseFont + (TEXT_FONT_MAX - baseFont) * (1 - fillRatio),
  );

  // Horizontal room: the longest line must still fit the width. The splitter
  // measures lines with one average ratio, which is honest for prose but
  // optimistic for wide glyphs ("MMMMMMMM"), so the renderer bounds itself with
  // a per-character estimate instead of a flat average.
  const usableWidth =
    config.slideWidth - config.horizontalPadding * 2 - config.lineNumberGutter;
  const widestEm = slide.lines.reduce((max, line) => Math.max(max, lineEm(line.text)), 0);
  const byWidth = widestEm > 0 ? usableWidth / widestEm : TEXT_FONT_MAX;

  // Floor to an even size so rounding cannot push a line back over the edge.
  const size = Math.min(TEXT_FONT_MAX, byHeight, byWidth);
  return Math.max(2, Math.floor(size / 2) * 2);
}

/**
 * The drawn body size for a text slide. "auto" grows sparse slides; the fixed
 * modes scale the base size. Either way the result is bounded by the width of
 * the longest line, so a run of wide glyphs can never leave the card — that
 * bound is what keeps the renderer's overflow guarantee with user fonts.
 */
export function textFontSize(
  slide: Slide,
  config: ResolvedSplitterConfig,
  sizeMode: SizeMode,
): number {
  const base =
    sizeMode === "auto"
      ? computePerSlideFont(slide, true, config)
      : Math.round(config.fontSize);

  const usableWidth =
    config.slideWidth - config.horizontalPadding * 2 - config.lineNumberGutter;
  const widestEm = slide.lines.reduce(
    (max, line) => Math.max(max, lineEm(line.text)),
    0,
  );
  const byWidth = widestEm > 0 ? usableWidth / widestEm : base;
  const size = Math.min(base, byWidth);
  return Math.max(2, Math.floor(size / 2) * 2);
}

/** Text cards scale with the slide unless a fixed size mode is chosen. */
function bodyFontSize(input: SlideRenderInput): number {
  const { slide, contentType, config, style } = input;
  if (contentType === "text") {
    return textFontSize(slide, config, style.body.sizeMode);
  }
  return Math.round(config.fontSize);
}

/**
 * The optional title block: plain text wrapped to two lines, truncated with an
 * ellipsis, with an optional divider underneath. It reserves the same height
 * the splitter subtracted, so body capacity and drawn pixels always agree.
 */
function titleElement(
  input: SlideRenderInput,
  options: {
    width: number;
    offset: number;
    backgroundColor: string;
    usesPhoto: boolean;
    textShadow: string | undefined;
  },
): ReactNode {
  const { style, index } = input;
  if (!titleShownOnSlide(style, index)) return null;

  const title = style.title;
  const font = FONTS[title.fontFamily];
  const { size, lineHeight, averageEm } = titleMetrics(style);
  const perLine = Math.max(1, Math.floor(options.width / (size * averageEm)));
  const lines = wrapTitle(title.text, perLine);
  const color = resolveTextColor(
    title.color,
    options.backgroundColor,
    options.usesPhoto,
  );
  const centered = title.align === "center";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: options.width,
        height: titleBlockHeight(style),
        marginLeft: options.offset,
        alignItems: centered ? "center" : "flex-start",
        flexShrink: 0,
      }}
    >
      {lines.map((line, lineIndex) => (
        <div
          key={lineIndex}
          style={{
            display: "flex",
            width: "100%",
            justifyContent: centered ? "center" : "flex-start",
            fontFamily: font.family,
            fontSize: size,
            lineHeight: `${lineHeight}px`,
            fontWeight: title.weight === "bold" ? 700 : 400,
            fontStyle: title.italic ? "italic" : "normal",
            color,
            whiteSpace: "pre",
            textShadow: options.textShadow,
          }}
        >
          {line}
        </div>
      ))}
      {title.divider ? (
        <div
          style={{
            display: "flex",
            width: 120,
            height: 4,
            marginTop: 24,
            background: color,
            opacity: 0.45,
            flexShrink: 0,
          }}
        />
      ) : null}
    </div>
  );
}

function slideElement(
  input: SlideRenderInput,
  theme: SlideTheme,
  tokens: ColoredToken[][],
  backgroundSrc: string | null,
): ReactNode {
  const { slide, index, slideCount, showIndicator, contentType, config, style } =
    input;
  const isCode = contentType === "code";
  const usesPhoto = backgroundSrc !== null;
  const textShadow = usesPhoto ? PHOTO_TEXT_SHADOW : undefined;
  const credit = usesPhoto
    ? (input.background?.attribution?.name?.trim() ?? "")
    : "";

  // Per-slide font size: auto text slides can grow when they have little text.
  const fontSize = bodyFontSize(input);
  // Keep the config's own line-height ratio as the font scales.
  const lineHeight = Math.round(fontSize * (config.lineHeight / config.fontSize));

  // The same capacity the splitter used, title reservation included.
  const capacity = linesForSlide(config, index);
  const actualLinesOnSlide = Math.min(slide.lines.length, capacity);

  const titleHeight = titleShownOnSlide(style, index)
    ? titleBlockHeight(style)
    : 0;
  const bodyArea = config.slideHeight - config.verticalPadding - titleHeight;
  const usedHeight = actualLinesOnSlide * lineHeight;
  const verticalOffset = Math.max(0, Math.round((bodyArea - usedHeight) / 2));

  const padSide = config.horizontalPadding / 2;
  const usableWidth =
    config.slideWidth - config.horizontalPadding * 2 - config.lineNumberGutter;
  const blockWidth = isCode ? config.lineNumberGutter + usableWidth : usableWidth;
  const blockOffset = (config.slideWidth - padSide * 2 - blockWidth) / 2;
  // Code text starts after the gutter, so the title aligns with the text, not
  // with the line numbers.
  const titleOffset = isCode ? blockOffset + config.lineNumberGutter : blockOffset;

  const bodyFont = isCode
    ? FONTS[style.code.fontFamily]
    : FONTS[style.body.fontFamily];
  const bodyWeight = isCode ? style.code.weight : style.body.weight;
  const bodyItalic = isCode ? style.code.italic : style.body.italic;
  // A photo covers the card colour either way; the colour still has to match
  // what JPEG flattening composites any alpha onto.
  const cardBackground = theme.background;
  const titleBackground = isCode ? theme.background : style.body.backgroundColor;

  const rows = slide.lines.map((line, lineIndex) => (
    <div
      key={lineIndex}
      style={{
        display: "flex",
        flexDirection: "row",
        height: lineHeight,
        alignItems: "center",
      }}
    >
      {isCode ? (
        <div
          style={{
            width: config.lineNumberGutter,
            boxSizing: "border-box",
            paddingRight: 16,
            textAlign: "right",
            color: theme.muted,
            fontFamily: MONO_FAMILY,
            fontSize: Math.round(fontSize * 0.75),
            flexGrow: 0,
            flexShrink: 0,
            textShadow,
          }}
        >
          {/* A continuation carries no number; the space keeps the gutter box
              occupied so the code text stays aligned with the rows above. */}
          {line.number === null ? "\u00a0" : String(line.number)}
        </div>
      ) : null}
      <div
        style={{
          whiteSpace: "pre",
          fontFamily: bodyFont.family,
          fontSize,
          fontWeight: bodyWeight === "bold" ? 700 : 400,
          fontStyle: bodyItalic ? "italic" : "normal",
          color: theme.foreground,
          flexShrink: 0,
          textShadow,
        }}
      >
        {isCode
          ? (tokens[lineIndex] ?? [{ content: line.text, color: theme.foreground }]).map(
              (token, tokenIndex) => (
                <span key={tokenIndex} style={{ color: token.color ?? theme.foreground }}>
                  {token.content}
                </span>
              ),
            )
          : line.text}
      </div>
    </div>
  ));

  return (
    <div
      style={{
        width: config.slideWidth,
        height: config.slideHeight,
        background: cardBackground,
        color: theme.foreground,
        fontFamily: bodyFont.family,
        fontSize,
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        position: "relative",
      }}
    >
      {/* Full-bleed photo, then the overlay, then the text on top. */}
      {usesPhoto ? (
        // Satori lays out SVG, not the DOM; next/image cannot be used here.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={backgroundSrc}
          alt=""
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: config.slideWidth,
            height: config.slideHeight,
            objectFit: "cover",
          }}
        />
      ) : null}
      {usesPhoto ? (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: config.slideWidth,
            height: config.slideHeight,
            background: PHOTO_OVERLAY,
          }}
        />
      ) : null}
      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100%",
          padding: `${config.verticalPadding / 2}px ${padSide}px`,
          boxSizing: "border-box",
        }}
      >
        {titleElement(input, {
          width: usableWidth,
          offset: titleOffset,
          backgroundColor: titleBackground,
          usesPhoto,
          textShadow,
        })}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            width: blockWidth,
            marginLeft: blockOffset,
            marginTop: verticalOffset,
          }}
        >
          {rows}
        </div>
        {/* Unsplash requires crediting the photographer and linking back. */}
        {index === 0 && credit ? (
          <div
            style={{
              position: "absolute",
              left: padSide,
              bottom: 16,
              maxWidth: config.slideWidth - padSide * 2 - 120,
              fontFamily: SANS_FAMILY,
              fontSize: 24,
              color: theme.foreground,
              textShadow,
            }}
          >
            {`Photo by ${credit} on Unsplash`}
          </div>
        ) : null}
        {showIndicator ? (
          <div
            style={{
              position: "absolute",
              right: padSide,
              bottom: 16,
              fontFamily: MONO_FAMILY,
              fontSize: 32,
              fontWeight: 700,
              color: theme.foreground,
              textShadow,
            }}
          >
            {`${index + 1} / ${slideCount}`}
          </div>
        ) : null}
      </div>
    </div>
  );
}
