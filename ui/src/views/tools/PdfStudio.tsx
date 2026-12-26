import React, { useRef, useState } from 'react';
import { MoreOptionsMenu, NumericField } from '@dontkwo/astryx-ui';
import { FossIcon } from '../../components/FossIcon';
import { FileDropTemplate, ToolPageTemplate, type TemplateTab } from '../../templates';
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

const TABS: readonly TemplateTab[] = [
  { id: 'organize', label: 'Combine & Organize' },
  { id: 'split', label: 'Split PDF' },
  { id: 'annotate', label: 'Protect & Stamp' },
  { id: 'img2pdf', label: 'Images to PDF' },
];

interface LoadedPdf {
  name: string;
  bytes: Uint8Array;
  pages: number;
}

interface PageTile {
  id: string;
  sourceName: string;
  pageNum: number;
  dataUrl: string;
  rotateExtraDeg: number;
  deleted: boolean;
  selected: boolean;
  groupId: number | null;
}

export default function PdfStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('organize');
  const [pdfs, setPdfs] = useState<LoadedPdf[]>([]);
  const [pages, setPages] = useState<PageTile[]>([]);
  const [history, setHistory] = useState<PageTile[][]>([]);
  const [nextGroupId, setNextGroupId] = useState<number>(1);
  const [splitRange, setSplitRange] = useState<string>('1-2');
  const [everyN, setEveryN] = useState<number>(1);
  const [extractedText, setExtractedText] = useState<string>('');
  const [watermarkText, setWatermarkText] = useState<string>('CONFIDENTIAL');
  const [addPageNumbers, setAddPageNumbers] = useState<boolean>(true);
  const [pageNumFormat, setPageNumFormat] = useState<'n' | 'page_n' | 'n_of_total'>('n_of_total');
  const [pageNumPos, setPageNumPos] = useState<'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right'>('bottom-center');
  const [busy, setBusy] = useState<boolean>(false);
  const [status, setStatus] = useState<string>('Ready');
  const addPdfInputRef = useRef<HTMLInputElement | null>(null);
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<boolean>(false);

  const pushUndo = (snapshot: PageTile[]): void => {
    setHistory((prev) => [...prev.slice(-20), snapshot.map((p) => ({ ...p }))]);
  };

  const loadPdfFiles = async (fileList: FileList): Promise<void> => {
    const incoming = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.pdf'));
    if (incoming.length === 0) return;
    setBusy(true);
    try {
      let latestCount = 1;
      for (const file of incoming) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const info = await inspectPdfBytes(bytes);
        latestCount = info.pageCount;
        setPdfs((prev) => [...prev, { name: file.name, bytes, pages: info.pageCount }]);
        const thumbs = await renderPdfThumbnails(bytes, 30, 0.38);
        setPages((prev) => [
          ...prev,
          ...thumbs.map((t, i) => ({
            id: `${file.name}-${Date.now()}-${i}-${t.pageNum}`,
            sourceName: file.name,
            pageNum: t.pageNum,
            dataUrl: t.dataUrl,
            rotateExtraDeg: 0,
            deleted: false,
            selected: false,
            groupId: null,
          })),
        ]);
        setStatus(`Loaded ${file.name} (${info.pageCount} pages, ${formatBytes(bytes.byteLength)}).`);
      }
      setSplitRange(`1-${Math.max(1, Math.min(2, latestCount))}`);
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
      const activeOps = activePages.map((p) => ({ index0: (p.pageNum - 1) % Math.max(1, primaryPdf.pages), rotateExtraDeg: p.rotateExtraDeg }));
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
        pageNumFormat,
        pageNumPos,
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

  const handleImagesToPdf = async (files: FileList): Promise<void> => {
    const file = files[0];
    if (!file) return;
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
    pushUndo(pages);
    setPages((prev) => {
      const copy = [...prev];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      return copy;
    });
  };

  const rotateSelectedOrAll = (deltaDeg: number): void => {
    if (pages.length === 0) return;
    pushUndo(pages);
    const hasSelected = pages.some((p) => p.selected);
    setPages((prev) =>
      prev.map((p) => (!hasSelected || p.selected ? { ...p, rotateExtraDeg: (p.rotateExtraDeg + deltaDeg + 360) % 360 } : p)),
    );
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
    <ToolPageTemplate toolId="pdf" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <input
        ref={addPdfInputRef}
        type="file"
        accept=".pdf,application/pdf"
        aria-label="Add PDF files"
        data-testid="pdf.file_input"
        multiple
        hidden
        onChange={(ev) => {
          if (ev.target.files) {
            void loadPdfFiles(ev.target.files);
            ev.target.value = '';
          }
        }}
      />

      {tab === 'organize' ? (
        <div className="workbench-body">
          <div className="editor-pane-header toolbar-bar">
            <div className="topbar-left" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                data-testid="pdf.add_btn"
                onClick={() => addPdfInputRef.current?.click()}
              >
                <FossIcon name="plus" size={14} />
                <span>Add PDFs</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={pages.length === 0}
                data-testid="pdf.select_all_btn"
                onClick={() => setPages((prev) => prev.map((p) => ({ ...p, selected: true })))}
              >
                Select All
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={pages.length === 0}
                data-testid="pdf.deselect_btn"
                onClick={() => setPages((prev) => prev.map((p) => ({ ...p, selected: false })))}
              >
                Deselect
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={pages.length === 0}
                data-testid="pdf.rotate_ccw"
                onClick={() => rotateSelectedOrAll(-90)}
              >
                <FossIcon name="rotate_ccw" size={13} />
                <span>Rotate CCW</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={pages.length === 0}
                data-testid="pdf.rotate_cw"
                onClick={() => rotateSelectedOrAll(90)}
              >
                <FossIcon name="rotate_cw" size={13} />
                <span>Rotate CW</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={pages.length === 0}
                data-testid="pdf.group_btn"
                onClick={() => {
                  if (!pages.some((p) => p.selected)) return;
                  pushUndo(pages);
                  const gid = nextGroupId;
                  setNextGroupId((g) => g + 1);
                  setPages((prev) => prev.map((p) => (p.selected ? { ...p, groupId: gid } : p)));
                  setStatus(`Grouped selected pages as Group ${gid}.`);
                }}
              >
                Group
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={pages.length === 0}
                data-testid="pdf.ungroup_btn"
                onClick={() => {
                  if (!pages.some((p) => p.selected)) return;
                  pushUndo(pages);
                  setPages((prev) => prev.map((p) => (p.selected ? { ...p, groupId: null } : p)));
                  setStatus('Ungrouped selected pages.');
                }}
              >
                Ungroup
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={pages.length === 0}
                data-testid="pdf.duplicate_btn"
                onClick={() => {
                  const sel = pages.filter((p) => p.selected);
                  if (sel.length === 0) return;
                  pushUndo(pages);
                  setPages((prev) => [...prev, ...sel.map((s, k) => ({ ...s, id: `${s.id}-dup-${k}`, selected: false }))]);
                }}
              >
                <FossIcon name="copy" size={13} />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={history.length === 0}
                data-testid="pdf.undo_btn"
                onClick={() => {
                  const prevSnap = history[history.length - 1];
                  if (!prevSnap) return;
                  setHistory((h) => h.slice(0, -1));
                  setPages(prevSnap);
                }}
              >
                <FossIcon name="undo" size={13} />
                <span>Undo</span>
              </button>
              <MoreOptionsMenu>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!primaryPdf || busy}
                  data-testid="pdf.compress_btn"
                  onClick={() => void handleCompressPdf()}
                >
                  Optimize PDF Size
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  data-testid="pdf.to_docx"
                  onClick={() => void callApi('pdf_to_docx', { path: primaryPdf?.name || '' })}
                >
                  Convert PDF to DOCX {isTauriDesktop() ? '' : '(Desktop)'}
                </button>
              </MoreOptionsMenu>
            </div>

            <div className="topbar-right">
              <label className="topbar-left" style={{ fontSize: '0.78rem' }}>
                <input
                  type="checkbox"
                  checked={addPageNumbers}
                  data-testid="pdf.page_numbers_chk"
                  onChange={(e) => setAddPageNumbers(e.target.checked)}
                />
                <span>Page #s</span>
              </label>
              {addPageNumbers ? (
                <>
                  <select
                    value={pageNumFormat}
                    aria-label="Page number format"
                    className="select select-sm"
                    data-testid="pdf.page_num_fmt"
                    onChange={(e) => setPageNumFormat(e.target.value as 'n' | 'page_n' | 'n_of_total')}
                  >
                    <option value="n_of_total">1 / N</option>
                    <option value="page_n">Page 1</option>
                    <option value="n">1</option>
                  </select>
                  <select
                    value={pageNumPos}
                    aria-label="Page number position"
                    className="select select-sm"
                    data-testid="pdf.page_num_pos"
                    onChange={(e) => setPageNumPos(e.target.value as 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right')}
                  >
                    <option value="bottom-center">Bottom Center</option>
                    <option value="bottom-right">Bottom Right</option>
                    <option value="bottom-left">Bottom Left</option>
                    <option value="top-right">Top Right</option>
                  </select>
                </>
              ) : null}
              <button
                type="button"
                className="btn btn-sm"
                disabled={pdfs.length === 0 || busy}
                data-testid="pdf.merge_btn"
                onClick={() => void handleMergeAll()}
              >
                Merge ({pdfs.length})
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!primaryPdf || busy}
                data-testid="pdf.export_btn"
                onClick={() => void handleExportOrganized()}
              >
                <FossIcon name="check" size={13} />
                <span>Export Combined</span>
              </button>
            </div>
          </div>

          {pages.length === 0 ? (
            <FileDropTemplate
              title="No PDF files loaded"
              subtitle="Click 'Add PDFs' or drop PDF files here to combine, reorder, rotate, and organize."
              accept=".pdf,application/pdf"
              multiple={true}
              testId="pdf.dropzone"
              onFiles={(fl) => void loadPdfFiles(fl)}
            />
          ) : (
            <div className="card">
              <div className="editor-pane-header">
                <strong>Pages ({pages.length}) - {status}</strong>
              </div>
              <div className="pdf-reorder-grid" data-testid="pdf.page_grid">
                {pages.map((p, idx) => (
                  <div
                    key={p.id}
                    className={`card ${p.deleted ? 'pdf-page-deleted' : ''}`}
                    style={{ padding: '0.5rem', gap: '0.35rem' }}
                  >
                    <div className="editor-pane-header">
                      <label className="topbar-left" style={{ fontSize: '0.76rem' }}>
                        <input
                          type="checkbox"
                          checked={p.selected}
                          data-testid={`pdf.tile_sel_${idx}`}
                          aria-label={`Select page ${idx + 1}`}
                          onChange={() => setPages((prev) => prev.map((it, k) => (k === idx ? { ...it, selected: !it.selected } : it)))}
                        />
                        <span className="badge">#{idx + 1}{p.groupId ? ` · G${p.groupId}` : ''}</span>
                      </label>
                      <span className="tile-desc">p.{p.pageNum} {p.rotateExtraDeg ? `(+${p.rotateExtraDeg}deg)` : ''}</span>
                    </div>
                    <img src={p.dataUrl} alt={`Page ${p.pageNum}`} className="w-full" />
                    <div className="home-filters-row">
                      <button type="button" className="btn btn-ghost btn-sm" data-testid={`pdf.page_prev_${idx}`} aria-label={`Move page ${idx + 1} left`} onClick={() => movePage(idx, -1)}>Prev</button>
                      <button type="button" className="btn btn-ghost btn-sm" data-testid={`pdf.page_next_${idx}`} aria-label={`Move page ${idx + 1} right`} onClick={() => movePage(idx, 1)}>Next</button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        data-testid={`pdf.page_rot_${idx}`}
                        aria-label={`Rotate page ${idx + 1}`}
                        onClick={() => setPages((prev) => prev.map((it, k) => (k === idx ? { ...it, rotateExtraDeg: (it.rotateExtraDeg + 90) % 360 } : it)))}
                      >
                        +90
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        data-testid={`pdf.page_toggle_${idx}`}
                        aria-label={p.deleted ? `Restore page ${idx + 1}` : `Delete page ${idx + 1}`}
                        onClick={() => setPages((prev) => prev.map((it, k) => (k === idx ? { ...it, deleted: !it.deleted } : it)))}
                      >
                        {p.deleted ? 'Keep' : 'Drop'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'split' ? (
        <div className="card">
          <div className="home-filters-row">
            <input type="text" value={splitRange} onChange={(e) => setSplitRange(e.target.value)} placeholder="1-3,5" aria-label="Page range" className="input input-sm" data-testid="pdf.split_range" />
            <button type="button" disabled={!primaryPdf || busy} className="btn btn-primary btn-sm" data-testid="pdf.split_range_btn" onClick={() => void handleSplitRange()}>
              Extract Range
            </button>
            <NumericField id="pdf-split-n" ariaLabel="Split every N pages" value={everyN} min={1} max={100} onChange={setEveryN} />
            <button type="button" disabled={!primaryPdf || busy} className="btn btn-sm" data-testid="pdf.split_n_btn" onClick={() => void handleSplitEveryN()}>
              Split Every N
            </button>
            <button type="button" disabled={!primaryPdf || busy} className="btn btn-sm" data-testid="pdf.extract_text_btn" onClick={() => void handleExtractText()}>
              Extract Text
            </button>
          </div>
          {extractedText ? (
            <div className="editor-pane">
              <div className="editor-pane-header">
                <strong>Extracted Text</strong>
                <button type="button" className="btn btn-sm" data-testid="pdf.dl_txt" onClick={() => downloadText(extractedText, 'pdf_extracted.txt')}>
                  Save .txt
                </button>
              </div>
              <textarea readOnly value={extractedText} className="foss-textarea" aria-label="Extracted PDF text" data-testid="pdf.extracted_text" />
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'annotate' ? (
        <div className="card">
          <div className="home-filters-row">
            <input type="text" value={watermarkText} onChange={(e) => setWatermarkText(e.target.value)} placeholder="Watermark text" aria-label="Watermark text" className="input input-sm" data-testid="pdf.watermark_input" />
            <button
              type="button"
              className="btn btn-sm"
              data-testid="pdf.clear_sig_btn"
              onClick={() => {
                const c = sigCanvasRef.current;
                if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
              }}
            >
              Clear Signature
            </button>
            <button type="button" disabled={!primaryPdf || busy} className="btn btn-primary btn-sm" data-testid="pdf.stamp_export_btn" onClick={() => void handleExportOrganized()}>
              Stamp &amp; Export PDF
            </button>
          </div>
          <canvas
            ref={sigCanvasRef}
            width={420}
            height={140}
            aria-label="Handwritten signature pad"
            className="sig-canvas-pad"
            onPointerDown={(e) => drawSig(e, true)}
            onPointerMove={(e) => drawSig(e, false)}
            onPointerUp={() => { drawingRef.current = false; }}
            onPointerLeave={() => { drawingRef.current = false; }}
          />
        </div>
      ) : null}

      {tab === 'img2pdf' ? (
        <FileDropTemplate
          title="Drop PNG / JPEG image to convert into a local PDF document"
          accept="image/png,image/jpeg,image/webp"
          testId="pdf.img2pdf_drop"
          onFiles={(fl) => void handleImagesToPdf(fl)}
        />
      ) : null}
    </ToolPageTemplate>
  );
}
