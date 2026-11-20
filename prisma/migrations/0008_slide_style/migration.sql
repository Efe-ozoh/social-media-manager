-- Slide style: the body/code/title settings a post is rendered with, plus a
-- single-row table holding the owner's default style.
--
-- Both columns are JSONB rather than a growing set of scalar columns: the style
-- is read and written as one validated object (lib/slide-style.ts), and the
-- renderer needs all of it or none of it. NULL means "use the stock style".
ALTER TABLE "posts"
  ADD COLUMN "style_json" JSONB;

CREATE TABLE "app_settings" (
    "id" INTEGER NOT NULL,
    "slide_style" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("id")
);
