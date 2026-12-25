import React, { useEffect, useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { loadImageElement } from '../../lib/browser/mediaPlaylistPdfSvg';
import { renderPdfThumbnails } from '../../lib/browser/pdfEngine';
import { callApi, downloadText, isTauriDesktop } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

interface TextDetectorLike {
  detect: (src: CanvasImageSource) => Promise<Array<{ rawValue: string }>>;
}

export default function OcrStudio(): React.ReactElement {
  const [sourceName, setSourceName] = useState<string>('');
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [contrast, setContrast] = useState<number>(135);
  const [threshold, setThreshold] = useState<number>(0); // 0 = off, >0 = binarize
  const [grayscale, setGrayscale] = useState<boolean>(true);
  const [textOut, setTextOut] = useState<string>('');
  const [status, setStatus] = useState<string>('Drop an image scan or PDF page to preprocess and extract text locally.');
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

  const handleFile = async (file: File): Promise<void> => {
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
          setStatus(`Loaded PDF page 1 (${pages[0].text.length} embedded text chars extracted).`);
          return;
        }
      }
    } else {
      const el = await loadImageElement(file);
      setImgEl(el);
      setStatus(`Loaded ${file.name} (${el.naturalWidth}x${el.naturalHeight}). Ready for text detection.`);
    }
  };

  const runOcr = async (): Promise<void> => {
    if (!canvasRef.current) return;
    if (isTauriDesktop()) {
      const dataUrl = canvasRef.current.toDataURL('image/png');
      const res = await callApi('ocr_extract_bytes', { bytes_base64: dataUrl.split(',')[1] || '', language: 'eng' });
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
        setStatus(`Browser TextDetector extracted ${blocks.length} text block(s).`);
        return;
      } catch (err) {
        setStatus(err instanceof Error ? err.message : 'Browser TextDetector unavailable.');
      }
    }
    setStatus('Image preprocessed cleanly. Download enhanced PNG or run in Desktop build for full Tesseract multi-language OCR.');
  };

  return (
    <ToolWorkspace toolId="ocr">
      <StyledDropzone accept="image/*,.pdf" label="Drop scanned PNG, JPEG, WebP, or PDF page for local cleanup & OCR" onSelectFile={(f) => void handleFile(f)} />
      <div {...stylex.props(fossStyles.rowBetween)}>
        <span {...stylex.props(fossStyles.muted)} data-testid="ocr.status">{status}</span>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <label>
            <input type="checkbox" data-testid="ocr.grayscale" checked={grayscale} onChange={(e) => setGrayscale(e.target.checked)} /> Grayscale
          </label>
          <label>
            Contrast {contrast}%
            <input type="range" data-testid="ocr.contrast" min="80" max="240" value={contrast} onChange={(e) => setContrast(Number(e.target.value))} />
          </label>
          <label>
            Threshold {threshold || 'Off'}
            <input type="range" data-testid="ocr.threshold" min="0" max="220" step="10" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
          </label>
          <button type="button" disabled={!imgEl} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="ocr.run_btn" onClick={() => void runOcr()}>
            Extract Text
          </button>
          <button
            type="button"
            disabled={!imgEl}
            data-testid="ocr.dl_cleaned"
            {...stylex.props(fossStyles.btn)}
            onClick={() => {
              if (!canvasRef.current) return;
              const a = document.createElement('a');
              a.href = canvasRef.current.toDataURL('image/png');
              a.download = `${(sourceName || 'scan').replace(/\.[^.]+$/, '')}_cleaned.png`;
              a.click();
            }}
          >
            Download Cleaned PNG
          </button>
        </div>
      </div>

      <div {...stylex.props(fossStyles.twoColGrid)}>
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <strong>Preprocessed Scan Preview</strong>
          <canvas ref={canvasRef} className="dark-canvas-bg" />
        </div>
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowBetween)}>
            <strong>Recognized / Editable Text</strong>
            <button type="button" data-testid="ocr.dl_txt" disabled={!textOut} {...stylex.props(fossStyles.btn)} onClick={() => downloadText(textOut, 'ocr_output.txt')}>
              Export .txt
            </button>
          </div>
          <textarea value={textOut} onChange={(e) => setTextOut(e.target.value)} placeholder="Extracted text appears here..." {...stylex.props(fossStyles.codeArea)} aria-label="OCR text output" data-testid="ocr.output" />
        </div>
      </div>
    </ToolWorkspace>
  );
}
