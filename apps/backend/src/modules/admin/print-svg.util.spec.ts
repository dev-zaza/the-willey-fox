import * as fs from 'fs';
import * as path from 'path';
import {
  applyQrImage,
  buildPrintHtml,
  qrPngPixels,
  qrSlotMillimetres,
  readQrSlot,
  readSvgSizeMm,
} from './print-svg.util';

const ASSETS = path.join(__dirname, '../../assets/print-svg');

function svg(name: string): string {
  return fs.readFileSync(path.join(ASSETS, name), 'utf8');
}

describe('print svg product files', () => {
  it('reads the millimetre page size from each product face', () => {
    expect(readSvgSizeMm(svg('nametag-emergency-64x30.svg'))).toEqual({ wMm: 64, hMm: 30 });
    expect(readSvgSizeMm(svg('nametag-square-45x45.svg'))).toEqual({ wMm: 45, hMm: 45 });
    expect(readSvgSizeMm(svg('item-sticker-50x25.svg'))).toEqual({ wMm: 50, hMm: 25 });
    expect(readSvgSizeMm(svg('item-mini-30x30.svg'))).toEqual({ wMm: 30, hMm: 30 });
    expect(readSvgSizeMm(svg('luggage-tag-front-54x90.svg'))).toEqual({ wMm: 54, hMm: 100 });
    expect(readSvgSizeMm(svg('luggage-tag-reverse-54x90.svg'))).toEqual({ wMm: 54, hMm: 90 });
    expect(readSvgSizeMm(svg('keyring-front-38.svg'))).toEqual({ wMm: 38, hMm: 46.82 });
    expect(readSvgSizeMm(svg('keyring-reverse-38.svg'))).toEqual({ wMm: 38, hMm: 46.82 });
    expect(readSvgSizeMm(svg('wristband-medical-250x25.svg'))).toEqual({ wMm: 250, hMm: 22.79 });
    expect(readSvgSizeMm(svg('wristband-kids-event-250x25.svg'))).toEqual({ wMm: 250, hMm: 22.79 });
  });

  it('keeps the nametag QR image box and swaps only the bitmap', () => {
    const source = svg('nametag-emergency-64x30.svg');
    const slot = readQrSlot(source);
    expect(slot).toMatchObject({ x: 9581, y: 1786, width: 3286, height: 3286, dark: '#1a1a1a' });
    expect(qrSlotMillimetres(source, slot!)).toBeCloseTo(15.12, 1);
    expect(qrPngPixels(qrSlotMillimetres(source, slot!))).toBe(512);

    const uri = 'data:image/png;base64,QUJD';
    const out = applyQrImage(source, uri);
    expect(out).toContain(`x="9581" y="1786" width="3286" height="3286"`);
    expect(out).toContain(`href="${uri}"`);
    expect(out).not.toContain('iVBORw0KGgoAAAANSUhEUgAAAPgAAAD5');
  });

  it('replaces the luggage-tag vector QR with a 28 mm image in the 420 box', () => {
    const source = svg('luggage-tag-front-54x90.svg');
    const slot = readQrSlot(source);
    expect(slot).toEqual({ x: 196, y: 504, width: 420, height: 420, dark: '#3A1C00' });
    expect(qrSlotMillimetres(source, slot!)).toBeCloseTo(28, 5);
    expect(qrPngPixels(28)).toBe(661);

    const out = applyQrImage(source, 'data:image/png;base64,QUJD');
    expect(out).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
    expect(out).toContain('x="196" y="504" width="420" height="420"');
    expect(out).not.toContain('M196.0 504.0h16.8');
    expect(readQrSlot(svg('luggage-tag-reverse-54x90.svg'))).toBeNull();
    expect(readQrSlot(svg('keyring-front-38.svg'))).toBeNull();
  });

  it('places a square QR on every scannable face', () => {
    const faces = [
      'nametag-square-45x45.svg',
      'item-sticker-50x25.svg',
      'item-mini-30x30.svg',
      'keyring-reverse-38.svg',
      'wristband-medical-250x25.svg',
      'wristband-kids-event-250x25.svg',
    ];
    for (const name of faces) {
      const slot = readQrSlot(svg(name));
      expect(slot).not.toBeNull();
      expect(slot!.width).toBe(slot!.height);
      expect(qrSlotMillimetres(svg(name), slot!)).toBeGreaterThan(8);
    }
  });

  it('finds the luggage-bar QR image and gives each face its own page size', () => {
    const bar = svg('10-luggage-bar-90x35mm-print.svg');
    const slot = readQrSlot(bar);
    expect(slot).toMatchObject({ x: 716, y: 166, width: 128, height: 128 });

    const html = buildPrintHtml([
      { svg: '<svg id="front" width="54mm" height="100mm"></svg>', wMm: 54, hMm: 100 },
      { svg: '<svg id="back" width="54mm" height="90mm"></svg>', wMm: 54, hMm: 90 },
    ]);
    expect(html).toContain('@page sheet0 { size: 54mm 100mm; margin: 0; }');
    expect(html).toContain('@page sheet1 { size: 54mm 90mm; margin: 0; }');
    expect(html).toContain('id="front__p0"');
    expect(html).toContain('id="back__p1"');
    expect(html).toContain('family=Inter');
  });
});
