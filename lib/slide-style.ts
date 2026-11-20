/**
 * Slide style model: body text, code cards and the optional title block.
 *
 * Pure. The same validated object drives the splitter (capacity), the renderer
 * (fonts, colours, title) and the fingerprint, so a stored post always renders
 * exactly what the editor previewed.
 */

import {
  isBodyFontId,
  isCodeFontId,
  FONTS,
  fontById,
  averageEmFor,
  type BodyFontId,
  type CodeFontId,
  type FontId,
  type FontWeightName,
} from "./fonts";
import type { SplitterConfig, SplitContentType } from "./splitter";

export type SizeMode = "auto" | "small" | "medium" | "large";
export type TitleSize = "S" | "M" | "L" | "XL";
export type TitleAlign = "left" | "center";
export type TitleShowOn = "all" | "first";

/** "auto" means black or white, whichever contrasts with the background. */
export type TextColor = string | "auto";

export type BodySlideStyle = {
  fontFamily: BodyFontId;
  sizeMode: SizeMode;
  weight: FontWeightName;
  italic: boolean;
  textColor: TextColor;
  backgroundColor: string;
};

export type CodeSlideStyle = {
  fontFamily: CodeFontId;
  sizeMode: SizeMode;
  weight: FontWeightName;
  italic: boolean;
};

export type TitleSlideStyle = {
  /** Plain text; empty means no title block. Maximum 80 characters. */
  text: string;
  fontFamily: BodyFontId;
  size: TitleSize;
  weight: FontWeightName;
  italic: boolean;
  color: TextColor;
  align: TitleAlign;
  showOn: TitleShowOn;
  divider: boolean;
};

export type SlideStyle = {
  body: BodySlideStyle;
  code: CodeSlideStyle;
  title: TitleSlideStyle;
};

export const DEFAULT_SLIDE_STYLE: SlideStyle = {
  body: {
    fontFamily: "inter",
    sizeMode: "auto",
    weight: "normal",
    italic: false,
    textColor: "#18181b",
    backgroundColor: "#faf9f7",
  },
  code: {
    fontFamily: "geist-mono",
    sizeMode: "auto",
    weight: "normal",
    italic: false,
  },
  title: {
    text: "",
    fontFamily: "inter",
    size: "M",
    weight: "bold",
    italic: false,
    color: "#18181b",
    align: "left",
    showOn: "all",
    divider: true,
  },
};

/** Base sizes the splitter's defaults use; size modes scale these. */
export const BODY_BASE_FONT = 44;
export const BODY_BASE_LINE_HEIGHT = 60;
export const CODE_BASE_FONT = 30;
export const CODE_BASE_LINE_HEIGHT = 44;

export const SIZE_SCALE: Record<SizeMode, number> = {
  // Auto keeps the existing behaviour: the renderer grows sparse text slides.
  auto: 1,
  small: 0.85,
  medium: 1,
  large: 1.2,
};

export const TITLE_SIZES: Record<TitleSize, number> = {
  S: 48,
  M: 60,
  L: 76,
  XL: 96,
};

export const MAX_TITLE_CHARS = 80;
/** The title may occupy at most two lines; the rest is cut with an ellipsis. */
export const MAX_TITLE_LINES = 2;
export const TITLE_LINE_HEIGHT_RATIO = 1.25;
/** Space between the title block and the body. */
export const TITLE_GAP = 40;
/** Divider line plus the space below it. */
export const TITLE_DIVIDER_HEIGHT = 32;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR.test(value);
}

export function normalizeHex(value: string): string {
  return value.toLowerCase();
}

export function isTextColor(value: unknown): value is TextColor {
  return value === "auto" || isHexColor(value);
}

/** Deep, order-independent copy safe to send to the client or store. */
export function cloneSlideStyle(style: SlideStyle): SlideStyle {
  return {
    body: { ...style.body },
    code: { ...style.code },
    title: { ...style.title },
  };
}

export function hasTitle(style: SlideStyle): boolean {
  return style.title.text.trim() !== "";
}

/** True when the title block is drawn on this slide. */
export function titleShownOnSlide(style: SlideStyle, index: number): boolean {
  if (!hasTitle(style)) return false;
  return style.title.showOn === "all" || index === 0;
}

/**
 * Vertical space the title block takes on every slide that shows it. Two lines
 * are always reserved so the splitter and the renderer agree without having to
 * measure the text first; a one-line title simply has empty space below it.
 */
export function titleBlockHeight(style: SlideStyle): number {
  if (!hasTitle(style)) return 0;
  const size = TITLE_SIZES[style.title.size];
  const lineHeight = Math.round(size * TITLE_LINE_HEIGHT_RATIO);
  return (
    lineHeight * MAX_TITLE_LINES +
    TITLE_GAP +
    (style.title.divider ? TITLE_DIVIDER_HEIGHT : 0)
  );
}

/** The splitter config that matches a style, so capacity and pixels agree. */
export function splitterConfigForStyle(
  style: SlideStyle,
  contentType: SplitContentType,
): SplitterConfig {
  const isCode = contentType === "code";
  const sizeMode = isCode ? style.code.sizeMode : style.body.sizeMode;
  const scale = SIZE_SCALE[sizeMode];
  const baseFont = isCode ? CODE_BASE_FONT : BODY_BASE_FONT;
  const baseLine = isCode ? CODE_BASE_LINE_HEIGHT : BODY_BASE_LINE_HEIGHT;

  return {
    fontSize: baseFont * scale,
    lineHeight: Math.round(baseLine * scale),
    // Italic faces are usually a little wider; the estimate leans wide rather
    // than under-measuring, because under-measuring clips text.
    charAspectRatio: isCode
      ? averageEmFor(style.code.fontFamily, style.code.weight)
      : averageEmFor(style.body.fontFamily, style.body.weight) +
        (style.body.italic ? 0.02 : 0),
    fontFamily: isCode ? style.code.fontFamily : style.body.fontFamily,
    fontWeight: isCode ? style.code.weight : style.body.weight,
    titleHeight: titleBlockHeight(style),
    titleOnFirstSlideOnly: style.title.showOn === "first",
  };
}

// ---------------------------------------------------------------------------
// Colour and contrast
// ---------------------------------------------------------------------------

export type Rgb = { r: number; g: number; b: number };

export function hexToRgb(hex: string): Rgb | null {
  if (!isHexColor(hex)) return null;
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

function channelToLinear(value: number): number {
  const channel = value / 255;
  return channel <= 0.03928
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);
}

/** WCAG 2.x relative luminance (0 = black, 1 = white). */
export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  return (
    0.2126 * channelToLinear(rgb.r) +
    0.7152 * channelToLinear(rgb.g) +
    0.0722 * channelToLinear(rgb.b)
  );
}

/**
 * WCAG contrast ratio between two hex colours, from 1 (identical) to 21
 * (black on white). Pure; used by the validator's warnings and the tests.
 */
export function contrastRatio(first: string, second: string): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

export const MIN_CONTRAST_RATIO = 4.5;

export function contrastPasses(
  foreground: string,
  background: string,
  minimum: number = MIN_CONTRAST_RATIO,
): boolean {
  return contrastRatio(foreground, background) >= minimum;
}

/** Black or white, whichever reads better on the background. */
export function autoTextColor(background: string): "#000000" | "#ffffff" {
  const black = contrastRatio("#000000", background);
  const white = contrastRatio("#ffffff", background);
  return black >= white ? "#000000" : "#ffffff";
}

/**
 * A white photo under the 55% black overlay lands near #737373, which is the
 * worst case a chosen ink has to survive. Dark ink on the overlay fails this
 * and is replaced with white, as the slide rules require.
 */
export const PHOTO_OVERLAY_APPROX = "#737373";

/**
 * The colour actually drawn for body or title text. Without a photo, "auto"
 * picks black or white for the chosen background. With a photo the photo and
 * overlay win: the chosen colour stays unless it is poor against the overlay,
 * in which case white is used.
 */
export function resolveTextColor(
  color: TextColor,
  backgroundColor: string,
  usesPhoto: boolean,
): string {
  if (color === "auto") {
    return usesPhoto ? "#ffffff" : autoTextColor(backgroundColor);
  }
  if (!usesPhoto) return color;
  return contrastPasses(color, PHOTO_OVERLAY_APPROX) ? color : "#ffffff";
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type StyleParseResult =
  | { ok: true; value: SlideStyle }
  | { ok: false; error: string };

const BODY_KEYS = new Set([
  "fontFamily",
  "sizeMode",
  "weight",
  "italic",
  "textColor",
  "backgroundColor",
]);
const CODE_KEYS = new Set(["fontFamily", "sizeMode", "weight", "italic"]);
const TITLE_KEYS = new Set([
  "text",
  "fontFamily",
  "size",
  "weight",
  "italic",
  "color",
  "align",
  "showOn",
  "divider",
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function unknownKey(
  record: Record<string, unknown>,
  allowed: Set<string>,
): string | null {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) return key;
  }
  return null;
}

const SIZE_MODES: readonly SizeMode[] = ["auto", "small", "medium", "large"];
const TITLE_SIZES_LIST: readonly TitleSize[] = ["S", "M", "L", "XL"];

function parseWeight(value: unknown): FontWeightName | null {
  return value === "normal" || value === "bold" ? value : null;
}

function parseSizeMode(value: unknown): SizeMode | null {
  return typeof value === "string" && SIZE_MODES.includes(value as SizeMode)
    ? (value as SizeMode)
    : null;
}

function parseBody(value: unknown, base: BodySlideStyle): BodySlideStyle | string {
  const record = asRecord(value);
  if (!record) return "body must be an object.";

  const extra = unknownKey(record, BODY_KEYS);
  if (extra) return `body.${extra} is not a recognised field.`;

  const next: BodySlideStyle = { ...base };

  if (record.fontFamily !== undefined) {
    if (!isBodyFontId(record.fontFamily)) {
      return `body.fontFamily must be one of ${BODY_FONT_IDS_TEXT}.`;
    }
    next.fontFamily = record.fontFamily;
  }
  if (record.sizeMode !== undefined) {
    const mode = parseSizeMode(record.sizeMode);
    if (!mode) return 'body.sizeMode must be "auto", "small", "medium" or "large".';
    next.sizeMode = mode;
  }
  if (record.weight !== undefined) {
    const weight = parseWeight(record.weight);
    if (!weight) return 'body.weight must be "normal" or "bold".';
    next.weight = weight;
  }
  if (record.italic !== undefined) {
    if (typeof record.italic !== "boolean") return "body.italic must be true or false.";
    next.italic = record.italic;
  }
  if (record.textColor !== undefined) {
    if (!isTextColor(record.textColor)) {
      return 'body.textColor must be "auto" or a #rrggbb colour.';
    }
    next.textColor =
      record.textColor === "auto" ? "auto" : normalizeHex(record.textColor);
  }
  if (record.backgroundColor !== undefined) {
    if (!isHexColor(record.backgroundColor)) {
      return "body.backgroundColor must be a #rrggbb colour.";
    }
    next.backgroundColor = normalizeHex(record.backgroundColor);
  }

  if (next.italic && !FONTS[next.fontFamily].hasItalic) {
    return `${FONTS[next.fontFamily].label} has no italic variant.`;
  }
  return next;
}

const BODY_FONT_IDS_TEXT =
  "inter, lora, source-sans-3 or merriweather";

function parseCode(
  value: unknown,
  base: CodeSlideStyle,
): CodeSlideStyle | string {
  const record = asRecord(value);
  if (!record) return "code must be an object.";

  const extra = unknownKey(record, CODE_KEYS);
  if (extra) return `code.${extra} is not a recognised field.`;

  const next: CodeSlideStyle = { ...base };

  if (record.fontFamily !== undefined) {
    if (!isCodeFontId(record.fontFamily)) {
      return "code.fontFamily must be geist-mono or jetbrains-mono.";
    }
    next.fontFamily = record.fontFamily;
  }
  if (record.sizeMode !== undefined) {
    const mode = parseSizeMode(record.sizeMode);
    if (!mode) return 'code.sizeMode must be "auto", "small", "medium" or "large".';
    next.sizeMode = mode;
  }
  if (record.weight !== undefined) {
    const weight = parseWeight(record.weight);
    if (!weight) return 'code.weight must be "normal" or "bold".';
    next.weight = weight;
  }
  if (record.italic !== undefined) {
    if (typeof record.italic !== "boolean") return "code.italic must be true or false.";
    next.italic = record.italic;
  }

  if (next.italic && !FONTS[next.fontFamily].hasItalic) {
    return `${FONTS[next.fontFamily].label} has no italic variant.`;
  }
  return next;
}

function parseTitle(
  value: unknown,
  base: TitleSlideStyle,
): TitleSlideStyle | string {
  const record = asRecord(value);
  if (!record) return "title must be an object.";

  const extra = unknownKey(record, TITLE_KEYS);
  if (extra) return `title.${extra} is not a recognised field.`;

  const next: TitleSlideStyle = { ...base };

  if (record.text !== undefined) {
    if (typeof record.text !== "string") return "title.text must be a string.";
    // Plain text: newlines and runs of spaces collapse so the title can only
    // ever occupy its two lines.
    const collapsed = record.text.replace(/\s+/g, " ").trim();
    if (collapsed.length > MAX_TITLE_CHARS) {
      return `title.text is too long: ${MAX_TITLE_CHARS} characters max.`;
    }
    next.text = collapsed;
  }
  if (record.fontFamily !== undefined) {
    if (!isBodyFontId(record.fontFamily)) {
      return `title.fontFamily must be one of ${BODY_FONT_IDS_TEXT}.`;
    }
    next.fontFamily = record.fontFamily;
  }
  if (record.size !== undefined) {
    if (typeof record.size !== "string" || !TITLE_SIZES_LIST.includes(record.size as TitleSize)) {
      return 'title.size must be "S", "M", "L" or "XL".';
    }
    next.size = record.size as TitleSize;
  }
  if (record.weight !== undefined) {
    const weight = parseWeight(record.weight);
    if (!weight) return 'title.weight must be "normal" or "bold".';
    next.weight = weight;
  }
  if (record.italic !== undefined) {
    if (typeof record.italic !== "boolean") return "title.italic must be true or false.";
    next.italic = record.italic;
  }
  if (record.color !== undefined) {
    if (!isTextColor(record.color)) {
      return 'title.color must be "auto" or a #rrggbb colour.';
    }
    next.color = record.color === "auto" ? "auto" : normalizeHex(record.color);
  }
  if (record.align !== undefined) {
    if (record.align !== "left" && record.align !== "center") {
      return 'title.align must be "left" or "center".';
    }
    next.align = record.align;
  }
  if (record.showOn !== undefined) {
    if (record.showOn !== "all" && record.showOn !== "first") {
      return 'title.showOn must be "all" or "first".';
    }
    next.showOn = record.showOn;
  }
  if (record.divider !== undefined) {
    if (typeof record.divider !== "boolean") {
      return "title.divider must be true or false.";
    }
    next.divider = record.divider;
  }

  if (next.italic && !FONTS[next.fontFamily].hasItalic) {
    return `${FONTS[next.fontFamily].label} has no italic variant.`;
  }
  return next;
}

/**
 * Strictly validates a style object. Unknown fields are rejected rather than
 * ignored, so a typo cannot silently ship a different slide than the editor
 * showed. Missing sections fall back to `base` (the defaults, or a stored
 * style for a partial update).
 */
export function parseSlideStyle(
  value: unknown,
  base: SlideStyle = DEFAULT_SLIDE_STYLE,
): StyleParseResult {
  const record = asRecord(value);
  if (!record) return { ok: false, error: "style must be an object." };

  const extra = unknownKey(record, new Set(["body", "code", "title"]));
  if (extra) return { ok: false, error: `style.${extra} is not a recognised field.` };

  let body = base.body;
  let code = base.code;
  let title = base.title;

  if (record.body !== undefined) {
    const parsed = parseBody(record.body, base.body);
    if (typeof parsed === "string") return { ok: false, error: parsed };
    body = parsed;
  }
  if (record.code !== undefined) {
    const parsed = parseCode(record.code, base.code);
    if (typeof parsed === "string") return { ok: false, error: parsed };
    code = parsed;
  }
  if (record.title !== undefined) {
    const parsed = parseTitle(record.title, base.title);
    if (typeof parsed === "string") return { ok: false, error: parsed };
    title = parsed;
  }

  return { ok: true, value: { body, code, title } };
}

/**
 * The style stored on a post, or the stock style when it is missing or no
 * longer valid (an older row, or a hand-edited column). Rendering must never
 * fail because of stored data, so this falls back instead of throwing.
 */
export function styleFromStored(value: unknown): SlideStyle {
  const parsed = parseSlideStyle(
    value === null || value === undefined ? {} : value,
    cloneSlideStyle(DEFAULT_SLIDE_STYLE),
  );
  return parsed.ok ? parsed.value : cloneSlideStyle(DEFAULT_SLIDE_STYLE);
}

/** True when the two styles render identical pixels. */
export function stylesEqual(first: SlideStyle, second: SlideStyle): boolean {
  return canonicalStyle(first) === canonicalStyle(second);
}

/** Stable JSON used by fingerprints and equality checks. */
export function canonicalStyle(style: SlideStyle): string {
  return JSON.stringify({
    body: style.body,
    code: style.code,
    title: style.title,
  });
}

/** The font family the renderer should load for a style and content type. */
export function styleFontIds(style: SlideStyle): FontId[] {
  const ids: FontId[] = [
    style.body.fontFamily,
    style.code.fontFamily,
    style.title.fontFamily,
  ];
  return [...new Set(ids)];
}

/** Title text wrapped to at most two lines, with an ellipsis past that. */
export function wrapTitle(text: string, maxCharsPerLine: number): string[] {
  const capacity = Math.max(1, Math.floor(maxCharsPerLine));
  const words = text.trim().split(" ").filter((word) => word !== "");
  if (words.length === 0) return [];

  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current === "" ? word : `${current} ${word}`;
    if (candidate.length <= capacity) {
      current = candidate;
      continue;
    }
    if (current !== "") {
      lines.push(current);
      current = "";
      if (lines.length === MAX_TITLE_LINES) break;
    }
    if (word.length > capacity) {
      // A single long word: cut it and keep the ellipsis inside the line.
      lines.push(`${word.slice(0, capacity - 1)}…`);
      current = "";
      if (lines.length === MAX_TITLE_LINES) break;
    } else {
      current = word;
    }
  }

  if (lines.length < MAX_TITLE_LINES && current !== "") lines.push(current);

  const consumed = lines.join(" ");
  const remaining = text.trim();
  if (lines.length === MAX_TITLE_LINES && consumed.length < remaining.length) {
    const last = lines[MAX_TITLE_LINES - 1];
    lines[MAX_TITLE_LINES - 1] =
      last.length >= capacity
        ? `${last.slice(0, capacity - 1)}…`
        : `${last}…`;
  }

  return lines;
}

/** Font size for the title block on a slide. */
export function titleFontSize(style: SlideStyle): number {
  return TITLE_SIZES[style.title.size];
}

/** The metrics the title wrapper needs, kept next to the style rules. */
export function titleMetrics(style: SlideStyle): {
  size: number;
  lineHeight: number;
  averageEm: number;
} {
  const size = titleFontSize(style);
  return {
    size,
    lineHeight: Math.round(size * TITLE_LINE_HEIGHT_RATIO),
    averageEm: averageEmFor(style.title.fontFamily, style.title.weight),
  };
}

export { fontById };
