// Lazy-loaded Browser PDF Engine using pdf-lib + pdfjs-dist (0 KB cost until PDF/OCR tool opens).
import { PDFDocument, StandardFonts, degrees, rgb as pdfRgb } from 'pdf-lib';
import { DEFAULT_TOOL_COLORS } from '../tokens.stylex';

function hexToPdfRgb(hex: string): ReturnType<typeof pdfRgb> {
  const clean = hex.slice(1);
  return pdfRgb(parseInt(clean.slice(0, 2), 16) / 255, parseInt(clean.slice(2, 4), 16) / 255, parseInt(clean.slice(4, 6), 16) / 255);
}

let pdfjsConfigured = false;

type PdfJsModule = typeof import('pdfjs-dist');
async function getPdfJs(): Promise<PdfJsModule> {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjsConfigured) {
    pdfjsConfigured = true;
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  }
  return pdfjs;
}

export interface PdfInspectSummary {
  pageCount: number;
  title: string;
  author: string;
  subject: string;
  creator: string;
  producer: string;
  sizeBytes: number;
}

export async function inspectPdfBytes(bytes: Uint8Array): Promise<PdfInspectSummary> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return {
    pageCount: doc.getPageCount(),
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    subject: doc.getSubject() || '',
    creator: doc.getCreator() || '',
    producer: doc.getProducer() || '',
    sizeBytes: bytes.byteLength,
  };
}

export async function renderPdfThumbnails(
  bytes: Uint8Array,
  maxPages: number = 24,
  scale: number = 0.45,
): Promise<{ pageNum: number; dataUrl: string; text: string }[]> {
  const pdfjs = await getPdfJs();
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const count = Math.min(doc.numPages, maxPages);
  const out: { pageNum: number; dataUrl: string; text: string }[] = [];
  for (let p = 1; p <= count; p += 1) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(40, Math.floor(vp.width));
    canvas.height = Math.max(40, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    }
    const content = await page.getTextContent();
    const text = content.items
      .map((it) => ('str' in it ? String(it.str) : ''))
      .join(' ')
      .trim();
    out.push({ pageNum: p, dataUrl: canvas.toDataURL('image/png'), text });
  }
  return out;
}

function getItemText(item: unknown): string {
  return item && typeof item === 'object' && 'str' in item ? String((item as { str: unknown }).str) : '';
}

export async function extractAllPdfText(bytes: Uint8Array): Promise<{ pageCount: number; pages: { page: number; text: string }[]; fullText: string }> {
  const pdfjs = await getPdfJs();
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const pages: { page: number; text: string }[] = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const text = content.items.map(getItemText).join(' ').trim();
    pages.push({ page: p, text });
  }
  return {
    pageCount: doc.numPages,
    pages,
    fullText: pages.map((p) => `--- Page ${p.page} ---\n${p.text}`).join('\n\n'),
  };
}

export async function mergePdfBuffers(buffers: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const buf of buffers) {
    const src = await PDFDocument.load(buf, { ignoreEncryption: true });
    const copied = await out.copyPages(src, src.getPageIndices());
    for (const p of copied) out.addPage(p);
  }
  return out.save({ useObjectStreams: true });
}

export function parsePageRangeString(spec: string, totalPages: number): number[] {
  const trimmed = spec.trim();
  if (!trimmed) return Array.from({ length: totalPages }, (_, i) => i);
  const indices: number[] = [];
  for (const part of trimmed.split(',')) {
    const token = part.trim();
    const dash = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (dash) {
      const a = Math.max(1, Number(dash[1]));
      const b = Math.min(totalPages, Number(dash[2]));
      for (let p = a; p <= b; p += 1) indices.push(p - 1);
    } else if (/^\d+$/.test(token)) {
      const p = Number(token);
      if (p >= 1 && p <= totalPages) indices.push(p - 1);
    }
  }
  return indices;
}

export async function buildOrganizedPdf(
  srcBytes: Uint8Array,
  pageOps: { index0: number; rotateExtraDeg: number }[],
  opts?: {
    watermarkText?: string;
    addPageNumbers?: boolean;
    pageNumFormat?: 'n' | 'page_n' | 'n_of_total';
    pageNumPos?: 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right';
    signaturePngBytes?: Uint8Array;
  },
): Promise<Uint8Array> {
  const src = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const copied = await out.copyPages(
    src,
    pageOps.map((op) => op.index0),
  );
  const font = await out.embedFont(StandardFonts.HelveticaBold);
  const sigImg = opts?.signaturePngBytes ? await out.embedPng(opts.signaturePngBytes) : null;

  copied.forEach((page, i) => {
    const curRot = page.getRotation().angle;
    page.setRotation(degrees((curRot + pageOps[i].rotateExtraDeg) % 360));
    const { width, height } = page.getSize();

    if (opts?.watermarkText?.trim()) {
      page.drawText(opts.watermarkText.trim(), {
        x: Math.max(24, width * 0.16),
        y: height * 0.48,
        size: Math.max(22, Math.min(48, width * 0.06)),
        font,
        color: hexToPdfRgb(DEFAULT_TOOL_COLORS.pdfWatermark),
        opacity: 0.28,
        rotate: degrees(32),
      });
    }
    if (opts?.addPageNumbers) {
      const label =
        opts.pageNumFormat === 'n'
          ? `${i + 1}`
          : opts.pageNumFormat === 'page_n'
            ? `Page ${i + 1}`
            : `${i + 1} / ${copied.length}`;
      const pos = opts.pageNumPos || 'bottom-center';
      const nx = pos.endsWith('right') ? Math.max(24, width - 72) : pos.endsWith('left') ? 24 : width / 2 - 16;
      const ny = pos.startsWith('top') ? Math.max(24, height - 24) : 18;
      page.drawText(label, {
        x: nx,
        y: ny,
        size: 10,
        font,
        color: hexToPdfRgb(DEFAULT_TOOL_COLORS.pdfTextMuted),
      });
    }
    if (sigImg && i === copied.length - 1) {
      const sigW = Math.min(180, width * 0.32);
      const sigH = (sigImg.height / sigImg.width) * sigW;
      page.drawImage(sigImg, {
        x: width - sigW - 36,
        y: 36,
        width: sigW,
        height: sigH,
      });
    }
    out.addPage(page);
  });

  return out.save({ useObjectStreams: true });
}

export async function imagesToPdfBytes(files: File[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const lower = file.name.toLowerCase();
    let img;
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
      img = await out.embedJpg(bytes);
    } else if (lower.endsWith('.png')) {
      img = await out.embedPng(bytes);
    } else {
      // Re-encode WebP/BMP/GIF via canvas -> PNG first
      const bmp = await createImageBitmap(file);
      const canvasEl = document.createElement('canvas');
      canvasEl.width = bmp.width;
      canvasEl.height = bmp.height;
      canvasEl.getContext('2d')?.drawImage(bmp, 0, 0);
      const blob = await new Promise<Blob | null>((res: (val: Blob | null) => void) => canvasEl.toBlob(res, 'image/png'));
      const pngBytes = blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array();
      img = await out.embedPng(pngBytes);
    }
    const page = out.addPage([img.width, img.height]);
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  }
  return out.save({ useObjectStreams: true });
}

export async function compressPdfBytes(bytes: Uint8Array, scrubMeta: boolean = true): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  if (scrubMeta) {
    doc.setTitle('');
    doc.setAuthor('');
    doc.setSubject('');
    doc.setKeywords([]);
    doc.setProducer('FOSSEverything');
    doc.setCreator('FOSSEverything');
  }
  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}
