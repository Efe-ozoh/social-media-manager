/**
 * Post rendering and upload — SPEC section 8, "Rendering and storage".
 *
 * Renders a post's slides, uploads every JPEG slide through an ImageStore, and
 * returns the rows that belong in post_media. Rendering happens once when a
 * post is created or edited, not on every publish attempt.
 *
 * This module never deletes the previous render's images. Re-running is safe
 * because keys include a fingerprint of everything that affects the output;
 * images the new set does not reference are returned as `staleKeys`. The
 * caller saves the new post_media rows first and only then calls
 * `deleteStaleImages`, so a failed save can never leave a post pointing at
 * images that no longer exist.
 */

import { createHash } from "node:crypto";
import { getPrisma } from "./prisma";
import {
  createImageStore,
  keyFromPublicUrl,
  type ImageStore,
} from "./image-store";
import {
  renderSlidesJpeg,
  SLIDE_HEIGHT,
  SLIDE_JPEG_CONTENT_TYPE,
  SLIDE_WIDTH,
  type BackgroundImage,
} from "./renderer";
import { splitSlides, type SplitContentType } from "./splitter";
import {
  DEFAULT_SLIDE_STYLE,
  canonicalStyle,
  splitterConfigForStyle,
  styleFromStored,
  type SlideStyle,
} from "./slide-style";
import { fetchBackgroundImage } from "./unsplash";

/** One row of post_media, minus the post id the caller adds. */
export type PostMediaRow = {
  slideIndex: number;
  url: string;
  width: number;
  height: number;
};

/** The post fields rendering depends on. */
export type RenderablePost = {
  id: string;
  bodyText: string;
  code: string | null;
  contentType: SplitContentType;
  language: string | null;
  backgroundMode: "solid" | "unsplash";
  bgUrl: string | null;
  bgAuthorName: string | null;
  bgAuthorUrl: string | null;
  /** Fonts, sizes, colours and the title block; defaults to the stock style. */
  style?: SlideStyle;
};

export type RenderPostOptions = {
  /** URLs already in post_media; those the new set no longer uses become `staleKeys`. */
  previousUrls?: string[];
  /** Off by default: code cards keep their solid theme. */
  usePhotoBehindCode?: boolean;
};

export type RenderPostResult = {
  /** Ready for post_media (add postId at the call site). */
  media: PostMediaRow[];
  slideCount: number;
  renderedSlideCount: number;
  tooLong: boolean;
  background: "photo" | "solid";
  /**
   * Keys of this post's images that the new set no longer uses. They are
   * still stored: delete them with `deleteStaleImages` once the new
   * post_media rows have been saved.
   */
  staleKeys: string[];
};

/**
 * Bumped when the splitter/renderer output changes, so old blobs get cleaned.
 * 2: slides are uploaded as JPEG (`.jpg`) instead of PNG, because Instagram
 * documents JPEG as the only image format it accepts.
 * 3: the slide style (fonts, sizes, weight, italic, colours, title block)
 *    became part of the fingerprint and of the layout itself.
 */
const RENDER_VERSION = 3;

/**
 * Renders and uploads one post. `store` is injected so tests (and callers
 * that need a specific backend) never depend on the environment.
 */
export async function renderPost(
  post: RenderablePost,
  store: ImageStore,
  options: RenderPostOptions = {},
): Promise<RenderPostResult> {
  const text = textForPost(post);
  const style = post.style ?? DEFAULT_SLIDE_STYLE;
  // The splitter measures characters with the chosen font and weight, and
  // subtracts the title block from the capacity of the slides that show it.
  const split = splitSlides({
    text,
    contentType: post.contentType,
    language: post.language,
    config: splitterConfigForStyle(style, post.contentType),
  });

  // The carousel cap is also the storage/publish ceiling; `tooLong` warns.
  const slides = split.slides.slice(0, split.config.carouselCap);

  const background = await loadBackground(post);
  // JPEG, not PNG: resvg can only emit PNG, and Instagram accepts JPEG only.
  const jpegs =
    slides.length > 0
      ? await renderSlidesJpeg(
          { ...split, slides },
          {
            background,
            usePhotoBehindCode: options.usePhotoBehindCode,
            style,
          },
        )
      : [];

  const fingerprint = renderFingerprint({
    text,
    contentType: split.contentType,
    language: split.language,
    backgroundUrl: background ? post.bgUrl : null,
    usePhotoBehindCode: options.usePhotoBehindCode === true,
    style: canonicalStyle(style),
  });
  const prefix = postKeyPrefix(post.id);

  const media: PostMediaRow[] = [];
  const uploadedUrls: string[] = [];

  try {
    for (const [index, jpeg] of jpegs.entries()) {
      const key = `${prefix}${fingerprint}/slide-${index + 1}.jpg`;
      const url = await store.put(jpeg, key, SLIDE_JPEG_CONTENT_TYPE);
      uploadedUrls.push(url);
      media.push({
        slideIndex: index,
        url,
        width: SLIDE_WIDTH,
        height: SLIDE_HEIGHT,
      });
    }
  } catch (error) {
    // Do not leak a half-uploaded carousel: drop what this attempt wrote.
    await Promise.allSettled(
      uploadedUrls.map((url) => {
        const key = keyFromPublicUrl(url);
        return key ? store.delete(key) : Promise.resolve();
      }),
    );
    throw error;
  }

  // Collected, not deleted: the caller saves the new post_media rows first.
  const staleKeys = collectStaleKeys({
    prefix,
    previousUrls: options.previousUrls ?? [],
    currentUrls: media.map((row) => row.url),
  });

  return {
    media,
    slideCount: split.slideCount,
    renderedSlideCount: media.length,
    tooLong: split.tooLong,
    background: background ? "photo" : "solid",
    staleKeys,
  };
}

/** What a cleanup pass managed to remove, and what it could not. */
export type DeleteStaleImagesResult = {
  deleted: string[];
  failed: { key: string; error: string }[];
};

/**
 * Deletes images a re-render no longer references. Call this only after the
 * new post_media rows are saved: until then the old URLs are still in use.
 *
 * Deliberately does not throw. The post has already been saved by the time
 * this runs, so a storage hiccup must not turn a successful save into an
 * error — the leftovers are reported instead, for the caller to log.
 */
export async function deleteStaleImages(
  keys: string[],
  store: ImageStore = createImageStore(),
): Promise<DeleteStaleImagesResult> {
  const result: DeleteStaleImagesResult = { deleted: [], failed: [] };

  for (const key of new Set(keys)) {
    try {
      await store.delete(key);
      result.deleted.push(key);
    } catch (error) {
      result.failed.push({
        key,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  return result;
}

/**
 * Loads a post and its current media, renders it, uploads the slides and
 * returns the rows to save plus the keys to clean up. The database is read,
 * not written: saving the rows, then calling `deleteStaleImages`, is the
 * caller's job.
 */
export async function renderPostForStorage(
  postId: string,
  options: { store?: ImageStore; usePhotoBehindCode?: boolean } = {},
): Promise<RenderPostResult> {
  const prisma = getPrisma();
  const post = await prisma.post.findUnique({
    where: { id: postId },
    include: { media: { orderBy: { slideIndex: "asc" } } },
  });
  if (!post) throw new Error(`Post ${postId} not found`);

  return renderPost(
    {
      id: post.id,
      bodyText: post.bodyText,
      code: post.code,
      contentType: post.contentType,
      language: post.language,
      backgroundMode: post.backgroundMode,
      bgUrl: post.bgUrl,
      bgAuthorName: post.bgAuthorName,
      bgAuthorUrl: post.bgAuthorUrl,
      style: styleFromStored(post.styleJson),
    },
    options.store ?? createImageStore(),
    {
      previousUrls: post.media.map((row) => row.url),
      usePhotoBehindCode: options.usePhotoBehindCode,
    },
  );
}

/** Storage keys for one post live under a single prefix. */
export function postKeyPrefix(postId: string): string {
  return `posts/${postId}/`;
}

function textForPost(post: RenderablePost): string {
  if (post.contentType === "code") {
    const code = post.code?.trim();
    if (code) return post.code as string;
  }
  return post.bodyText;
}

async function loadBackground(post: RenderablePost): Promise<BackgroundImage | null> {
  if (post.backgroundMode !== "unsplash" || !post.bgUrl) return null;

  const data = await fetchBackgroundImage(post.bgUrl);
  if (!data) return null;

  const name = post.bgAuthorName?.trim();
  return {
    data,
    attribution: name ? { name, url: post.bgAuthorUrl ?? undefined } : undefined,
  };
}

function renderFingerprint(input: {
  text: string;
  contentType: SplitContentType;
  language: string | null;
  backgroundUrl: string | null;
  usePhotoBehindCode: boolean;
  style: string;
}): string {
  return createHash("sha256")
    .update(JSON.stringify({ version: RENDER_VERSION, ...input }))
    .digest("hex")
    .slice(0, 16);
}

/** Images this post no longer references; other posts stay untouched. */
function collectStaleKeys(options: {
  prefix: string;
  previousUrls: string[];
  currentUrls: string[];
}): string[] {
  const current = new Set(options.currentUrls);
  const stale: string[] = [];

  for (const url of options.previousUrls) {
    if (current.has(url)) continue;

    const key = keyFromPublicUrl(url);
    // Only ever touch this post's own namespace.
    if (!key || !key.startsWith(options.prefix)) continue;

    stale.push(key);
  }

  return stale;
}
