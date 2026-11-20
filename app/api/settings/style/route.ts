import { NextResponse } from "next/server";
import type { Prisma } from "@/lib/generated/prisma/client";
import { readJsonBody } from "@/lib/api-body";
import { getPrisma } from "@/lib/prisma";
import {
  DEFAULT_SLIDE_STYLE,
  cloneSlideStyle,
  parseSlideStyle,
  styleFromStored,
  type SlideStyle,
} from "@/lib/slide-style";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The settings table is a single row; Compose uses this id. */
const SETTINGS_ID = 1;

/**
 * GET /api/settings/style — the stored default slide style, or the stock style
 * when nothing has been saved yet. Login is enforced by proxy.ts.
 */
export async function GET() {
  const row = await getPrisma().appSettings.findUnique({
    where: { id: SETTINGS_ID },
  });

  return NextResponse.json(
    { style: row ? styleFromStored(row.slideStyle) : cloneSlideStyle(DEFAULT_SLIDE_STYLE) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * PUT /api/settings/style
 *
 * Body: { style } where style is a full or partial style object. It is
 * validated exactly like a post's style, so the default can never be
 * something a post could not store.
 */
export async function PUT(request: Request) {
  const body = await readJsonBody(request, 16 * 1024);
  if (!body.ok) {
    return NextResponse.json({ error: body.error }, { status: body.status });
  }

  const value = body.value;
  const raw =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as { style?: unknown }).style
      : undefined;
  if (raw === undefined) {
    return NextResponse.json({ error: "style is required." }, { status: 400 });
  }

  const parsed = parseSlideStyle(raw);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const style: SlideStyle = parsed.value;
  const data = { slideStyle: style as unknown as Prisma.InputJsonValue };

  await getPrisma().appSettings.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, ...data },
    update: data,
  });

  return NextResponse.json({ style });
}
