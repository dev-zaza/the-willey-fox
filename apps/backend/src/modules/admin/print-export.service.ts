import { Injectable, Inject, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import * as fs from 'fs';
import * as path from 'path';
import * as QRCode from 'qrcode';
import puppeteer, { Browser } from 'puppeteer';
import { DRIZZLE } from '../../database/database.module';
import type { DrizzleDB } from '../../database/database.module';
import { qrBatches, qrCodes } from '../../database/schema';
import {
  applyQrImage,
  buildPrintHtml,
  qrPngPixels,
  qrSlotMillimetres,
  readQrSlot,
  readSvgSizeMm,
  type PrintPage,
} from './print-svg.util';

// ── Format definitions ──────────────────────────────────────────────────────
// Each entry maps to a product SVG under src/assets/print-svg. Page size is the
// root width/height in millimetres (trim size; these files do not include bleed).
// Luggage tag front is drawn at 54×100 mm; the reverse write-on face is 54×90 mm.

export const PRINT_FORMATS = {
  'name-tag-emergency': {
    label: 'Name Tag (Emergency)',
    front: 'nametag-emergency-64x30.svg',
  },
  'name-tag-square': {
    label: 'Name Tag (Square)',
    front: 'nametag-square-45x45.svg',
  },
  'item-sticker': {
    label: 'Item Sticker',
    front: 'item-sticker-50x25.svg',
  },
  'item-mini': {
    label: 'Item Mini',
    front: 'item-mini-30x30.svg',
  },
  'luggage-tag': {
    label: 'Luggage Tag',
    front: 'luggage-tag-front-54x90.svg',
    reverse: 'luggage-tag-reverse-54x90.svg',
  },
  'keyring': {
    label: 'Keyring',
    front: 'keyring-front-38.svg',
    reverse: 'keyring-reverse-38.svg',
  },
  'wristband-medical': {
    label: 'Wristband (Medical)',
    front: 'wristband-medical-250x25.svg',
  },
  'wristband-event': {
    label: 'Wristband (Event / Kids)',
    front: 'wristband-kids-event-250x25.svg',
  },
  'luggage-bar': {
    label: 'Luggage Bar',
    front: '10-luggage-bar-90x35mm-print.svg',
  },
} as const;

export type PrintFormatKey = keyof typeof PRINT_FORMATS;

// nest-cli's asset copy only runs on `nest build`, not `nest start --watch`,
// so dist/assets can be absent in dev — fall back to the src/ copy.
const DIST_ASSETS_DIR = path.join(__dirname, '../../assets/print-svg');
const SRC_ASSETS_DIR = path.join(__dirname, '../../../src/assets/print-svg');

function assetsDir(): string {
  return fs.existsSync(DIST_ASSETS_DIR) ? DIST_ASSETS_DIR : SRC_ASSETS_DIR;
}

let foxCutoutB64Cache: string | null | undefined;

function foxCutoutB64(): string | null {
  if (foxCutoutB64Cache !== undefined) return foxCutoutB64Cache;
  const foxPath = path.join(assetsDir(), 'fox-cutout.png');
  foxCutoutB64Cache = fs.existsSync(foxPath) ? fs.readFileSync(foxPath).toString('base64') : null;
  return foxCutoutB64Cache;
}

const templateCache = new Map<string, string>();

function loadTemplate(fileName: string): string {
  const cached = templateCache.get(fileName);
  if (cached) return cached;
  const raw = fs.readFileSync(path.join(assetsDir(), fileName), 'utf8');
  templateCache.set(fileName, raw);
  return raw;
}

/**
 * Injects a real QR PNG into the product placeholder.
 * Faces without a placeholder (keyring front, luggage reverse) render unchanged.
 * Page size comes from the SVG's own millimetre width and height.
 */
async function renderSvgWithQr(
  fileName: string,
  scanUrl: string | null,
): Promise<PrintPage> {
  let svg = loadTemplate(fileName);
  const size = readSvgSizeMm(svg);
  if (!size) {
    throw new Error(`${fileName}: missing mm width/height on root <svg>`);
  }

  const foxB64 = foxCutoutB64();
  if (foxB64) {
    svg = svg
      .split('href="fox-cutout.png"').join(`href="data:image/png;base64,${foxB64}"`)
      .split('xlink:href="fox-cutout.png"').join(`xlink:href="data:image/png;base64,${foxB64}"`);
  }

  const slot = scanUrl ? readQrSlot(svg) : null;
  if (scanUrl && slot) {
    const qrMm = qrSlotMillimetres(svg, slot);
    const qrBuf = await QRCode.toBuffer(scanUrl, {
      type: 'png',
      width: qrPngPixels(qrMm),
      margin: 1,
      errorCorrectionLevel: 'H',
      color: { dark: slot.dark, light: '#ffffff' },
    });
    svg = applyQrImage(svg, `data:image/png;base64,${qrBuf.toString('base64')}`);
  }

  return { svg, wMm: size.wMm, hMm: size.hMm };
}

/** One sample of a format: front, plus reverse when that product has one. */
export async function renderFormatPages(
  formatKey: PrintFormatKey,
  scanUrl: string,
): Promise<PrintPage[]> {
  const fmt = PRINT_FORMATS[formatKey];
  const pages = [await renderSvgWithQr(fmt.front, scanUrl)];
  if ('reverse' in fmt && fmt.reverse) {
    pages.push(await renderSvgWithQr(fmt.reverse, scanUrl));
  }
  return pages;
}

export async function pagesToPdfBuffer(browser: Browser, pages: PrintPage[]): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    await page.setContent(buildPrintHtml(pages), { waitUntil: 'load' });
    await page.evaluateHandle('document.fonts.ready');
    const first = pages[0];
    return Buffer.from(
      await page.pdf({
        preferCSSPageSize: true,
        width: `${first.wMm}mm`,
        height: `${first.hMm}mm`,
        printBackground: true,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
      }),
    );
  } finally {
    await page.close();
  }
}

// ── Service ─────────────────────────────────────────────────────────────────

@Injectable()
export class PrintExportService implements OnModuleDestroy {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  private browserPromise: Promise<Browser> | null = null;

  private getBrowser(): Promise<Browser> {
    if (!this.browserPromise) {
      this.browserPromise = puppeteer.launch({
        headless: true,
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
        ],
      });
    }
    return this.browserPromise;
  }

  async onModuleDestroy() {
    if (this.browserPromise) {
      const browser = await this.browserPromise;
      await browser.close();
    }
  }

  async exportBatchPrintPdf(
    batchId: string,
    publicBaseUrl: string,
    formatKey: PrintFormatKey,
  ): Promise<Buffer> {
    const [batch] = await this.db
      .select()
      .from(qrBatches)
      .where(eq(qrBatches.id, batchId))
      .limit(1);

    if (!batch) throw new NotFoundException('Batch not found');

    const codes = await this.db
      .select({ uniqueCode: qrCodes.uniqueCode })
      .from(qrCodes)
      .where(eq(qrCodes.batchId, batchId));

    if (codes.length === 0) throw new NotFoundException('Batch has no codes');

    if (!PRINT_FORMATS[formatKey]) {
      throw new NotFoundException(`Unknown print format: ${formatKey}`);
    }

    // Each face keeps the millimetre size written on its own SVG. Luggage front
    // (54×100) and reverse (54×90) are not the same page, so the PDF uses a
    // named @page rule per sheet.
    const pages: PrintPage[] = [];

    for (const { uniqueCode } of codes) {
      const faces = await renderFormatPages(formatKey, `${publicBaseUrl}/q/${uniqueCode}`);
      pages.push(...faces);
    }

    const browser = await this.getBrowser();
    return pagesToPdfBuffer(browser, pages);
  }
}
