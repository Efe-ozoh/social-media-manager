import { access } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BODY_FONT_IDS,
  CODE_FONT_IDS,
  FONTS,
  fontFileName,
  fontVariants,
} from "./fonts";
import {
  DEFAULT_SLIDE_STYLE,
  autoTextColor,
  cloneSlideStyle,
  contrastRatio,
  isHexColor,
  parseSlideStyle,
  resolveTextColor,
  splitterConfigForStyle,
  styleFromStored,
  titleBlockHeight,
  wrapTitle,
} from "./slide-style";

describe("parseSlideStyle", () => {
  it("fills in the stock style for an empty object", () => {
    const result = parseSlideStyle({});
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(DEFAULT_SLIDE_STYLE);
  });

  it("rejects unknown fields at every level", () => {
    for (const value of [
      { body: { colour: "#ffffff" } },
      { code: { weight: "normal", foo: true } },
      { title: { text: "Hi", footer: true } },
      { footer: "no" },
    ]) {
      const result = parseSlideStyle(value);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toContain("not a recognised field");
    }
  });

  it("validates both colours strictly", () => {
    for (const textColor of ["red", "#fff", "#12345g", "123456", ""]) {
      expect(parseSlideStyle({ body: { textColor } }).ok).toBe(false);
    }
    for (const backgroundColor of ["#FFF", "rgb(0,0,0)", "#1234567"]) {
      expect(parseSlideStyle({ body: { backgroundColor } }).ok).toBe(false);
    }

    const auto = parseSlideStyle({
      body: { textColor: "auto", backgroundColor: "#ABCDEF" },
    });
    expect(auto.ok).toBe(true);
    if (!auto.ok) return;
    expect(auto.value.body.textColor).toBe("auto");
    // Hex colours are normalised so equal styles fingerprint equally.
    expect(auto.value.body.backgroundColor).toBe("#abcdef");
  });

  it("accepts only bundled fonts, in the right group", () => {
    expect(parseSlideStyle({ body: { fontFamily: "comic-sans" } }).ok).toBe(false);
    expect(parseSlideStyle({ body: { fontFamily: "jetbrains-mono" } }).ok).toBe(false);
    expect(parseSlideStyle({ code: { fontFamily: "inter" } }).ok).toBe(false);
    expect(parseSlideStyle({ body: { fontFamily: "lora" } }).ok).toBe(true);
    expect(parseSlideStyle({ code: { fontFamily: "jetbrains-mono" } }).ok).toBe(true);
  });

  it("refuses italic on a font that has no italic face", () => {
    // Geist Sans is chrome only (credits and the footer indicator), so it is
    // not a selectable body font.
    expect(parseSlideStyle({ body: { fontFamily: "geist-sans" } }).ok).toBe(false);

    expect(
      parseSlideStyle({ body: { fontFamily: "inter", italic: true } }).ok,
    ).toBe(true);
    // Geist Mono ships oblique files but no drawn italic; do not fake it.
    const mono = parseSlideStyle({
      code: { fontFamily: "geist-mono", italic: true },
    });
    expect(mono.ok).toBe(false);
    if (!mono.ok) expect(mono.error).toContain("italic");
    expect(
      parseSlideStyle({ code: { fontFamily: "jetbrains-mono", italic: true } })
        .ok,
    ).toBe(true);
  });

  it("validates sizes, weight and booleans", () => {
    expect(parseSlideStyle({ body: { sizeMode: "huge" } }).ok).toBe(false);
    expect(parseSlideStyle({ body: { weight: "black" } }).ok).toBe(false);
    expect(parseSlideStyle({ body: { italic: "yes" } }).ok).toBe(false);
    expect(parseSlideStyle({ code: { sizeMode: "large" } }).ok).toBe(true);
    expect(parseSlideStyle({ title: { size: "XXL" } }).ok).toBe(false);
    expect(parseSlideStyle({ title: { size: "XL" } }).ok).toBe(true);
  });

  it("validates the title block", () => {
    expect(parseSlideStyle({ title: { text: 42 } }).ok).toBe(false);
    expect(
      parseSlideStyle({ title: { text: "x".repeat(81) } }).ok,
    ).toBe(false);
    expect(parseSlideStyle({ title: { align: "right" } }).ok).toBe(false);
    expect(parseSlideStyle({ title: { showOn: "last" } }).ok).toBe(false);
    expect(parseSlideStyle({ title: { divider: "yes" } }).ok).toBe(false);

    const collapsed = parseSlideStyle({
      title: { text: "  Two\n lines\there  " },
    });
    expect(collapsed.ok).toBe(true);
    if (!collapsed.ok) return;
    expect(collapsed.value.title.text).toBe("Two lines here");
  });

  it("merges a partial update onto the stored style", () => {
    const base = cloneSlideStyle(DEFAULT_SLIDE_STYLE);
    base.body.fontFamily = "lora";
    base.title.text = "Kept";

    const result = parseSlideStyle({ body: { weight: "bold" } }, base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.body.fontFamily).toBe("lora");
    expect(result.value.body.weight).toBe("bold");
    expect(result.value.title.text).toBe("Kept");
  });

  it("falls back to the stock style for missing or unreadable stored data", () => {
    expect(styleFromStored(null)).toEqual(DEFAULT_SLIDE_STYLE);
    expect(styleFromStored({ body: { fontFamily: "nope" } })).toEqual(
      DEFAULT_SLIDE_STYLE,
    );
  });
});

describe("contrast", () => {
  it("computes the WCAG ratio", () => {
    // Hand-computed reference values from the WCAG definition.
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
    // #767676 on white is the AA boundary colour (~4.54:1).
    expect(contrastRatio("#767676", "#ffffff")).toBeGreaterThan(4.5);
    expect(contrastRatio("#808080", "#ffffff")).toBeLessThan(4.5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });

  it("picks black or white for the background", () => {
    expect(autoTextColor("#ffffff")).toBe("#000000");
    expect(autoTextColor("#000000")).toBe("#ffffff");
    expect(autoTextColor("#faf9f7")).toBe("#000000");
    expect(autoTextColor("#0d1117")).toBe("#ffffff");
  });

  it("lets the photo overlay win over the chosen colour", () => {
    // Dark ink cannot read on the 55% black overlay: fall back to white.
    expect(resolveTextColor("#18181b", "#ffffff", true)).toBe("#ffffff");
    // A very light ink survives the overlay and is kept as chosen.
    expect(resolveTextColor("#fffbe6", "#000000", true)).toBe("#fffbe6");
    expect(resolveTextColor("auto", "#ffffff", true)).toBe("#ffffff");
    // Without a photo the chosen colour is honoured.
    expect(resolveTextColor("#18181b", "#ffffff", false)).toBe("#18181b");
    expect(resolveTextColor("auto", "#ffffff", false)).toBe("#000000");
  });
});

describe("wrapTitle", () => {
  it("keeps a fitting title on one line", () => {
    expect(wrapTitle("Short title", 20)).toEqual(["Short title"]);
  });

  it("wraps to at most two lines and truncates with an ellipsis", () => {
    const lines = wrapTitle("one two three four five six seven eight", 10);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith("…")).toBe(true);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(10);
  });

  it("truncates a single word that cannot fit", () => {
    const lines = wrapTitle("supercalifragilisticexpialidocious", 8);
    expect(lines).toEqual(["superca…"]);
  });
});

describe("title height", () => {
  it("is zero without a title and reserves one or two lines with one", () => {
    expect(titleBlockHeight(DEFAULT_SLIDE_STYLE)).toBe(0);

    const base = cloneSlideStyle(DEFAULT_SLIDE_STYLE);
    base.title.text = "A title";
    const medium = titleBlockHeight(base);

    base.title.size = "XL";
    expect(titleBlockHeight(base)).toBeGreaterThan(medium);

    base.title.size = "M";
    base.title.divider = false;
    expect(titleBlockHeight(base)).toBeLessThan(medium);
  });
});

describe("splitterConfigForStyle", () => {
  it("scales the font by the size mode and reserves the title height", () => {
    const base = cloneSlideStyle(DEFAULT_SLIDE_STYLE);
    const small = splitterConfigForStyle({ ...base, body: { ...base.body, sizeMode: "small" } }, "text");
    const large = splitterConfigForStyle({ ...base, body: { ...base.body, sizeMode: "large" } }, "text");

    expect(small.fontSize).toBeLessThan(44);
    expect(large.fontSize).toBeGreaterThan(44);
    expect(small.titleHeight).toBe(0);

    base.title.text = "Title";
    const withTitle = splitterConfigForStyle(base, "text");
    expect(withTitle.titleHeight).toBe(titleBlockHeight(base));
    expect(withTitle.titleOnFirstSlideOnly).toBe(false);
  });

  it("makes bold wider than regular for every body font", () => {
    for (const fontFamily of BODY_FONT_IDS) {
      const base = cloneSlideStyle(DEFAULT_SLIDE_STYLE);
      const normal = splitterConfigForStyle(
        { ...base, body: { ...base.body, fontFamily } },
        "text",
      );
      const bold = splitterConfigForStyle(
        { ...base, body: { ...base.body, fontFamily, weight: "bold" } },
        "text",
      );
      expect(bold.charAspectRatio).toBeGreaterThan(normal.charAspectRatio as number);
    }
  });
});

describe("bundled fonts", () => {
  it("offers four body fonts with real regular, bold and italic files", () => {
    expect(BODY_FONT_IDS).toHaveLength(4);
    for (const id of BODY_FONT_IDS) {
      const font = FONTS[id];
      expect(font.hasBold).toBe(true);
      expect(font.hasItalic).toBe(true);
      expect(font.license).toBe("OFL-1.1");
    }
  });

  it("offers two monospace fonts for code cards", () => {
    expect(CODE_FONT_IDS).toHaveLength(2);
    for (const id of CODE_FONT_IDS) {
      expect(FONTS[id].kind).toBe("mono");
      expect(FONTS[id].hasBold).toBe(true);
    }
  });

  it("ships every declared variant file on disk", async () => {
    for (const font of Object.values(FONTS)) {
      for (const variant of fontVariants(font)) {
        const file = path.join(
          process.cwd(),
          "node_modules",
          ...font.pkg.split("/"),
          "files",
          fontFileName(font, variant),
        );
        await expect(access(file)).resolves.toBeUndefined();
      }
    }
  });

  it("never claims a variant that does not exist", () => {
    expect(FONTS["geist-sans"].hasItalic).toBe(false);
    expect(FONTS["geist-mono"].hasItalic).toBe(false);
    expect(BODY_FONT_IDS).not.toContain("geist-sans");
    expect(fontVariants(FONTS["geist-sans"])).toHaveLength(2);
    expect(fontVariants(FONTS.inter)).toHaveLength(4);
  });
});

describe("isHexColor", () => {
  it("accepts only #rrggbb", () => {
    expect(isHexColor("#a1b2c3")).toBe(true);
    expect(isHexColor("#A1B2C3")).toBe(true);
    expect(isHexColor("a1b2c3")).toBe(false);
    expect(isHexColor("#abc")).toBe(false);
    expect(isHexColor(0xffffff as unknown)).toBe(false);
  });
});
