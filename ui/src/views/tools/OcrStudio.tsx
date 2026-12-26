import React, { useEffect, useRef, useState } from 'react';
import { FossIcon } from '../../components/FossIcon';
import { FileDropTemplate, SplitEditorTemplate, ToolPageTemplate, type TemplateTab } from '../../templates';
import { loadImageElement } from '../../lib/browser/mediaPlaylistPdfSvg';
import { renderPdfThumbnails } from '../../lib/browser/pdfEngine';
import { callApi, downloadText, isTauriDesktop } from '../../lib/fossBridge';

interface TextDetectorLike {
  detect: (src: CanvasImageSource) => Promise<Array<{ rawValue: string }>>;
}

const TABS: readonly TemplateTab[] = [
  { id: 'document', label: 'Document OCR' },
  { id: 'batch', label: 'Batch OCR' },
];

export default function OcrStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('document');
  const [sourceName, setSourceName] = useState<string>('');
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [language, setLanguage] = useState<string>('eng');
  const [contrast, setContrast] = useState<number>(135);
  const [threshold, setThreshold] = useState<number>(0);
  const [grayscale, setGrayscale] = useState<boolean>(true);
  const [textOut, setTextOut] = useState<string>('');
  const [status, setStatus] = useState<string>('Ready');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!imgEl || !canvasRef.current) return;
    const c = canvasRef.current;
    c.width = imgEl.naturalWidth;
    c.height = imgEl.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.filter = `${grayscale ? 'grayscale(100%) ' : ''}contrast(${contrast}%)`;
    ctx.drawImage(imgEl, 0, 0);
    ctx.filter = 'none';
    if (threshold > 0) {
      const id = ctx.getImageData(0, 0, c.width, c.height);
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const v = lum >= threshold ? 255 : 0;
        d[i] = d[i + 1] = d[i + 2] = v;
      }
      ctx.putImageData(id, 0, 0);
    }
  }, [imgEl, contrast, threshold, grayscale]);

  const handleFiles = async (files: FileList): Promise<void> => {
    const file = files[0];
    if (!file) return;
    setSourceName(file.name);
    if (file.name.toLowerCase().endsWith('.pdf')) {
      setStatus('Rendering PDF page 1 and extracting embedded text layer...');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pages = await renderPdfThumbnails(bytes, 1, 1.8);
      if (pages[0]) {
        const el = await loadImageElement(pages[0].dataUrl);
        setImgEl(el);
        if (pages[0].text) {
          setTextOut(pages[0].text);
          setStatus(`Loaded ${file.name} page 1 (${pages[0].text.length} embedded chars).`);
          return;
        }
      }
    } else {
      const el = await loadImageElement(file);
      setImgEl(el);
      setStatus(`Loaded ${file.name} (${el.naturalWidth}x${el.naturalHeight}).`);
    }
  };

  const runOcr = async (): Promise<void> => {
    if (!canvasRef.current) return;
    if (isTauriDesktop()) {
      const dataUrl = canvasRef.current.toDataURL('image/png');
      const res = await callApi('ocr_extract_bytes', { bytes_base64: dataUrl.split(',')[1] || '', language });
      if (res.ok && res.text) {
        setTextOut(String(res.text));
        setStatus('Desktop Tesseract OCR finished.');
        return;
      }
    }
    const winObj = window as unknown as { TextDetector?: new () => TextDetectorLike };
    if (winObj.TextDetector) {
      try {
        const detector = new winObj.TextDetector();
        const blocks = await detector.detect(canvasRef.current);
        const extracted = blocks.map((b) => b.rawValue).join('\n').trim();
        setTextOut(extracted || '(No text blocks detected by browser Shape TextDetector. Adjust contrast/threshold and retry.)');
        setStatus(`Browser TextDetector extracted ${blocks.length} block(s).`);
        return;
      } catch (err) {
        setStatus(err instanceof Error ? err.message : 'Browser TextDetector unavailable.');
      }
    }
    setStatus('Image preprocessed cleanly. Download cleaned PNG or run in Desktop for full Tesseract OCR.');
  };

  return (
    <ToolPageTemplate toolId="ocr" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div className="editor-pane-header toolbar-bar">
        <div className="topbar-left" style={{ flexWrap: 'wrap' }}>
          <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="OCR language" className="select select-sm" data-testid="ocr.language">
            <option value="eng">English (eng)</option>
            <option value="spa">Spanish (spa)</option>
            <option value="fra">French (fra)</option>
            <option value="deu">German (deu)</option>
          </select>
          <label className="topbar-left" style={{ fontSize: '0.78rem' }}>
            <input type="checkbox" data-testid="ocr.grayscale" checked={grayscale} onChange={(e) => setGrayscale(e.target.checked)} />
            <span>Grayscale</span>
          </label>
          <label className="topbar-left" style={{ fontSize: '0.78rem' }}>
            <span>Contrast {contrast}%</span>
            <input type="range" data-testid="ocr.contrast" min="80" max="240" value={contrast} onChange={(e) => setContrast(Number(e.target.value))} />
          </label>
          <label className="topbar-left" style={{ fontSize: '0.78rem' }}>
            <span>Threshold {threshold || 'Off'}</span>
            <input type="range" data-testid="ocr.threshold" min="0" max="220" step="10" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
          </label>
        </div>

        <div className="topbar-right">
          <span className="tile-desc" data-testid="ocr.status">{status}</span>
          <button
            type="button"
            disabled={!imgEl}
            className="btn btn-sm"
            data-testid="ocr.dl_cleaned"
            onClick={() => {
              if (!canvasRef.current) return;
              const a = document.createElement('a');
              a.href = canvasRef.current.toDataURL('image/png');
              a.download = `${(sourceName || 'scan').replace(/\.[^.]+$/, '')}_cleaned.png`;
              a.click();
            }}
          >
            <FossIcon name="download" size={14} />
            <span>Cleaned PNG</span>
          </button>
          <button type="button" disabled={!imgEl} className="btn btn-primary btn-sm" data-testid="ocr.run_btn" onClick={() => void runOcr()}>
            Extract Text
          </button>
        </div>
      </div>

      <FileDropTemplate
        title={sourceName || 'Drop scanned PNG, JPEG, WebP, or PDF page for local cleanup & OCR'}
        compact={Boolean(imgEl)}
        accept="image/*,.pdf"
        buttonLabel="Open Scan..."
        testId="ocr.dropzone"
        onFiles={(fl) => void handleFiles(fl)}
      />

      <SplitEditorTemplate
        leftLabel="Preprocessed Scan Preview"
        rightLabel="Recognized / Editable Text"
        onCopyRight={textOut ? () => void callApi('copy_to_clipboard', { text: textOut }) : undefined}
        onClearRight={textOut ? () => setTextOut('') : undefined}
        leftTestIdPrefix="ocr.left"
        rightTestIdPrefix="ocr.right"
        leftContent={<canvas ref={canvasRef} className="dark-canvas-bg" />}
        rightContent={
          <div className="editor-pane">
            <textarea
              value={textOut}
              onChange={(e) => setTextOut(e.target.value)}
              placeholder="Extracted text appears here..."
              className="foss-textarea"
              aria-label="OCR text output"
              data-testid="ocr.output"
            />
            <div className="workbench-head-actions">
              <button type="button" data-testid="ocr.dl_txt" disabled={!textOut} className="btn btn-sm" onClick={() => downloadText(textOut, 'ocr_output.txt')}>
                Export .txt
              </button>
            </div>
          </div>
        }
      />
    </ToolPageTemplate>
  );
}
