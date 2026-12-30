import React, { useEffect, useState } from 'react';
import { ConfirmDialog, LabeledField, StyledFilePicker, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { ActionGlyph } from '../components/ToolIcons';
import { callApi, copyTextSafe, deriveOutputName, downloadBase64File, downloadTextFile, fileToBase64 } from '../lib/bridge';
import { THEME_PRESETS } from '../lib/themes';

interface PdfThumb {
  page: number;
  width_pt: number;
  height_pt: number;
  rotation: number;
  text_preview: string;
  svg_data_url: string;
}

export function PdfStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [tab, setTab] = useState<'organize' | 'split' | 'security'>('organize');
  const [pdfs, setPdfs] = useState<Array<{ name: string; b64: string; pages: number; thumbs: PdfThumb[] }>>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [pageNum, setPageNum] = useState<number>(1);
  const [splitEnd, setSplitEnd] = useState<number>(1);
  const [orderList, setOrderList] = useState<number[]>([]);
  const [wmText, setWmText] = useState<string>('CONFIDENTIAL');
  const [wmOpacity, setWmOpacity] = useState<number>(0.28);
  const [pageNumPos, setPageNumPos] = useState<string>('bottom-center');
  const [pdfPassword, setPdfPassword] = useState<string>('');
  const [extractedText, setExtractedText] = useState<string>('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState<boolean>(false);

  const inspectPdf = async (name: string, b64: string): Promise<{ name: string; b64: string; pages: number; thumbs: PdfThumb[] }> => {
    const info = await callApi('pdf_thumbnails', { bytes_b64: b64 });
    const pages = Number(info.pages ?? 1);
    const thumbs = Array.isArray(info.thumbnails) ? (info.thumbnails as PdfThumb[]) : [];
    return { name, b64, pages, thumbs };
  };

  const addFiles = async (files: File[]): Promise<void> => {
    const loaded: Array<{ name: string; b64: string; pages: number; thumbs: PdfThumb[] }> = [];
    for (const file of files) {
      const b64 = await fileToBase64(file);
      loaded.push(await inspectPdf(file.name, b64));
    }
    setPdfs((prev) => {
      const next = [...prev, ...loaded];
      if (loaded[0]) {
        const idx = prev.length;
        setSelectedIdx(idx);
        setPageNum(1);
        setSplitEnd(loaded[0].pages);
        setOrderList(Array.from({ length: loaded[0].pages }, (_, i) => i + 1));
      }
      return next;
    });
    onStatus(`Loaded ${loaded.length} PDF file(s)`);
  };

  const loadSamplePdf = async (): Promise<void> => {
    const [p1, p2] = await Promise.all([
      callApi('resume_export_pdf', {
        resume: {
          name: 'Sample Engineering Report (Page 1)',
          contact: 'FOSSEverything Local PDF Core',
          summary: 'Generated on device using pure-Rust lopdf stream authoring. Reorder, watermark, number, or extract pages.',
          experience: [{ role: 'Local Pipeline', company: 'Rust Core', dates: '2026', bullets: 'Zero cloud uploads\nDeterministic page layout' }],
          skills: 'PDF 1.7, Watermarks, Page Numbers, Split & Merge',
        },
      }),
      callApi('resume_export_pdf', {
        resume: {
          name: 'Sample Appendix (Page 2)',
          contact: 'FOSSEverything Local PDF Core',
          summary: 'Second page included so reorder, page deletion, and range split work immediately on sample.',
          experience: [{ role: 'Verification', company: 'Rust Core', dates: '2026', bullets: 'Pure-Rust merge\nPage rotation & numbering' }],
          skills: 'Split, Merge, Rotate, Delete, Watermark',
        },
      }),
    ]);
    let b64Out = typeof p1.bytes_b64 === 'string' ? p1.bytes_b64 : '';
    if (b64Out && typeof p2.bytes_b64 === 'string') {
      const merged = await callApi('pdf_merge', { files: [{ bytes_b64: b64Out }, { bytes_b64: p2.bytes_b64 }] });
      if (merged.ok && typeof merged.bytes_b64 === 'string') b64Out = merged.bytes_b64;
    }
    if (b64Out) {
      const item = await inspectPdf('sample_report.pdf', b64Out);
      setPdfs((prev) => {
        setSelectedIdx(prev.length);
        return [...prev, item];
      });
      setPageNum(1);
      setSplitEnd(item.pages);
      setOrderList(Array.from({ length: item.pages }, (_, i) => i + 1));
      onStatus(`Loaded sample ${item.pages}-page PDF document`);
    }
  };

  const active = pdfs[selectedIdx];

  useEffect(() => {
    if (active) {
      setOrderList(Array.from({ length: active.pages }, (_, i) => i + 1));
      setSplitEnd(active.pages);
      if (pageNum > active.pages) setPageNum(1);
    }
  }, [selectedIdx, active?.pages]);

  const runSingle = async (method: string, extra: Record<string, unknown>, suffix: string, ext: string = 'pdf', keepOriginal: boolean = false): Promise<void> => {
    if (!active) {
      onStatus('Load or generate a PDF file first.', true);
      return;
    }
    const res = await callApi(method, { bytes_b64: active.b64, filename: active.name, output_ext: ext, ...extra });
    if (!res.ok) {
      onStatus(String(res.error || 'PDF operation failed'), true);
      return;
    }
    if (typeof res.text === 'string') {
      setExtractedText(res.text);
      onStatus(`Extracted text from ${active.name}`);
      return;
    }
    if (typeof res.bytes_b64 === 'string') {
      if (ext === 'pdf' && res.bytes_b64 && !keepOriginal) {
        const refreshed = await inspectPdf(active.name, res.bytes_b64);
        setPdfs((prev) => prev.map((d, idx) => (idx === selectedIdx ? refreshed : d)));
      }
      const outName = deriveOutputName(active.name, suffix, ext);
      downloadBase64File(outName, res.bytes_b64, ext === 'pdf' ? 'application/pdf' : 'application/octet-stream');
      onStatus(`Saved ${outName}`);
    }
  };

  const moveOrder = (idx: number, delta: number): void => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= orderList.length) return;
    const copy = [...orderList];
    const [picked] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, picked);
    setOrderList(copy);
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-studio-tabbar">
        <div className="foss-row-wrap">
          <button type="button" data-testid="pdf.tab.organize" className={tab === 'organize' ? 'ui-btn-primary' : ''} onClick={() => { setTab('organize'); onStatus(''); }}>Organize & Merge</button>
          <button type="button" data-testid="pdf.tab.split" className={tab === 'split' ? 'ui-btn-primary' : ''} onClick={() => { setTab('split'); onStatus(''); }}>Split & Extract</button>
          <button type="button" data-testid="pdf.tab.security" className={tab === 'security' ? 'ui-btn-primary' : ''} onClick={() => { setTab('security'); onStatus(''); }}>Watermark & Security</button>
        </div>
        <button type="button" data-testid="pdf.sample_btn" onClick={() => void loadSamplePdf()}>
          <ActionGlyph name="sample" size={14} />
          <span>Load Sample PDF</span>
        </button>
      </div>

      <StyledFilePicker accept=".pdf" multiple label="Drop one or more PDF files to preview thumbnails, reorder, watermark, split, or merge" onSelectFiles={(files) => void addFiles(files)} />

      {pdfs.length > 0 ? (
        <div className="foss-row-wrap">
          {pdfs.map((doc, idx) => (
            <button
              key={`${doc.name}-${idx}`}
              type="button"
              data-testid={`pdf.doc.${idx}`}
              className={idx === selectedIdx ? 'ui-btn-active' : ''}
              onClick={() => setSelectedIdx(idx)}
            >
              {doc.name} ({doc.pages}p)
            </button>
          ))}
        </div>
      ) : null}

      {tab === 'organize' ? (
        <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
          <LabeledField label="Page">
            <WheelSafeNumberInput ariaLabel="Target page" value={pageNum} min={1} max={Math.max(1, active?.pages ?? 999)} step={1} onChange={setPageNum} />
          </LabeledField>
          <button type="button" data-testid="pdf.rotate_btn" className="ui-btn-primary" onClick={() => void runSingle('pdf_rotate_page', { page: pageNum, degrees: 90 }, 'rotated')}>Rotate 90</button>
          <button type="button" data-testid="pdf.remove_page_btn" className="ui-btn-danger" disabled={!active || active.pages <= 1} onClick={() => setConfirmDeleteOpen(true)}>Remove Page</button> {/* noqa: 67 */}
          <button
            type="button"
            data-testid="pdf.reorder_btn"
            disabled={!active || orderList.length < 2 || orderList.every((n, i) => n === i + 1)}
            onClick={() => void runSingle('pdf_reorder_pages', { order: orderList }, 'reordered')}
          >
            Apply Page Order
          </button>
          <button
            type="button"
            data-testid="pdf.merge_btn"
            onClick={async () => {
              if (pdfs.length < 2) {
                onStatus('Load at least 2 PDFs to merge.', true);
                return;
              }
              const res = await callApi('pdf_merge', { files: pdfs.map((doc) => ({ bytes_b64: doc.b64 })) });
              if (res.ok && typeof res.bytes_b64 === 'string') {
                downloadBase64File(deriveOutputName(pdfs[0].name, 'merged', 'pdf'), res.bytes_b64, 'application/pdf');
                onStatus(`Merged ${pdfs.length} PDFs`);
              } else {
                onStatus(String(res.error || 'Merge failed'), true);
              }
            }}
          >
            Merge All ({pdfs.length})
          </button>
        </div>
      ) : null}

      {tab === 'split' ? (
        <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
          <LabeledField label="Start Page">
            <WheelSafeNumberInput ariaLabel="Start page" value={pageNum} min={1} max={Math.max(1, active?.pages ?? 999)} step={1} onChange={setPageNum} />
          </LabeledField>
          <LabeledField label="End Page">
            <WheelSafeNumberInput ariaLabel="End page" value={splitEnd} min={1} max={Math.max(1, active?.pages ?? 999)} step={1} onChange={setSplitEnd} />
          </LabeledField>
          <button type="button" data-testid="pdf.extract_text_btn" className="ui-btn-primary" onClick={() => void runSingle('pdf_extract_text', {}, 'text')}>Extract Text</button>
          <button type="button" data-testid="pdf.extract_page_btn" onClick={() => void runSingle('pdf_split', { start_page: pageNum, end_page: Math.max(pageNum, splitEnd) }, `p${pageNum}-${Math.max(pageNum, splitEnd)}`, 'pdf', true)}>Extract Range</button>
          <button type="button" data-testid="pdf.to_docx_btn" onClick={() => void runSingle('pdf_to_docx', {}, 'document', 'docx', true)}>PDF to DOCX (Desktop)</button>
        </div>
      ) : null}

      {tab === 'security' ? (
        <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
          <LabeledField label="Watermark Text">
            <input type="text" aria-label="Watermark text" data-testid="pdf.watermark_text" value={wmText} onChange={(ev) => setWmText(ev.target.value)} />
          </LabeledField>
          <LabeledField label="Opacity">
            <WheelSafeNumberInput ariaLabel="Watermark opacity" value={wmOpacity} min={0.05} max={1} step={0.05} onChange={setWmOpacity} />
          </LabeledField>
          <button type="button" data-testid="pdf.watermark_btn" className="ui-btn-primary" onClick={() => void runSingle('pdf_watermark', { text: wmText, opacity: wmOpacity }, 'watermarked')}>Apply Watermark</button>
          <LabeledField label="Numbers Position">
            <select aria-label="Page number position" data-testid="pdf.numbers_pos" value={pageNumPos} onChange={(ev) => setPageNumPos(ev.target.value)}>
              <option value="bottom-center">Bottom Center</option>
              <option value="bottom-right">Bottom Right</option>
              <option value="top-right">Top Right</option>
            </select>
          </LabeledField>
          <button type="button" data-testid="pdf.numbers_btn" onClick={() => void runSingle('pdf_add_page_numbers', { position: pageNumPos }, 'numbered')}>Add Page Numbers</button>
          <button type="button" data-testid="pdf.compress_btn" onClick={() => void runSingle('pdf_compress', {}, 'compressed')}>Compress</button>
          <LabeledField label="Password">
            <input type="password" aria-label="PDF encryption password" data-testid="pdf.password" placeholder="Desktop protect/unlock" value={pdfPassword} onChange={(ev) => setPdfPassword(ev.target.value)} />
          </LabeledField>
          <button type="button" data-testid="pdf.protect_btn" onClick={() => void runSingle('pdf_protect', { password: pdfPassword }, 'protected', 'pdf', true)}>Protect (Desktop)</button>
          <button type="button" data-testid="pdf.unlock_btn" onClick={() => void runSingle('pdf_unlock', { password: pdfPassword }, 'unlocked')}>Unlock (Desktop)</button>
        </div>
      ) : null}

      {active && active.thumbs.length > 0 ? (
        <div className="foss-preset-grid" data-testid="pdf.thumbnails">
          {orderList.map((pnum, idx) => {
            const thumb = active.thumbs.find((t) => t.page === pnum) || active.thumbs[0];
            return (
              <div key={`${pnum}-${idx}`} className="foss-card" style={{ borderColor: pageNum === pnum ? 'var(--ui-accent)' : undefined }}>
                <button
                  type="button"
                  data-testid={`pdf.thumb.${idx}`}
                  className="foss-pdf-stage"
                  aria-label={`Select page ${pnum}`}
                  onClick={() => setPageNum(pnum)}
                >
                  <img
                    src={thumb.svg_data_url}
                    alt={`Page ${pnum}`}
                    className="foss-pdf-thumb-img"
                  />
                </button>
                <div className="foss-row-wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="foss-thumb-label">Slot {idx + 1} (P{pnum})</span>
                  {orderList.length > 1 ? (
                    <div className="foss-row-wrap">
                      <button type="button" data-testid={`pdf.move_up.${idx}`} className="foss-mini-btn" disabled={idx === 0} onClick={() => moveOrder(idx, -1)}>Up</button>
                      <button type="button" data-testid={`pdf.move_down.${idx}`} className="foss-mini-btn" disabled={idx === orderList.length - 1} onClick={() => moveOrder(idx, 1)}>Down</button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="foss-empty-state">Load a PDF file or click Load Sample PDF above to inspect pages, reorder, split, or watermark.</div>
      )}

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Confirm Page Deletion"
        message={`Remove page ${pageNum} and save a trimmed copy?`}
        confirmLabel="Remove Page"
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          void runSingle('pdf_delete_page', { page: pageNum }, 'trimmed');
        }}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      {extractedText ? (
        <div className="foss-col-stack">
          <div className="foss-row-wrap">
            <button type="button" data-testid="pdf.copy_text_btn" onClick={() => { void copyTextSafe(extractedText); onStatus('Copied PDF text'); }}>
              <ActionGlyph name="copy" size={14} /><span>Copy Text</span>
            </button>
            <button type="button" data-testid="pdf.save_text_btn" onClick={() => downloadTextFile(deriveOutputName(active?.name, 'text', 'txt'), extractedText)}>
              <ActionGlyph name="download" size={14} /><span>Save TXT</span>
            </button>
          </div>
          <textarea readOnly data-testid="pdf.extracted_text" aria-label="Extracted PDF text" value={extractedText} />
        </div>
      ) : null}
    </div>
  );
}

export function OcrStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [fileB64, setFileB64] = useState<string>('');
  const [lang, setLang] = useState<string>('eng');
  const [dpi, setDpi] = useState<number>(200);
  const [text, setText] = useState<string>('');

  const handlePick = async (files: File[]): Promise<void> => {
    const picked = files[0];
    if (!picked) return;
    setFileName(picked.name);
    setFileB64(await fileToBase64(picked));
    onStatus(`Staged ${picked.name} for OCR`);
  };

  const loadSampleScan = (): void => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 140;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = THEME_PRESETS[1].tokens.surface;
      ctx.fillRect(0, 0, 480, 140);
      ctx.fillStyle = THEME_PRESETS[1].tokens.text;
      ctx.font = 'bold 1.5rem sans-serif';
      ctx.fillText('FOSSEverything OCR Sample', 28, 56);
      ctx.font = '1.1rem monospace';
      ctx.fillText('Local-first document scan 2026', 28, 96);
    }
    const raw = canvas.toDataURL('image/png').split(',')[1] || '';
    setFileName('sample_scan.png');
    setFileB64(raw);
    onStatus('Loaded sample scan image for OCR');
  };

  const recognize = async (): Promise<void> => {
    if (!fileB64) {
      onStatus('Select an image or scanned PDF first.', true);
      return;
    }
    const res = await callApi('ocr_recognize_image', { bytes_b64: fileB64, filename: fileName, language: lang, dpi });
    if (!res.ok) {
      onStatus(String(res.error || 'OCR requires desktop Tesseract runtime'), true);
      return;
    }
    setText(String(res.text || ''));
    onStatus(`OCR completed (${String(res.engine || 'tesseract')})`);
  };

  const isImageInput = Boolean(fileB64) && !fileName.toLowerCase().endsWith('.pdf');

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
          <LabeledField label="Language">
            <select aria-label="OCR language" data-testid="ocr.lang" value={lang} onChange={(ev) => setLang(ev.target.value)}>
              <option value="eng">English (eng)</option>
              <option value="spa">Spanish (spa)</option>
              <option value="fra">French (fra)</option>
              <option value="deu">German (deu)</option>
              <option value="ita">Italian (ita)</option>
              <option value="por">Portuguese (por)</option>
              <option value="jpn">Japanese (jpn)</option>
              <option value="chi_sim">Chinese Simplified</option>
            </select>
          </LabeledField>
          <LabeledField label="DPI">
            <select aria-label="OCR DPI" data-testid="ocr.dpi" value={String(dpi)} onChange={(ev) => setDpi(Number(ev.target.value))}>
              <option value="150">150 DPI</option>
              <option value="200">200 DPI</option>
              <option value="300">300 DPI</option>
            </select>
          </LabeledField>
          <button type="button" data-testid="ocr.run_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void recognize()}>
            Run OCR
          </button>
          <button
            type="button"
            data-testid="ocr.searchable_btn"
            disabled={!fileB64}
            onClick={async () => {
              const res = await callApi('ocr_create_searchable_pdf', { bytes_b64: fileB64, filename: fileName, language: lang, dpi, output_ext: 'pdf' });
              if (res.ok && typeof res.bytes_b64 === 'string') {
                downloadBase64File(deriveOutputName(fileName, 'searchable', 'pdf'), res.bytes_b64, 'application/pdf');
                onStatus('Saved searchable OCR PDF');
              } else {
                onStatus(String(res.error || 'Searchable PDF requires desktop OCR engine'), true);
              }
            }}
          >
            Searchable PDF (Desktop)
          </button>
          <button type="button" data-testid="ocr.copy_btn" disabled={!text} onClick={() => { void copyTextSafe(text); onStatus('Copied OCR text'); }}>
            Copy Text
          </button>
          <button type="button" data-testid="ocr.save_btn" disabled={!text} onClick={() => downloadTextFile(deriveOutputName(fileName, 'ocr', 'txt'), text)}>
            Save Text
          </button>
        </div>
        <button type="button" data-testid="ocr.sample_btn" onClick={loadSampleScan}>
          <ActionGlyph name="sample" size={14} /><span>Load Sample</span>
        </button>
      </div>
      <StyledFilePicker accept="image/*,.pdf" label="Drop scanned PNG, JPEG, TIFF, or PDF" fileName={fileName} onSelectFiles={(files) => void handlePick(files)} />
      <div className={isImageInput ? 'foss-split-grid' : 'foss-col-stack'}>
        {isImageInput ? (
          <div className="foss-preview-surface">
            <img
              src={`data:image/${fileName.toLowerCase().endsWith('.jpg') || fileName.toLowerCase().endsWith('.jpeg') ? 'jpeg' : fileName.toLowerCase().endsWith('.webp') ? 'webp' : 'png'};base64,${fileB64}`}
              alt={fileName || 'Staged scan'}
              style={{ maxWidth: '100%', maxHeight: 280, objectFit: 'contain' }}
            />
          </div>
        ) : null}
        <textarea data-testid="ocr.output_text" aria-label="Recognized OCR text" className="foss-tall-textarea" value={text} onChange={(ev) => setText(ev.target.value)} placeholder="Recognized text appears here..." />
      </div>
    </div>
  );
}

export function MarkdownStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('markdown_document.md');
  const [md, setMd] = useState<string>('# Project Notes\n\n- [x] Pure Rust parser\n- [ ] Export styled HTML\n\n| Metric | Value |\n| :--- | ---: |\n| Speed | < 1 ms |\n');
  const [flavor, setFlavor] = useState<string>('gfm');
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');
  const [html, setHtml] = useState<string>('');

  useEffect(() => {
    void callApi('markdown_export_html', { text: md, title: 'Markdown Preview', flavor, theme: previewTheme }).then((res) => {
      if (res.ok && typeof res.html === 'string') setHtml(res.html);
    });
  }, [md, flavor, previewTheme]);

  const insertSnippet = async (kind: string): Promise<void> => {
    const res = await callApi('markdown_format_snippet', { kind });
    if (res.ok && typeof res.snippet === 'string') {
      setMd((prev) => `${prev}\n${res.snippet}`);
    }
  };

  const words = md.trim() ? md.trim().split(/\s+/).length : 0;

  return (
    <div className="foss-col-stack">
      <StyledFilePicker accept=".md,.markdown,.txt" label="Drop a Markdown (.md) file to edit and export" fileName={fileName === 'markdown_document.md' ? undefined : fileName} onSelectFiles={async (files) => {
        if (files[0]) {
          setFileName(files[0].name);
          setMd(await files[0].text());
        }
      }} />
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <LabeledField label="Flavor">
          <select aria-label="Markdown flavor" data-testid="markdown.flavor" value={flavor} onChange={(ev) => setFlavor(ev.target.value)}>
            <option value="gfm">GitHub Flavored (GFM)</option>
            <option value="commonmark">CommonMark</option>
          </select>
        </LabeledField>
        <LabeledField label="Export Theme">
          <select aria-label="Export theme" data-testid="markdown.theme" value={previewTheme} onChange={(ev) => setPreviewTheme(ev.target.value as 'light' | 'dark')}>
            <option value="light">Clean Light</option>
            <option value="dark">Slate Dark</option>
          </select>
        </LabeledField>
        <button type="button" data-testid="markdown.table_btn" onClick={() => void insertSnippet('table')}>Insert Table</button>
        <button type="button" data-testid="markdown.task_btn" onClick={() => void insertSnippet('task')}>Insert Task</button>
        <button type="button" data-testid="markdown.code_btn" onClick={() => void insertSnippet('code')}>Insert Code</button>
        <span className="foss-badge ui-tabular">{words} words</span>
        <button
          type="button"
          data-testid="markdown.export_html_btn"
          className="ui-btn-primary"
          onClick={async () => {
            const res = await callApi('markdown_export_html', { text: md, title: fileName, flavor, theme: previewTheme });
            if (res.ok && typeof res.html === 'string') {
              downloadTextFile(deriveOutputName(fileName, 'styled', 'html'), res.html, 'text/html');
              onStatus('Exported styled HTML document');
            } else {
              onStatus(String(res.error || 'HTML export failed'), true);
            }
          }}
        >
          Export HTML
        </button>
        <button
          type="button"
          data-testid="markdown.export_pdf_btn"
          onClick={async () => {
            const res = await callApi('markdown_export_pdf', { text: md, title: fileName, flavor });
            if (res.ok && typeof res.bytes_b64 === 'string') {
              downloadBase64File(deriveOutputName(fileName, 'export', 'pdf'), res.bytes_b64, 'application/pdf');
              onStatus('Exported Markdown PDF document');
            } else {
              onStatus(String(res.error || 'PDF export failed'), true);
            }
          }}
        >
          Export PDF
        </button>
        <button type="button" data-testid="markdown.copy_html_btn" onClick={() => { void copyTextSafe(html); onStatus('Copied rendered HTML'); }}>
          Copy HTML
        </button>
      </div>
      <div className="foss-split-grid">
        <textarea aria-label="Markdown source" data-testid="markdown.input" className="ui-mono foss-tall-textarea" style={{ minHeight: 420 }} value={md} onChange={(ev) => setMd(ev.target.value)} />
        <div className="foss-preview-surface" data-testid="markdown.preview">
          <iframe aria-label="Markdown Preview" sandbox="" srcDoc={html} className="foss-preview-frame" style={{ minHeight: 400 }} />
        </div>
      </div>
    </div>
  );
}

interface ExpEntry {
  role: string;
  company: string;
  dates: string;
  bullets: string;
}

export function ResumeStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [name, setName] = useState<string>('Jordan Vance');
  const [contact, setContact] = useState<string>('Austin, TX | jordan.vance@example.org');
  const [summary, setSummary] = useState<string>('Systems engineer building fast local-first desktop and WebAssembly applications.');
  const [education, setEducation] = useState<string>('B.S. Aerospace Engineering, University of Texas at Austin');
  const [skills, setSkills] = useState<string>('Rust, TypeScript, React, Python, CFD, SQLite');
  const [experience, setExperience] = useState<ExpEntry[]>([
    { role: 'Senior Systems Engineer', company: 'Orbital Dynamics', dates: '2024 - Present', bullets: 'Reduced latency by 72% via pure-Rust desktop pipelines.' },
  ]);
  const [theme, setTheme] = useState<string>('classic');
  const [jobDesc, setJobDesc] = useState<string>('Seeking Rust and TypeScript engineer for desktop systems and SQLite pipelines.');
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [ats, setAts] = useState<{ score: number; matched: string[]; missing: string[] }>({ score: 100, matched: [], missing: [] });

  const payload = { name, contact, summary, education, skills, experience };
  const reqSeqRef = React.useRef<number>(0);

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    const timer = window.setTimeout(() => {
      void callApi('resume_render_html', { resume: payload, theme }).then((res) => {
        if (seq === reqSeqRef.current && res.ok && typeof res.html === 'string') setPreviewHtml(res.html);
      });
      void callApi('resume_analyze_ats', { resume: payload, job_description: jobDesc }).then((res) => {
        if (seq === reqSeqRef.current && res.ok) {
          setAts({
            score: Number(res.score ?? 100),
            matched: (res.matched as string[]) || [],
            missing: (res.missing as string[]) || [],
          });
        }
      });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [name, contact, summary, education, skills, jobDesc, experience, theme]);

  const updateExp = (idx: number, patch: Partial<ExpEntry>): void => {
    setExperience((prev) => prev.map((e, i) => (i === idx ? { ...e, ...patch } : e)));
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <LabeledField label="Template">
          <select aria-label="Resume template" data-testid="resume.theme" value={theme} onChange={(ev) => setTheme(ev.target.value)}>
            <option value="classic">Classic Serif</option>
            <option value="modern">Modern Sans</option>
            <option value="executive">Executive Teal</option>
            <option value="minimal">Minimal Slate</option>
          </select>
        </LabeledField>
        <span className="foss-badge ui-tabular" style={{ fontWeight: 700 }}>ATS Match: {ats.score}%</span>
        <button
          type="button"
          data-testid="resume.export_pdf_btn"
          className="ui-btn-primary"
          onClick={async () => {
            const res = await callApi('resume_export_pdf', { resume: payload });
            if (res.ok && typeof res.bytes_b64 === 'string') {
              downloadBase64File(deriveOutputName(name.replace(/\s+/g, '_'), 'resume', 'pdf'), res.bytes_b64, 'application/pdf');
              onStatus('Exported vector PDF resume');
            }
          }}
        >
          Export PDF
        </button>
        <button
          type="button"
          data-testid="resume.export_docx_btn"
          onClick={async () => {
            const res = await callApi('resume_export_docx', { resume: payload });
            if (res.ok && typeof res.bytes_b64 === 'string') {
              downloadBase64File(deriveOutputName(name.replace(/\s+/g, '_'), 'resume', 'docx'), res.bytes_b64);
              onStatus('Exported DOCX resume');
            }
          }}
        >
          Export DOCX
        </button>
        <button
          type="button"
          data-testid="resume.export_md_btn"
          onClick={async () => {
            const res = await callApi('resume_export_markdown', { resume: payload });
            if (res.ok && typeof res.markdown === 'string') {
              downloadTextFile(deriveOutputName(name.replace(/\s+/g, '_'), 'resume', 'md'), res.markdown);
              onStatus('Exported Markdown resume');
            }
          }}
        >
          Export MD
        </button>
        <button
          type="button"
          data-testid="resume.save_profile_btn"
          onClick={async () => {
            await callApi('resume_save_profile', { resume: payload });
            downloadTextFile(deriveOutputName(name.replace(/\s+/g, '_'), 'profile', 'json'), JSON.stringify(payload, null, 2), 'application/json');
            onStatus('Saved resume profile JSON');
          }}
        >
          Save Profile
        </button>
      </div>

      {(ats.matched.length > 0 || ats.missing.length > 0) ? (
        <div className="foss-status-banner">
          {ats.matched.length > 0 ? <span>Matched ({ats.matched.length}): {ats.matched.slice(0, 8).join(', ')} </span> : null}
          {ats.missing.length > 0 ? <span>Missing: {ats.missing.slice(0, 10).join(', ')}</span> : null}
        </div>
      ) : null}

      <div className="foss-split-grid">
        <div className="foss-col-stack">
          <LabeledField label="Full Name">
            <input type="text" data-testid="resume.name" aria-label="Full Name" value={name} onChange={(ev) => setName(ev.target.value)} />
          </LabeledField>
          <LabeledField label="Contact">
            <input type="text" data-testid="resume.contact" aria-label="Contact Line" value={contact} onChange={(ev) => setContact(ev.target.value)} />
          </LabeledField>
          <LabeledField label="Summary">
            <textarea data-testid="resume.summary" aria-label="Summary" value={summary} onChange={(ev) => setSummary(ev.target.value)} />
          </LabeledField>
          {experience.map((exp, idx) => (
            <div key={idx} className="foss-panel-section">
              <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
                <span className="foss-section-title">Experience {idx + 1}</span>
                {experience.length > 1 ? (
                  <button
                    type="button"
                    data-testid={`resume.remove_exp.${idx}`}
                    className="foss-mini-btn ui-btn-danger"
                    onClick={() => setExperience((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
              <div className="foss-row-wrap">
                <input type="text" data-testid={`resume.exp_role.${idx}`} aria-label="Role" placeholder="Role" value={exp.role} onChange={(ev) => updateExp(idx, { role: ev.target.value })} className="foss-input-grow" />
                <input type="text" data-testid={`resume.exp_company.${idx}`} aria-label="Company" placeholder="Company" value={exp.company} onChange={(ev) => updateExp(idx, { company: ev.target.value })} className="foss-input-grow" />
                <input type="text" data-testid={`resume.exp_dates.${idx}`} aria-label="Dates" placeholder="Dates" value={exp.dates} onChange={(ev) => updateExp(idx, { dates: ev.target.value })} className="foss-input-short" />
              </div>
              <textarea data-testid={`resume.exp_bullets.${idx}`} aria-label="Experience bullets" value={exp.bullets} onChange={(ev) => updateExp(idx, { bullets: ev.target.value })} />
            </div>
          ))}
          <button type="button" data-testid="resume.add_exp_btn" onClick={() => setExperience((prev) => [...prev, { role: 'Engineer', company: 'Company', dates: '2025', bullets: 'Delivered core feature.' }])}>
            <ActionGlyph name="plus" size={14} /><span>Add Experience Role</span>
          </button>
          <LabeledField label="Education">
            <input type="text" data-testid="resume.education" aria-label="Education" placeholder="Education" value={education} onChange={(ev) => setEducation(ev.target.value)} />
          </LabeledField>
          <LabeledField label="Skills">
            <input type="text" data-testid="resume.skills" aria-label="Skills" value={skills} onChange={(ev) => setSkills(ev.target.value)} />
          </LabeledField>
          <LabeledField label="Target Job Description (for ATS)">
            <textarea data-testid="resume.job_desc" aria-label="Target Job Description" value={jobDesc} onChange={(ev) => setJobDesc(ev.target.value)} />
          </LabeledField>
        </div>
        <div className="foss-preview-surface" data-testid="resume.preview">
          <iframe aria-label="Resume Preview" sandbox="" srcDoc={previewHtml} className="foss-preview-frame" style={{ minHeight: 580 }} />
        </div>
      </div>
    </div>
  );
}
