import { describe, expect, it } from "vitest";
import { BODY_FONT_IDS, type BodyFontId } from "./fonts";
import { lineEm, textFontSize } from "./renderer";
import {
  DEFAULT_SLIDE_STYLE,
  SIZE_SCALE,
  cloneSlideStyle,
  splitterConfigForStyle,
  type SizeMode,
  type SlideStyle,
} from "./slide-style";
import { splitSlides, type ResolvedSplitterConfig } from "./splitter";

/**
 * Capacity must follow the chosen font and weight (bold glyphs are wider) and
 * must account for the title block. These tests pin those rules together with
 * the renderer's worst-case width bound, so wide glyph runs stay on the card
 * for every font/size/weight combination.
 */

const DENSE_TEXT = Array.from(
  { length: 40 },
  (_, index) => `Paragraph ${index + 1}: the quick brown fox jumps over the lazy dog.`,
).join("\n");

const WIDE_TEXT = Array.from(
  { length: 10 },
  () => "MMMMMMMMMM WWWWWWWWWW @@@@@@@@@@ ##########",
).join("\n");

function styleFor(
  fontFamily: BodyFontId,
  weight: "normal" | "bold",
  sizeMode: SizeMode,
): SlideStyle {
  const style = cloneSlideStyle(DEFAULT_SLIDE_STYLE);
  style.body = { ...style.body, fontFamily, weight, sizeMode };
  return style;
}

function split(text: string, style: SlideStyle) {
  return splitSlides({
    text,
    contentType: "text",
    config: splitterConfigForStyle(style, "text"),
  });
}

function usableWidth(config: ResolvedSplitterConfig): number {
  return (
    config.slideWidth - config.horizontalPadding * 2 - config.lineNumberGutter
  );
}

describe("font and weight aware capacity", () => {
  it("bolds hold fewer characters per line than regulars for every font", () => {
    for (const fontFamily of BODY_FONT_IDS) {
      const normal = split(DENSE_TEXT, styleFor(fontFamily, "normal", "medium"));
      const bold = split(DENSE_TEXT, styleFor(fontFamily, "bold", "medium"));

      expect(normal.charCapacity).toBeGreaterThan(0);
      expect(bold.charCapacity).toBeLessThan(normal.charCapacity);
    }
  });

  it("stays sane for every font, size and weight combination", () => {
    const sizes: SizeMode[] = ["auto", "small", "medium", "large"];

    for (const fontFamily of BODY_FONT_IDS) {
      for (const weight of ["normal", "bold"] as const) {
        for (const sizeMode of sizes) {
          const style = styleFor(fontFamily, weight, sizeMode);
          const result = split(DENSE_TEXT, style);

          expect(result.charCapacity).toBeGreaterThanOrEqual(1);
          expect(result.linesPerSlide).toBeGreaterThanOrEqual(1);
          // Small text fits more characters, large text fewer.
          const medium = split(DENSE_TEXT, styleFor(fontFamily, weight, "medium"));
          if (sizeMode === "small") {
            expect(result.charCapacity).toBeGreaterThan(medium.charCapacity);
          }
          if (sizeMode === "large") {
            expect(result.charCapacity).toBeLessThan(medium.charCapacity);
          }
          for (const slide of result.slides) {
            for (const line of slide.lines) {
              // Word-wrapped text never exceeds the capacity it was cut to.
              expect(line.text.length).toBeLessThanOrEqual(result.charCapacity);
            }
          }
        }
      }
    }
  });

  it("keeps the worst-case wide glyphs inside the block for every combination", () => {
    for (const fontFamily of BODY_FONT_IDS) {
      for (const weight of ["normal", "bold"] as const) {
        for (const sizeMode of ["auto", "small", "medium", "large"] as SizeMode[]) {
          const style = styleFor(fontFamily, weight, sizeMode);
          const result = split(WIDE_TEXT, style);
          const config = result.config;

          for (const slide of result.slides) {
            // Auto grows sparse slides; fixed modes use the scaled base size.
            // Both are bounded by the renderer's width estimate.
            const fontSize = textFontSize(slide, config, sizeMode);

            for (const line of slide.lines) {
              expect(fontSize * lineEm(line.text)).toBeLessThanOrEqual(
                usableWidth(config) + 0.5,
              );
            }
          }
        }
      }
    }
  });
});

describe("title capacity", () => {
  it("subtracts the title height from every slide when the title is on all", () => {
    const style = cloneSlideStyle(DEFAULT_SLIDE_STYLE);
    style.title.text = "A title above the body";

    const without = split(DENSE_TEXT, cloneSlideStyle(DEFAULT_SLIDE_STYLE));
    const withTitle = split(DENSE_TEXT, style);

    expect(withTitle.linesPerSlideWithTitle).toBeLessThan(without.linesPerSlide);
    expect(withTitle.firstSlideLinesPerSlide).toBe(withTitle.linesPerSlideWithTitle);
    expect(withTitle.slides[0].lines.length).toBeLessThanOrEqual(
      withTitle.linesPerSlideWithTitle,
    );
  });

  it("reduces only the first slide when showOn is first", () => {
    const style = cloneSlideStyle(DEFAULT_SLIDE_STYLE);
    style.title.text = "First slide only";
    style.title.showOn = "first";

    const result = split(DENSE_TEXT, style);

    expect(result.slides.length).toBeGreaterThan(1);
    expect(result.firstSlideLinesPerSlide).toBe(result.linesPerSlideWithTitle);
    expect(result.firstSlideLinesPerSlide).toBeLessThan(result.linesPerSlide);
    expect(result.slides[0].lines.length).toBeLessThanOrEqual(
      result.firstSlideLinesPerSlide,
    );
    // Later slides get the full body area, so they hold more than slide 0.
    expect(result.slides[1].lines.length).toBeGreaterThan(
      result.slides[0].lines.length,
    );
    expect(result.slides[1].lines.length).toBeLessThanOrEqual(
      result.linesPerSlide,
    );
  });

  it("keeps the ordinary capacity when no title is set", () => {
    const result = split(DENSE_TEXT, cloneSlideStyle(DEFAULT_SLIDE_STYLE));
    expect(result.firstSlideLinesPerSlide).toBe(result.linesPerSlide);
    expect(result.linesPerSlideWithTitle).toBe(result.linesPerSlide);
  });

  it("still guarantees no slide overflows once the title is subtracted", () => {
    const style = cloneSlideStyle(DEFAULT_SLIDE_STYLE);
    style.title.text = "Every slide";
    style.title.size = "XL";
    style.title.divider = true;

    const result = split(DENSE_TEXT, style);
    for (const slide of result.slides) {
      expect(slide.lines.length).toBeLessThanOrEqual(
        result.linesPerSlideWithTitle,
      );
    }
  });
});

describe("size scaling", () => {
  it("uses the documented factors", () => {
    expect(SIZE_SCALE.auto).toBe(1);
    expect(SIZE_SCALE.small).toBe(0.85);
    expect(SIZE_SCALE.medium).toBe(1);
    expect(SIZE_SCALE.large).toBe(1.2);
  });
});
