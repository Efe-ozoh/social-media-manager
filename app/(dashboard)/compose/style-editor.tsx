"use client";

import { useState, type ReactNode } from "react";
import "@fontsource/inter/latin-400.css";
import "@fontsource/lora/latin-400.css";
import "@fontsource/source-sans-3/latin-400.css";

import {
  BODY_FONT_IDS,
  CODE_FONT_IDS,
  FONTS,
  type BodyFontId,
  type CodeFontId,
} from "@/lib/fonts";
import {
  DEFAULT_SLIDE_STYLE,
  MAX_TITLE_CHARS,
  MIN_CONTRAST_RATIO,
  cloneSlideStyle,
  contrastRatio,
  isHexColor,
  type BodySlideStyle,
  type CodeSlideStyle,
  type SlideStyle,
  type SizeMode,
  type TitleSize,
  type TitleSlideStyle,
} from "@/lib/slide-style";

const SIZE_OPTIONS: { value: SizeMode; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "small", label: "S" },
  { value: "medium", label: "M" },
  { value: "large", label: "L" },
];

const TITLE_SIZE_OPTIONS: TitleSize[] = ["S", "M", "L", "XL"];

/** Geist Mono comes from next/font; the body families from the CSS imports. */
function cssFamily(id: BodyFontId | CodeFontId): string {
  return id === "geist-mono" ? "var(--font-geist-mono)" : FONTS[id].family;
}

function Card({ title, description, children }: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 sm:p-5">
      <div className="mb-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description ? (
          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return (
    <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
      {children}
    </span>
  );
}

function Chips<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <FieldLabel>{label}</FieldLabel>
      <div
        role="group"
        aria-label={label}
        className="inline-flex rounded-lg border border-zinc-300 p-0.5 dark:border-zinc-700"
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              value === option.value
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function WeightItalic({
  weight,
  italic,
  italicAvailable,
  onWeight,
  onItalic,
}: {
  weight: "normal" | "bold";
  italic: boolean;
  italicAvailable: boolean;
  onWeight: (weight: "normal" | "bold") => void;
  onItalic: (italic: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <FieldLabel>Type</FieldLabel>
      <button
        type="button"
        aria-pressed={weight === "bold"}
        onClick={() => onWeight(weight === "bold" ? "normal" : "bold")}
        className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
          weight === "bold"
            ? "border-zinc-900 bg-zinc-900 font-bold text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
            : "border-zinc-300 font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        }`}
      >
        Bold
      </button>
      <button
        type="button"
        aria-pressed={italic}
        disabled={!italicAvailable}
        title={
          italicAvailable
            ? undefined
            : "This font has no italic variant, so italic is disabled."
        }
        onClick={() => onItalic(!italic)}
        className={`rounded-md border px-2.5 py-1 text-xs italic transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
          italic
            ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
            : "border-zinc-300 font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        }`}
      >
        Italic
      </button>
    </div>
  );
}

function HexColorField({
  label,
  value,
  onChange,
  allowAuto = false,
  onAuto,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  allowAuto?: boolean;
  onAuto?: () => void;
}) {
  const pickerValue = isHexColor(value) ? value : "#000000";

  return (
    <label className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
      <FieldLabel>{label}</FieldLabel>
      <input
        type="color"
        value={pickerValue}
        onChange={(event) => onChange(event.target.value)}
        aria-label={`${label} colour picker`}
        className="size-7 cursor-pointer rounded border border-zinc-300 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900"
      />
      {/* Uncontrolled: a half-typed hex is kept in the input but only a
          complete #rrggbb is ever sent to the style. Remounting on `value`
          resets the field when the style changes elsewhere (Reset). */}
      <input
        key={value}
        defaultValue={value}
        onChange={(event) => {
          const next = event.target.value.trim();
          if (isHexColor(next)) onChange(next.toLowerCase());
        }}
        onBlur={(event) => {
          if (!isHexColor(event.target.value.trim())) event.target.value = value;
        }}
        maxLength={7}
        spellCheck={false}
        aria-label={`${label} hex value`}
        className="w-24 rounded-md border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
      />
      {allowAuto ? (
        <button
          type="button"
          onClick={onAuto}
          className="rounded-md border border-zinc-300 px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Auto (black or white)
        </button>
      ) : null}
    </label>
  );
}

function ContrastWarning({
  color,
  background,
  label,
}: {
  color: string;
  background: string;
  label: string;
}) {
  const ratio = contrastRatio(color, background);
  if (ratio >= MIN_CONTRAST_RATIO) {
    return (
      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
        {label} contrast {ratio.toFixed(2)}:1 against the background. Passes
        WCAG AA.
      </p>
    );
  }
  return (
    <p
      role="status"
      className="rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
    >
      {label} contrast {ratio.toFixed(2)}:1 is below {MIN_CONTRAST_RATIO}:1.
      Choose a lighter or darker colour. With a photo the overlay wins, and text
      falls back to white when it would not read.
    </p>
  );
}

function FontSelect<T extends BodyFontId | CodeFontId>({
  label,
  value,
  ids,
  onChange,
}: {
  label: string;
  value: T;
  ids: readonly T[];
  onChange: (id: T) => void;
}) {
  return (
    <label className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
      <FieldLabel>{label}</FieldLabel>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
      >
        {ids.map((id) => (
          <option
            key={id}
            value={id}
            style={{ fontFamily: cssFamily(id) }}
          >
            {FONTS[id].label}
            {FONTS[id].hasItalic ? "" : " (no italic)"}
          </option>
        ))}
      </select>
    </label>
  );
}

export function StyleEditor({
  style,
  onChange,
}: {
  style: SlideStyle;
  onChange: (style: SlideStyle) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(
    null,
  );

  const bodyFont = FONTS[style.body.fontFamily];
  const codeFont = FONTS[style.code.fontFamily];
  const titleFont = FONTS[style.title.fontFamily];

  function updateBody(patch: Partial<BodySlideStyle>) {
    onChange({ ...style, body: { ...style.body, ...patch } });
  }

  function updateCode(patch: Partial<CodeSlideStyle>) {
    onChange({ ...style, code: { ...style.code, ...patch } });
  }

  function updateTitle(patch: Partial<TitleSlideStyle>) {
    onChange({ ...style, title: { ...style.title, ...patch } });
  }

  function setBodyFont(fontFamily: BodyFontId) {
    updateBody({
      fontFamily,
      // Keep the style valid: a family without italics cannot stay italic.
      italic: FONTS[fontFamily].hasItalic ? style.body.italic : false,
    });
  }

  function setCodeFont(fontFamily: CodeFontId) {
    updateCode({
      fontFamily,
      italic: FONTS[fontFamily].hasItalic ? style.code.italic : false,
    });
  }

  function setTitleFont(fontFamily: BodyFontId) {
    updateTitle({
      fontFamily,
      italic: FONTS[fontFamily].hasItalic ? style.title.italic : false,
    });
  }

  async function saveAsDefault() {
    if (saving) return;
    setSaving(true);
    setStatus(null);
    try {
      const response = await fetch("/api/settings/style", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ style }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(
          typeof data === "object" && data !== null && typeof (data as { error?: unknown }).error === "string"
            ? (data as { error: string }).error
            : "Could not save the default style.",
        );
      }
      setStatus({ tone: "success", text: "Saved as the default style for new posts." });
    } catch (error) {
      setStatus({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not save the default style.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      title="Style"
      description="Applies to the whole body block, not individual words. The preview updates as you edit; only the title has its own block."
    >
      <div className="space-y-4">
        <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Body
          </legend>

          <div className="grid gap-3 sm:grid-cols-2">
            <FontSelect
              label="Font"
              value={style.body.fontFamily}
              ids={BODY_FONT_IDS}
              onChange={setBodyFont}
            />
            <Chips
              label="Size"
              value={style.body.sizeMode}
              options={SIZE_OPTIONS}
              onChange={(sizeMode) => updateBody({ sizeMode })}
            />
          </div>

          <WeightItalic
            weight={style.body.weight}
            italic={style.body.italic}
            italicAvailable={bodyFont.hasItalic}
            onWeight={(weight) => updateBody({ weight })}
            onItalic={(italic) => updateBody({ italic })}
          />

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <HexColorField
              label="Text"
              value={style.body.textColor === "auto" ? "#18181b" : style.body.textColor}
              allowAuto
              onAuto={() => updateBody({ textColor: "auto" })}
              onChange={(textColor) => updateBody({ textColor })}
            />
            <HexColorField
              label="Background"
              value={style.body.backgroundColor}
              onChange={(backgroundColor) => updateBody({ backgroundColor })}
            />
          </div>

          {style.body.textColor === "auto" ? (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Auto text colour picks black or white for this background.
            </p>
          ) : (
            <ContrastWarning
              label="Body text"
              color={style.body.textColor}
              background={style.body.backgroundColor}
            />
          )}
        </fieldset>

        <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Code cards
          </legend>
          <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
            Code keeps its syntax colours. Font, size, weight and italic apply
            when the chosen font really has those variants.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <FontSelect
              label="Font"
              value={style.code.fontFamily}
              ids={CODE_FONT_IDS}
              onChange={setCodeFont}
            />
            <Chips
              label="Size"
              value={style.code.sizeMode}
              options={SIZE_OPTIONS}
              onChange={(sizeMode) => updateCode({ sizeMode })}
            />
          </div>
          <WeightItalic
            weight={style.code.weight}
            italic={style.code.italic}
            italicAvailable={codeFont.hasItalic}
            onWeight={(weight) => updateCode({ weight })}
            onItalic={(italic) => updateCode({ italic })}
          />
        </fieldset>

        <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Title
          </legend>
          <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
            Optional. Drawn above the body on text and code cards, exactly two
            lines at most; longer text ends with an ellipsis.
          </p>

          <label className="block text-xs">
            <FieldLabel>Title text ({MAX_TITLE_CHARS} characters max)</FieldLabel>
            <input
              value={style.title.text}
              maxLength={MAX_TITLE_CHARS}
              onChange={(event) => updateTitle({ text: event.target.value })}
              placeholder="For example: What is a closure?"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-400/30 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <FontSelect
              label="Font"
              value={style.title.fontFamily}
              ids={BODY_FONT_IDS}
              onChange={setTitleFont}
            />
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <FieldLabel>Size</FieldLabel>
              <select
                value={style.title.size}
                onChange={(event) =>
                  updateTitle({ size: event.target.value as TitleSize })
                }
                className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              >
                {TITLE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <WeightItalic
            weight={style.title.weight}
            italic={style.title.italic}
            italicAvailable={titleFont.hasItalic}
            onWeight={(weight) => updateTitle({ weight })}
            onItalic={(italic) => updateTitle({ italic })}
          />

          <HexColorField
            label="Title colour"
            value={style.title.color === "auto" ? "#18181b" : style.title.color}
            allowAuto
            onAuto={() => updateTitle({ color: "auto" })}
            onChange={(color) => updateTitle({ color })}
          />

          {style.title.text.trim() !== "" && style.title.color !== "auto" ? (
            <ContrastWarning
              label="Title text"
              color={style.title.color}
              background={style.body.backgroundColor}
            />
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <FieldLabel>Align</FieldLabel>
              <select
                value={style.title.align}
                onChange={(event) =>
                  updateTitle({ align: event.target.value as "left" | "center" })
                }
                className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <FieldLabel>Show on</FieldLabel>
              <select
                value={style.title.showOn}
                onChange={(event) =>
                  updateTitle({ showOn: event.target.value as "all" | "first" })
                }
                className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="all">All slides</option>
                <option value="first">First slide only</option>
              </select>
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={style.title.divider}
              onChange={(event) => updateTitle({ divider: event.target.checked })}
              className="size-4 rounded border-zinc-300 dark:border-zinc-700"
            />
            <span className="font-medium">Divider line under the title</span>
          </label>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={saveAsDefault}
            disabled={saving}
            className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            {saving ? "Saving…" : "Save as default"}
          </button>
          <button
            type="button"
            onClick={() => {
              onChange(cloneSlideStyle(DEFAULT_SLIDE_STYLE));
              setStatus(null);
            }}
            className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            Reset
          </button>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Auto text colour picks the stronger of black and white. WCAG AA
            needs {MIN_CONTRAST_RATIO}:1.
          </span>
        </div>

        {status ? (
          <p
            role={status.tone === "error" ? "alert" : "status"}
            className={`rounded-md px-2 py-1 text-[11px] ${
              status.tone === "error"
                ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
            }`}
          >
            {status.text}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
