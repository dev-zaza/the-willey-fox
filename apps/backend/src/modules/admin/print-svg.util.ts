/**
 * Print SVG helpers.
 *
 * Product files declare the physical page on the root element (`width` / `height`
 * in millimetres). The viewBox is the drawing's own coordinate space. Most files
 * describe that space as "1 user unit = 0.01 mm", but the exported viewBoxes are
 * not on that scale — the millimetre attributes are the size that goes to print.
 * A QR is swapped into `<g id="qr" data-role="qr-placeholder">` (or an image with
 * the same role) at the placeholder's existing x / y / width / height.
 */

const QR_GROUP_RE = /<g\s+id="qr"\s+data-role="qr-placeholder">[\s\S]*?<\/g>/;

function imageTags(svg: string): string[] {
  return svg.match(/<image\b[^>]*\/>|<image\b[^>]*>\s*<\/image>/g) ?? [];
}
const PRINT_DPI = 600;

export interface QrSlot {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Vector placeholders carry a module colour. Image placeholders stay black. */
  dark: string;
}

export interface PrintPage {
  svg: string;
  wMm: number;
  hMm: number;
}

export function readSvgSizeMm(svg: string): { wMm: number; hMm: number } | null {
  const open = svg.match(/<svg\b[^>]*>/);
  if (!open) return null;
  const w = open[0].match(/\bwidth="([\d.]+)mm"/);
  const h = open[0].match(/\bheight="([\d.]+)mm"/);
  if (!w || !h) return null;
  return { wMm: Number(w[1]), hMm: Number(h[1]) };
}

export function readViewBoxSize(svg: string): { w: number; h: number } | null {
  const open = svg.match(/<svg\b[^>]*>/);
  if (!open) return null;
  const vb = open[0].match(/\bviewBox="([^"]+)"/);
  if (!vb) return null;
  const parts = vb[1].trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  if (parts[2] <= 0 || parts[3] <= 0) return null;
  return { w: parts[2], h: parts[3] };
}

function attr(tag: string, name: string): number | null {
  const match = tag.match(new RegExp(`\\b${name}="([\\d.]+)"`));
  return match ? Number(match[1]) : null;
}

function boxFromImage(tag: string): Omit<QrSlot, 'dark'> | null {
  const x = attr(tag, 'x');
  const y = attr(tag, 'y');
  const width = attr(tag, 'width');
  const height = attr(tag, 'height');
  if (x === null || y === null || width === null || height === null) return null;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

/** Bounding box of the luggage-tag module paths (`M x y h w v h`). */
function boxFromModules(markup: string): Omit<QrSlot, 'dark'> | null {
  const re = /M\s*([\d.]+)\s+([\d.]+)\s*h\s*([\d.]+)\s*v\s*([\d.]+)/g;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(markup))) {
    const x = Number(match[1]);
    const y = Number(match[2]);
    const w = Number(match[3]);
    const h = Number(match[4]);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
    count += 1;
  }
  if (count === 0) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function readQrSlot(svg: string): QrSlot | null {
  const group = svg.match(/<g\s+id="qr"\s+data-role="qr-placeholder">([\s\S]*?)<\/g>/);
  if (group) {
    const inner = group[1];
    const image = inner.match(/<image\b[^>]*\/>|<image\b[^>]*>\s*<\/image>/);
    if (image) {
      const box = boxFromImage(image[0]);
      if (box) return { ...box, dark: '#1a1a1a' };
    }
    const modules = boxFromModules(inner);
    if (modules) {
      const fill = inner.match(/\bfill="(#[0-9A-Fa-f]{6})"/);
      return { ...modules, dark: fill?.[1] ?? '#1a1a1a' };
    }
  }

  for (const image of imageTags(svg)) {
    if (!image.includes('data-role="qr-placeholder"')) continue;
    const box = boxFromImage(image);
    if (box) return { ...box, dark: '#1a1a1a' };
  }

  const dashed = svg.match(/<rect\b[^>]*\bstroke-dasharray[^>]*>/);
  if (dashed) {
    const box = boxFromImage(dashed[0]);
    if (box) return { ...box, dark: '#1a1a1a' };
  }

  return null;
}

/** Physical width of the QR box, from the viewBox mapped onto the millimetre page. */
export function qrSlotMillimetres(svg: string, slot: QrSlot): number {
  const size = readSvgSizeMm(svg);
  const viewBox = readViewBoxSize(svg);
  if (!size || !viewBox) return slot.width;
  return (slot.width / viewBox.w) * size.wMm;
}

/** PNG pixel size for a QR of `qrMm`, at 600 dpi, clamped for small and large tags. */
export function qrPngPixels(qrMm: number): number {
  const px = Math.round((qrMm / 25.4) * PRINT_DPI);
  return Math.max(512, Math.min(2048, px));
}

function qrImageTag(slot: QrSlot, dataUri: string): string {
  return `<image href="${dataUri}" xlink:href="${dataUri}" x="${slot.x}" y="${slot.y}" width="${slot.width}" height="${slot.height}" preserveAspectRatio="xMidYMid meet"/>`;
}

export function applyQrImage(svg: string, dataUri: string): string {
  const slot = readQrSlot(svg);
  if (!slot) return svg;

  const tag = qrImageTag(slot, dataUri);
  let next = svg;
  if (QR_GROUP_RE.test(svg)) {
    next = svg.replace(QR_GROUP_RE, () => `<g id="qr" data-role="qr-placeholder">${tag}</g>`);
  } else if (/<image\b[^>]*\bdata-role="qr-placeholder"/.test(svg)) {
    next = svg.replace(/<image\b[^>]*\/>|<image\b[^>]*>\s*<\/image>/g, (image) =>
      image.includes('data-role="qr-placeholder"') ? tag : image,
    );
  } else {
    next = svg.replace(/<rect\b[^>]*\bstroke-dasharray[^>]*>/, () => tag);
    next = next.replace(/<text[^>]*>QR<\/text>/, '').replace(/<text[^>]*>PLACE<\/text>/, '');
  }

  if (next.includes('xlink:href=') && !next.includes('xmlns:xlink=')) {
    next = next.replace(/<svg\b/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  }
  return next;
}

/**
 * HTML does not scope SVG ids per element. Batch pages share one document, so
 * every id and url(#id) is suffixed. Data-URI hrefs are left untouched.
 */
export function scopeSvgIds(svg: string, index: number): string {
  const hrefs: string[] = [];
  const parked = svg.replace(/\b(?:xlink:)?href="[^"]*"/g, (href) => {
    hrefs.push(href);
    return `\u0000HREF${hrefs.length - 1}\u0000`;
  });

  const ids = new Set<string>();
  for (const match of parked.matchAll(/\bid="([^"]+)"/g)) ids.add(match[1]);
  const ordered = [...ids].sort((a, b) => b.length - a.length);

  let scoped = parked;
  for (const id of ordered) {
    const next = `${id}__p${index}`;
    scoped = scoped.split(`id="${id}"`).join(`id="${next}"`);
    scoped = scoped.split(`url(#${id})`).join(`url(#${next})`);
  }

  return scoped.replace(/\u0000HREF(\d+)\u0000/g, (_match, i: string) => hrefs[Number(i)]);
}

export function buildPrintHtml(pages: PrintPage[]): string {
  const rules = pages
    .map((page, index) => `@page sheet${index} { size: ${page.wMm}mm ${page.hMm}mm; margin: 0; }`)
    .join('\n');
  const body = pages
    .map((page, index) => {
      const svg = scopeSvgIds(page.svg, index);
      return `<section class="tag-page" style="page: sheet${index}; width:${page.wMm}mm; height:${page.hMm}mm">${svg}</section>`;
    })
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Spline+Sans+Mono:wght@400;500;600&family=Fraunces:opsz,wght@9..144,600;700&display=swap');
* { margin:0; padding:0; }
${rules}
.tag-page { break-after: page; page-break-after: always; overflow: hidden; }
.tag-page:last-child { break-after: auto; page-break-after: auto; }
.tag-page svg { display:block; width:100%; height:100%; }
</style></head><body>${body}</body></html>`;
}
