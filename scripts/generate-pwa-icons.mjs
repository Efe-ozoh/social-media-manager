/**
 * Generates the PWA icon set from one vector mark, so every size stays sharp
 * and the branding matches across the manifest, Apple touch icon and favicon.
 *
 * Run: node scripts/generate-pwa-icons.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import sharp from "sharp";

const INK = "#18181b"; // zinc-900, the app's header and button colour
const PAPER = "#fafafa"; // near-white glyph
const MUTED = "#d4d4d8"; // zinc-300, the slash

/** Code mark: "</>" drawn as two chevrons and a slash. `s` scales the glyph. */
function glyph(s) {
  const c = 256; // centre of the 512 box
  const t = 34 * s; // stroke width
  const p = (x, y) => `${(c + (x - c) * s).toFixed(1)} ${(c + (y - c) * s).toFixed(1)}`;
  return `
    <g fill="none" stroke="${PAPER}" stroke-width="${t}" stroke-linecap="round" stroke-linejoin="round">
      <path d="M ${p(222, 176)} L ${p(150, 256)} L ${p(222, 336)}" />
      <path d="M ${p(290, 176)} L ${p(362, 256)} L ${p(290, 336)}" />
    </g>
    <line x1="${(c + (294 - c) * s).toFixed(1)}" y1="${(c + (168 - c) * s).toFixed(1)}"
          x2="${(c + (218 - c) * s).toFixed(1)}" y2="${(c + (344 - c) * s).toFixed(1)}"
          stroke="${MUTED}" stroke-width="${(t * 0.8).toFixed(1)}" stroke-linecap="round" />
  `;
}

/** Standard icon: rounded square background (the launcher masks it anyway). */
function roundedSvg(size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
    <rect width="512" height="512" rx="112" fill="${INK}" />
    ${glyph(1)}
  </svg>`;
}

/**
 * Maskable icon: full-bleed background and the mark inside the central 60%,
 * so Android can crop it to any shape without cutting the glyph.
 */
function maskableSvg(size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
    <rect width="512" height="512" fill="${INK}" />
    ${glyph(0.62)}
  </svg>`;
}

async function png(svg, size, out) {
  mkdirSync(dirname(out), { recursive: true });
  await sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toFile(out);
  console.log(`wrote ${out}`);
}

/** Wrap a 32x32 PNG in a single-image ICO container (PNG-in-ICO). */
function ico(pngBuffer) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // one image

  const entry = Buffer.alloc(16);
  entry.writeUInt8(32, 0); // width
  entry.writeUInt8(32, 1); // height
  entry.writeUInt8(0, 2); // palette colours
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // colour planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(pngBuffer.length, 8);
  entry.writeUInt32LE(header.length + entry.length, 12);

  return Buffer.concat([header, entry, pngBuffer]);
}

await png(roundedSvg(192), 192, "public/icons/icon-192.png");
await png(roundedSvg(512), 512, "public/icons/icon-512.png");
await png(maskableSvg(512), 512, "public/icons/icon-maskable-512.png");
await png(maskableSvg(180), 180, "public/icons/apple-touch-icon.png");

const faviconPng = await sharp(Buffer.from(roundedSvg(32))).resize(32, 32).png().toBuffer();
writeFileSync("app/favicon.ico", ico(faviconPng));
console.log("wrote app/favicon.ico");
