import { describe, expect, it } from "vitest";
import {
  changesRenderedContent,
  parsePostCreate,
  parsePostUpdate,
} from "./post-request";
import { parsePreviewRequest } from "./preview-request";
import { DEFAULT_SLIDE_STYLE, cloneSlideStyle } from "./slide-style";

/**
 * The style travels through the posts API and the preview endpoint as one
 * strictly validated object. These tests cover both entry points, including a
 * partial PATCH that must merge onto the stored style.
 */

const ENV = {
  TELEGRAM_BOT_TOKEN: "123456789:AAHtest-token-do-not-leak-0123456789ab",
  TELEGRAM_CHANNEL_ID: "-1001234567890",
};

function postBody(overrides: Record<string, unknown> = {}) {
  return {
    text: "A plain text post about slide styling.",
    content_type: "text",
    caption: "Style post",
    targets: ["telegram"],
    ...overrides,
  };
}

describe("POST /api/posts style", () => {
  it("stores the whole validated style, defaulting when it is omitted", () => {
    const withDefaults = parsePostCreate(postBody(), { env: ENV });
    expect(withDefaults.ok).toBe(true);
    if (!withDefaults.ok) return;
    expect(withDefaults.value.style).toEqual(DEFAULT_SLIDE_STYLE);

    const explicit = parsePostCreate(
      postBody({
        style: {
          body: {
            fontFamily: "lora",
            sizeMode: "large",
            weight: "bold",
            italic: true,
            textColor: "auto",
            backgroundColor: "#1F2937",
          },
          code: { fontFamily: "jetbrains-mono", sizeMode: "small", weight: "bold", italic: true },
          title: {
            text: "  A   title ",
            fontFamily: "inter",
            size: "XL",
            weight: "bold",
            italic: true,
            color: "#FFFFFF",
            align: "center",
            showOn: "first",
            divider: true,
          },
        },
      }),
      { env: ENV },
    );

    expect(explicit.ok).toBe(true);
    if (!explicit.ok) return;
    expect(explicit.value.style.body).toEqual({
      fontFamily: "lora",
      sizeMode: "large",
      weight: "bold",
      italic: true,
      textColor: "auto",
      backgroundColor: "#1f2937",
    });
    expect(explicit.value.style.title.text).toBe("A title");
    expect(explicit.value.style.title.showOn).toBe("first");
    expect(explicit.value.style.code.fontFamily).toBe("jetbrains-mono");
  });

  it("rejects a style that is not strictly valid", () => {
    const invalid: unknown[] = [
      "style",
      { body: { textColor: "red" } },
      { body: { backgroundColor: "#12345" } },
      { body: { fontFamily: "comic-sans" } },
      { body: { fontFamily: "geist-sans", italic: true } },
      { body: { sizeMode: "huge" } },
      { code: { fontFamily: "inter" } },
      { title: { text: "x".repeat(81) } },
      { title: { align: "right" } },
      { style: { body: {} } },
    ];

    for (const style of invalid) {
      expect(parsePostCreate(postBody({ style }), { env: ENV }).ok).toBe(false);
    }
  });
});

describe("PATCH /api/posts/[id] style", () => {
  const stored = cloneSlideStyle(DEFAULT_SLIDE_STYLE);
  stored.body.fontFamily = "inter";
  stored.body.backgroundColor = "#101010";
  stored.title.text = "Stored title";

  it("merges a partial style onto the stored style", () => {
    const result = parsePostUpdate(
      { style: { body: { weight: "bold" }, title: { size: "L" } } },
      { currentStyle: stored },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.style?.body.fontFamily).toBe("inter");
    expect(result.value.style?.body.backgroundColor).toBe("#101010");
    expect(result.value.style?.body.weight).toBe("bold");
    expect(result.value.style?.title.text).toBe("Stored title");
    expect(result.value.style?.title.size).toBe("L");
  });

  it("rejects an invalid partial style", () => {
    for (const style of [
      { body: { textColor: "#ff" } },
      { title: { size: "XXL" } },
      { code: { italic: true, fontFamily: "geist-mono" } },
      { unknown: true },
    ]) {
      expect(parsePostUpdate({ style }, { currentStyle: stored }).ok).toBe(false);
    }
  });

  it("counts a style change as rendered content", () => {
    const parsed = parsePostUpdate(
      { style: { body: { textColor: "#ffffff", backgroundColor: "#000000" } } },
      { currentStyle: stored },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(changesRenderedContent(parsed.value)).toBe(true);
    expect(changesRenderedContent({})).toBe(false);
  });
});

describe("POST /api/render/preview style", () => {
  it("defaults the style when it is omitted", () => {
    const result = parsePreviewRequest({ text: "Hello" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.style).toEqual(DEFAULT_SLIDE_STYLE);
  });

  it("validates a supplied style strictly", () => {
    const good = parsePreviewRequest({
      text: "Hello",
      style: { title: { text: "Greeting", size: "XL" }, body: { sizeMode: "small" } },
    });
    expect(good.ok).toBe(true);
    if (!good.ok) return;
    expect(good.value.style.title.text).toBe("Greeting");
    expect(good.value.style.body.sizeMode).toBe("small");

    for (const style of [
      null,
      { body: { textColor: "not-a-colour" } },
      { title: { text: "x".repeat(81) } },
      { body: { fontFamily: "geist-sans" } },
      { code: { fontFamily: "geist-mono", italic: true } },
    ]) {
      const result = parsePreviewRequest({ text: "Hello", style });
      expect(result.ok).toBe(false);
    }
  });
});
