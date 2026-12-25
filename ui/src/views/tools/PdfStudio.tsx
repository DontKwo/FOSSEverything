import React, { useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { MoreOptionsMenu, NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace, type WorkspaceTab } from '../../components/ToolWorkspace';
import {
  buildOrganizedPdf,
  compressPdfBytes,
  extractAllPdfText,
  imagesToPdfBytes,
  inspectPdfBytes,
  mergePdfBuffers,
  parsePageRangeString,
  renderPdfThumbnails,
} from '../../lib/browser/pdfEngine';
import { callApi, downloadBytes, downloadText, formatBytes, isTauriDesktop } from '../../lib/fossBridge';
import { DEFAULT_TOOL_COLORS } from '../../lib/catalog';
import { fossStyles } from '../../styles';

const TABS: readonly WorkspaceTab[] = [
  { id: 'organize', label: 'Organize & Merge' },
  { id: 'split', label: 'Split & Extract Text' },
  { id: 'annotate', label: 'Watermark & Sign' },
  { id: 'img2pdf', label: 'Images to PDF' },
];

interface LoadedPdf {
  name: string;
  bytes: Uint8Array;
  pages: number;
}

interface PageTile {
  pageNum: number;
  dataUrl: string;
  rotateExtraDeg: number;
  deleted: boolean;
}

export default function PdfStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('organize');
  const [pdfs, setPdfs] = useState<LoadedPdf[]>([]);
  const [pages, setPages] = useState<PageTile[]>([]);
  const [splitRange, setSplitRange] = useState<string>('1-2');
  const [everyN, setEveryN] = useState<number>(1);
  const [extractedText, setExtractedText] = useState<string>('');
  const [watermarkText, setWatermarkText] = useState<string>('CONFIDENTIAL');
  const [addPageNumbers, setAddPageNumbers] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [status, setStatus] = useState<string>('Drop PDF files to view page thumbnails, reorder, merge, split, watermark, or sign locally in your browser.');
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<boolean>(false);

  const loadPdfFile = async (file: File): Promise<void> => {
    setBusy(true);
    setStatus(`Loading ${file.name}...`);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = await inspectPdfBytes(bytes);
      setPdfs((prev) => [...prev, { name: file.name, bytes, pages: info.pageCount }]);
      const thumbs = await renderPdfThumbnails(bytes, 30, 0.38);
      setPages(thumbs.map((t) => ({ pageNum: t.pageNum, dataUrl: t.dataUrl, rotateExtraDeg: 0, deleted: false })));
      setSplitRange(`1-${Math.max(1, Math.min(2, info.pageCount))}`);
      setStatus(`Loaded ${file.name} (${info.pageCount} pages, ${formatBytes(bytes.byteLength)}).`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not parse PDF.');
    } finally {
      setBusy(false);
    }
  };

  const primaryPdf = pdfs[pdfs.length - 1] ?? null;

  const handleExportOrganized = async (): Promise<void> => {
    if (!primaryPdf) return;
    setBusy(true);
    try {
      const activePages = pages.filter((p) => !p.deleted);
      const activeOps = activePages.map((p) => ({ index0: p.pageNum - 1, rotateExtraDeg: p.rotateExtraDeg }));
      if (activeOps.length === 0) {
        setStatus('Keep at least one page before exporting.');
        return;
      }
      let sigBytes: Uint8Array | undefined;
      if (sigCanvasRef.current && tab === 'annotate') {
        const blob = await new Promise<Blob | null>((res) => sigCanvasRef.current?.toBlob(res, 'image/png'));
        if (blob && blob.size > 1500) {
          sigBytes = new Uint8Array(await blob.arrayBuffer());
        }
      }
      const out = await buildOrganizedPdf(primaryPdf.bytes, activeOps, {
        watermarkText: tab === 'annotate' ? watermarkText : undefined,
        addPageNumbers,
        signaturePngBytes: sigBytes,
      });
      const base = primaryPdf.name.replace(/\.pdf$/i, '');
      downloadBytes(out, `${base}_edited.pdf`, 'application/pdf');
      setStatus(`Exported ${activeOps.length} pages (${formatBytes(out.byteLength)}).`);
    } finally {
      setBusy(false);
    }
  };

  const handleMergeAll = async (): Promise<void> => {
    if (pdfs.length === 0) return;
    setBusy(true);
    try {
      const merged = await mergePdfBuffers(pdfs.map((p) => p.bytes));
      downloadBytes(merged, 'merged_document.pdf', 'application/pdf');
      setStatus(`Merged ${pdfs.length} PDF(s) -> ${formatBytes(merged.byteLength)}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleSplitRange = async (): Promise<void> => {
    if (!primaryPdf) return;
    setBusy(true);
    try {
      const indices = parsePageRangeString(splitRange, primaryPdf.pages);
      if (indices.length === 0) {
        setStatus('No valid pages matched that range.');
        return;
      }
      const out = await buildOrganizedPdf(
        primaryPdf.bytes,
        indices.map((i) => ({ index0: i, rotateExtraDeg: 0 })),
      );
      downloadBytes(out, `${primaryPdf.name.replace(/\.pdf$/i, '')}_split.pdf`, 'application/pdf');
      setStatus(`Extracted ${indices.length} page(s) (${formatBytes(out.byteLength)}).`);
    } finally {
      setBusy(false);
    }
  };

  const handleSplitEveryN = async (): Promise<void> => {
    if (!primaryPdf) return;
    const step = Math.max(1, everyN);
    setBusy(true);
    try {
      let count = 0;
      for (let start = 0; start < primaryPdf.pages; start += step) {
        const end = Math.min(primaryPdf.pages, start + step);
        const ops = Array.from({ length: end - start }, (_, i) => ({ index0: start + i, rotateExtraDeg: 0 }));
        const out = await buildOrganizedPdf(primaryPdf.bytes, ops);
        downloadBytes(out, `${primaryPdf.name.replace(/\.pdf$/i, '')}_part_${count + 1}.pdf`, 'application/pdf');
        count += 1;
      }
      setStatus(`Created ${count} split PDF files.`);
    } finally {
      setBusy(false);
    }
  };

  const handleExtractText = async (): Promise<void> => {
    if (!primaryPdf) return;
    setBusy(true);
    try {
      const res = await extractAllPdfText(primaryPdf.bytes);
      setExtractedText(res.fullText || '(No embedded text found; try OCR Studio for scanned images.)');
      setStatus(`Extracted text from ${res.pageCount} page(s).`);
    } finally {
      setBusy(false);
    }
  };

  const handleCompressPdf = async (): Promise<void> => {
    if (!primaryPdf) return;
    setBusy(true);
    try {
      const out = await compressPdfBytes(primaryPdf.bytes, true);
      downloadBytes(out, `${primaryPdf.name.replace(/\.pdf$/i, '')}_compressed.pdf`, 'application/pdf');
      setStatus(`Compressed PDF: ${formatBytes(primaryPdf.bytes.byteLength)} -> ${formatBytes(out.byteLength)}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleImagesToPdf = async (file: File): Promise<void> => {
    setBusy(true);
    try {
      const out = await imagesToPdfBytes([file]);
      downloadBytes(out, `${file.name.replace(/\.[^.]+$/, '')}.pdf`, 'application/pdf');
      setStatus(`Converted ${file.name} to PDF (${formatBytes(out.byteLength)}).`);
    } finally {
      setBusy(false);
    }
  };

  const movePage = (idx: number, dir: -1 | 1): void => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= pages.length) return;
    setPages((prev) => {
      const copy = [...prev];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      return copy;
    });
  };

  const drawSig = (ev: React.PointerEvent<HTMLCanvasElement>, start: boolean): void => {
    const c = sigCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const rect = c.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * c.width;
    const y = ((ev.clientY - rect.top) / rect.height) * c.height;
    if (start) {
      drawingRef.current = true;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineWidth = 2.8;
      ctx.lineCap = 'round';
      ctx.strokeStyle = DEFAULT_TOOL_COLORS.slateText;
    } else if (drawingRef.current) {
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  };

  return (
    <ToolWorkspace toolId="pdf" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div {...stylex.props(fossStyles.rowBetween)}>
        <span {...stylex.props(fossStyles.muted)} data-testid="pdf.status">{status}</span>
        {pdfs.length > 0 ? (
          <div {...stylex.props(fossStyles.rowWrap)} data-testid="pdf.report_badges">
            <span {...stylex.props(fossStyles.badge)}>{pdfs.length} file(s) queued</span>
            {primaryPdf ? <span {...stylex.props(fossStyles.badge)}>{primaryPdf.pages} pages</span> : null}
          </div>
        ) : null}
      </div>

      {tab === 'img2pdf' ? (
        <StyledDropzone
          accept=".png,.jpg,.jpeg,.webp"
          label="Drop an image (PNG/JPEG/WebP) to convert cleanly into a downloadable PDF"
          onSelectFile={(f) => void handleImagesToPdf(f)}
        />
      ) : (
        <StyledDropzone
          accept=".pdf"
          label="Drop PDF file(s) here to view pages, merge, split, rotate, watermark, or extract text"
          onSelectFile={(f) => void loadPdfFile(f)}
        />
      )}

      {tab === 'organize' ? (
        <div {...stylex.props(fossStyles.sectionStack)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <button type="button" disabled={busy || !primaryPdf} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="pdf.export_btn" onClick={() => void handleExportOrganized()}>
              Export Organized PDF
            </button>
            <button type="button" disabled={busy || pdfs.length < 2} {...stylex.props(fossStyles.btn)} data-testid="pdf.merge_btn" onClick={() => void handleMergeAll()}>
              Merge {pdfs.length} Queued PDFs
            </button>
            <MoreOptionsMenu label="More options">
              <button type="button" disabled={!primaryPdf} {...stylex.props(fossStyles.btn)} data-testid="pdf.rotate_cw" onClick={() => setPages((prev) => prev.map((p) => ({ ...p, rotateExtraDeg: (p.rotateExtraDeg + 90) % 360 })))}>
                Rotate All +90°
              </button>
              <button type="button" disabled={!primaryPdf} {...stylex.props(fossStyles.btn)} data-testid="pdf.compress_btn" onClick={() => void handleCompressPdf()}>
                Compress &amp; Clean Metadata
              </button>
              {isTauriDesktop() ? (
                <button type="button" {...stylex.props(fossStyles.btn)} data-testid="pdf.to_docx" onClick={() => void callApi('pdf_to_docx', {})}>
                  Export PDF to DOCX (Desktop)
                </button>
              ) : null}
            </MoreOptionsMenu>
          </div>

          {pages.length > 0 ? (
            <div {...stylex.props(fossStyles.tileGrid)} data-testid="pdf.page_grid">
              {pages.map((p, idx) => (
                <div key={`${p.pageNum}-${idx}`} {...stylex.props(fossStyles.surfaceCard)} className={p.deleted ? 'pdf-page-deleted' : undefined}>
                  <div {...stylex.props(fossStyles.rowBetween)}>
                    <strong>Page {p.pageNum}</strong>
                    <span {...stylex.props(fossStyles.badge)}>{p.rotateExtraDeg}°</span>
                  </div>
                  <img
                    src={p.dataUrl}
                    alt={`Page ${p.pageNum}`}
                    className="canvas-full-box"
                    style={p.rotateExtraDeg ? { transform: `rotate(${p.rotateExtraDeg}deg)` } : undefined}
                  />
                  <div {...stylex.props(fossStyles.rowWrap)}>
                    <button type="button" data-testid={`pdf.page_prev_${idx}`} {...stylex.props(fossStyles.btn)} onClick={() => movePage(idx, -1)}>Prev</button>
                    <button type="button" data-testid={`pdf.page_next_${idx}`} {...stylex.props(fossStyles.btn)} onClick={() => movePage(idx, 1)}>Next</button>
                    <button type="button" data-testid={`pdf.page_rot_${idx}`} {...stylex.props(fossStyles.btn)} onClick={() => setPages((prev) => prev.map((x, k) => (k === idx ? { ...x, rotateExtraDeg: (x.rotateExtraDeg + 90) % 360 } : x)))}>
                      +90°
                    </button>
                    <button type="button" data-testid={`pdf.page_toggle_${idx}`} {...stylex.props(fossStyles.btn)} onClick={() => setPages((prev) => prev.map((x, k) => (k === idx ? { ...x, deleted: !x.deleted } : x)))}>
                      {p.deleted ? 'Restore' : 'Remove'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'split' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" value={splitRange} onChange={(e) => setSplitRange(e.target.value)} placeholder="e.g. 1-3, 5" aria-label="Page range" {...stylex.props(fossStyles.input)} data-testid="pdf.split_range" />
            <button type="button" disabled={busy || !primaryPdf} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="pdf.split_range_btn" onClick={() => void handleSplitRange()}>
              Extract Range
            </button>
            <NumericField id="pdf.every_n" ariaLabel="Split every N pages" value={everyN} min={1} max={100} onChange={setEveryN} />
            <button type="button" disabled={busy || !primaryPdf} {...stylex.props(fossStyles.btn)} data-testid="pdf.split_n_btn" onClick={() => void handleSplitEveryN()}>
              Split Every N Pages
            </button>
            <button type="button" disabled={busy || !primaryPdf} {...stylex.props(fossStyles.btn)} data-testid="pdf.extract_text_btn" onClick={() => void handleExtractText()}>
              Extract Text
            </button>
          </div>
          {extractedText ? (
            <div {...stylex.props(fossStyles.sectionStack)}>
              <textarea readOnly value={extractedText} {...stylex.props(fossStyles.codeArea)} aria-label="Extracted PDF text" data-testid="pdf.extracted_text" />
              <div {...stylex.props(fossStyles.rowWrap)}>
                <button type="button" data-testid="pdf.dl_txt" {...stylex.props(fossStyles.btn)} onClick={() => downloadText(extractedText, 'extracted_pdf.txt')}>
                  Download .txt
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'annotate' ? (
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <input type="text" value={watermarkText} onChange={(e) => setWatermarkText(e.target.value)} placeholder="Watermark text" aria-label="Watermark text" {...stylex.props(fossStyles.input, fossStyles.inputGrow)} data-testid="pdf.watermark_input" />
            <label>
              <input type="checkbox" data-testid="pdf.page_numbers_chk" checked={addPageNumbers} onChange={(e) => setAddPageNumbers(e.target.checked)} /> Stamp page numbers
            </label>
            <button type="button" disabled={busy || !primaryPdf} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="pdf.stamp_export_btn" onClick={() => void handleExportOrganized()}>
              Stamp Watermark &amp; Signature
            </button>
          </div>
          <div {...stylex.props(fossStyles.sectionStack)}>
            <strong>Draw Signature Stamp (optional, stamped onto last page bottom-right)</strong>
            <canvas
              ref={sigCanvasRef}
              width={420}
              height={120}
              className="sig-canvas-pad"
              onPointerDown={(e) => drawSig(e, true)}
              onPointerMove={(e) => drawSig(e, false)}
              onPointerUp={() => { drawingRef.current = false; }}
              onPointerLeave={() => { drawingRef.current = false; }}
            />
            <div {...stylex.props(fossStyles.rowWrap)}>
              <button
                type="button"
                data-testid="pdf.clear_sig_btn"
                {...stylex.props(fossStyles.btn)}
                onClick={() => {
                  const ctx = sigCanvasRef.current?.getContext('2d');
                  if (ctx && sigCanvasRef.current) ctx.clearRect(0, 0, sigCanvasRef.current.width, sigCanvasRef.current.height);
                }}
              >
                Clear Signature
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
