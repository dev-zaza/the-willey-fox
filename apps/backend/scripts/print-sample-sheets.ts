/**
 * One confirmation PDF per print type, using the same SVG templates as the
 * admin batch export. No database. The codes below are samples only.
 *
 *   cd safetag/apps/backend
 *   pnpm print:samples
 *
 * Output: <repo>/print-samples/<format>.pdf and index.txt
 */

import * as fs from 'fs';
import * as path from 'path';
import puppeteer from 'puppeteer';
import {
  PRINT_FORMATS,
  pagesToPdfBuffer,
  renderFormatPages,
  type PrintFormatKey,
} from '../src/modules/admin/print-export.service';

const SCAN_BASE = 'https://thewileyfox.com';
const MAC_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function chromeExecutable(): string | undefined {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) return process.env.PUPPETEER_EXECUTABLE_PATH;
  if (fs.existsSync(MAC_CHROME)) return MAC_CHROME;
  return undefined;
}

const SAMPLE_CODES: Record<PrintFormatKey, string> = {
  'name-tag-emergency': 'TESTEM01',
  'name-tag-square': 'TESTSQ01',
  'item-sticker': 'TESTIT01',
  'item-mini': 'TESTMN01',
  'luggage-tag': 'TESTLG01',
  'keyring': 'TESTKR01',
  'wristband-medical': 'TESTWM01',
  'wristband-event': 'TESTWE01',
  'luggage-bar': 'TESTLB01',
};

async function main(): Promise<void> {
  const outDir = path.join(__dirname, '..', '..', '..', '..', 'print-samples');
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await puppeteer.launch({
    headless: true,
    executablePath: chromeExecutable(),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  });

  const lines = [
    'Wiley Fox print samples for team confirmation',
    'These codes are not live tags. A scan shows the URL baked into the mark.',
    'Luggage front is 54 x 100 mm; the write-on reverse is 54 x 90 mm.',
    'Wristbands are 250 x 22.79 mm. Keyring height includes the ring loop.',
    '',
  ];

  try {
    for (const key of Object.keys(PRINT_FORMATS) as PrintFormatKey[]) {
      const code = SAMPLE_CODES[key];
      const scanUrl = `${SCAN_BASE}/q/${code}`;
      const pages = await renderFormatPages(key, scanUrl);
      const pdf = await pagesToPdfBuffer(browser, pages);
      const file = `${key}.pdf`;
      fs.writeFileSync(path.join(outDir, file), pdf);
      const size = pages.map((page) => `${page.wMm} x ${page.hMm} mm`).join(', then ');
      const faces = pages.length === 1 ? '1 page' : `${pages.length} pages`;
      lines.push(`${file}  ${PRINT_FORMATS[key].label}  ${size}  ${faces}  ${code}  ${scanUrl}`);
      console.log(`${file}  ${PRINT_FORMATS[key].label}  ${size}`);
    }
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(outDir, 'index.txt'), `${lines.join('\n')}\n`);
  console.log(`\nWrote ${outDir}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
