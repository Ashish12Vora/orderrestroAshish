// Thermal printers only know a few single-byte code pages, so a line with any
// other character (Devanagari, Bengali, Arabic, Chinese, accented Latin...) is
// drawn by the phone, which has the fonts and the text shaping, and sent as a
// 1-bit picture (GS v 0).

export const DOTS_PER_COLUMN = 12;

/** RGBA pixels -> GS v 0 bytes. A dot is black when the pixel is dark and opaque. */
export function rasterBytes(rgba, width, height) {
  const stride = Math.ceil(width / 8);
  const out = [0x1d, 0x76, 0x30, 0x00, stride & 0xff, stride >> 8, height & 0xff, height >> 8];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < stride; x++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const px = x * 8 + bit;
        if (px >= width) continue;
        const i = (y * width + px) * 4;
        const luminance = rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114;
        if (rgba[i + 3] > 127 && luminance < 160) byte |= 0x80 >> bit;
      }
      out.push(byte);
    }
  }
  return out;
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

function wrapMeasured(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // A word wider than the paper (or script written without spaces) breaks between characters.
    const chars = globalThis.Intl?.Segmenter ? [...new Intl.Segmenter().segment(word)].map((s) => s.segment) : [...word];
    for (const ch of chars) {
      if (line && ctx.measureText(line + ch).width > width) {
        lines.push(line);
        line = '';
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

/**
 * Draw one receipt line: `left` (and optionally `right`, against the right edge).
 * Returns GS v 0 bytes, or null where there is no canvas (unit tests, workers).
 */
export function canvasLine({ left, right = '', columns, align = 0, bold = false, big = false }) {
  if (typeof document === 'undefined') return null;
  const width = columns * DOTS_PER_COLUMN;
  const size = big ? 44 : 23;
  const lineHeight = Math.round(size * 1.4);
  const font = `${bold ? '700' : '500'} ${size}px sans-serif`;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.font = font;
  const rightWidth = right ? ctx.measureText(right).width + DOTS_PER_COLUMN : 0;
  const lines = wrapMeasured(ctx, left, Math.max(width - rightWidth, width / 3));
  canvas.width = width;
  canvas.height = lineHeight * lines.length;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  ctx.font = font;
  ctx.textBaseline = 'middle';
  lines.forEach((text, i) => {
    const y = lineHeight * i + lineHeight / 2;
    ctx.direction = RTL.test(text) ? 'rtl' : 'ltr';
    ctx.textAlign = align === 1 ? 'center' : align === 2 ? 'right' : 'left';
    ctx.fillText(text, align === 1 ? width / 2 : align === 2 ? width : 0, y);
  });
  if (right) {
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.fillText(right, width, lineHeight * (lines.length - 1) + lineHeight / 2);
  }
  return rasterBytes(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
}
