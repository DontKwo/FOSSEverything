import React, { useEffect, useRef, useState } from 'react';
import { NumericField } from '@dontkwo/astryx-ui';
import { FileDropTemplate, ToolPageTemplate, type TemplateTab } from '../../templates';
import { canvasToAsciiArt, loadImageElement, renderAdjustedImageToCanvas, type ImageAdjustments } from '../../lib/browser/mediaPlaylistPdfSvg';
import { DEFAULT_TOOL_COLORS } from '../../lib/catalog';
import { callApi, isTauriDesktop } from '../../lib/fossBridge';

const TABS: readonly TemplateTab[] = [
  { id: 'transform', label: 'Transform & Adjust' },
  { id: 'background', label: 'Background Cutout' },
  { id: 'creative', label: 'Filters & ASCII' },
];

export default function ImagesStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('transform');
  const [fileName, setFileName] = useState<string>('image.png');
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [lockAspect, setLockAspect] = useState<boolean>(true);
  const [exportFmt, setExportFmt] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [quality, setQuality] = useState<number>(92);
  const [asciiArt, setAsciiArt] = useState<string>('');
  const [status, setStatus] = useState<string>('Ready');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [adj, setAdj] = useState<ImageAdjustments>({
    width: 800,
    height: 600,
    rotateDeg: 0,
    flipH: false,
    flipV: false,
    brightness: 100,
    contrast: 100,
    saturate: 100,
    grayscale: false,
    sepia: false,
    invert: false,
    blurPx: 0,
    watermarkText: '',
    chromaEnabled: false,
    chromaColor: DEFAULT_TOOL_COLORS.whitePaper,
    chromaTolerance: 42,
    cropX: 0,
    cropY: 0,
    cropW: 100,
    cropH: 100,
  });

  useEffect(() => {
    if (imgEl && canvasRef.current) {
      renderAdjustedImageToCanvas(imgEl, adj, canvasRef.current);
    }
  }, [imgEl, adj]);

  const onSelectFiles = async (files: FileList): Promise<void> => {
    const file = files[0];
    if (!file) return;
    try {
      const el = await loadImageElement(file);
      setFileName(file.name);
      setImgEl(el);
      setAdj((prev) => ({
        ...prev,
        width: el.naturalWidth,
        height: el.naturalHeight,
        rotateDeg: 0,
        cropX: 0,
        cropY: 0,
        cropW: 100,
        cropH: 100,
      }));
      setStatus(`Loaded ${file.name} (${el.naturalWidth} x ${el.naturalHeight} px).`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not decode image.');
    }
  };

  const setWidth = (w: number): void => {
    const cleanW = Math.max(1, Math.round(w));
    setAdj((prev) => {
      if (lockAspect && imgEl && imgEl.naturalWidth > 0) {
        return { ...prev, width: cleanW, height: Math.max(1, Math.round((cleanW * imgEl.naturalHeight) / imgEl.naturalWidth)) };
      }
      return { ...prev, width: cleanW };
    });
  };

  const exportImage = (): void => {
    if (!canvasRef.current) return;
    const ext = exportFmt === 'image/png' ? 'png' : exportFmt === 'image/webp' ? 'webp' : 'jpg';
    const base = fileName.replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = canvasRef.current.toDataURL(exportFmt, quality / 100);
    a.download = `${base}_edited.${ext}`;
    a.click();
    setStatus(`Exported ${base}_edited.${ext} (${canvasRef.current.width}x${canvasRef.current.height}).`);
  };

  return (
    <ToolPageTemplate toolId="images" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      <div className="editor-pane-header toolbar-bar">
        <span className="tile-desc" data-testid="images-tf-status">{status}</span>
        <div className="topbar-right">
          <select data-testid="images.export_format" value={exportFmt} onChange={(e) => setExportFmt(e.target.value as 'image/png' | 'image/jpeg' | 'image/webp')} aria-label="Export format" className="select select-sm">
            <option value="image/png">PNG (Lossless)</option>
            <option value="image/jpeg">JPEG</option>
            <option value="image/webp">WebP</option>
          </select>
          <NumericField id="images.quality" ariaLabel="Quality" value={quality} min={10} max={100} onChange={setQuality} />
          <button type="button" disabled={!imgEl} className="btn btn-primary btn-sm" data-testid="images.resize_btn" onClick={exportImage}>
            Save Edited Image
          </button>
        </div>
      </div>

      <FileDropTemplate
        title={imgEl ? `${fileName} (${adj.width}x${adj.height})` : 'Drop PNG, JPEG, WebP, GIF, or SVG to edit locally on Canvas'}
        compact={Boolean(imgEl)}
        accept="image/*"
        testId="images.dropzone"
        onFiles={(fl) => void onSelectFiles(fl)}
      />

      {tab === 'transform' ? (
        <div className="editor-pane">
          <div className="home-filters-row">
            <NumericField id="images.w" ariaLabel="Width px" value={adj.width} min={1} max={16000} testId="images-resize-width" onChange={setWidth} />
            <NumericField id="images.h" ariaLabel="Height px" value={adj.height} min={1} max={16000} testId="images-resize-height" onChange={(h) => setAdj((p) => ({ ...p, height: Math.max(1, Math.round(h)) }))} />
            <label className="topbar-left" style={{ fontSize: '0.78rem' }}>
              <input type="checkbox" checked={lockAspect} onChange={(e) => setLockAspect(e.target.checked)} data-testid="images.resize_lock_aspect" /> Lock aspect
            </label>
            <button type="button" data-testid="images.rotate_90" className="btn btn-sm" onClick={() => setAdj((p) => ({ ...p, rotateDeg: (p.rotateDeg + 90) % 360 }))}>Rotate 90 deg</button>
            <button type="button" data-testid="images.flip_h" className="btn btn-sm" onClick={() => setAdj((p) => ({ ...p, flipH: !p.flipH }))}>Flip H</button>
            <button type="button" data-testid="images.flip_v" className="btn btn-sm" onClick={() => setAdj((p) => ({ ...p, flipV: !p.flipV }))}>Flip V</button>
          </div>
          <div className="home-filters-row">
            <label>Brightness {adj.brightness}% <input data-testid="images.brightness" type="range" min="20" max="200" value={adj.brightness} onChange={(e) => setAdj((p) => ({ ...p, brightness: Number(e.target.value) }))} /></label>
            <label>Contrast {adj.contrast}% <input data-testid="images.contrast" type="range" min="20" max="200" value={adj.contrast} onChange={(e) => setAdj((p) => ({ ...p, contrast: Number(e.target.value) }))} /></label>
            <label>Saturation {adj.saturate}% <input data-testid="images.saturate" type="range" min="0" max="250" value={adj.saturate} onChange={(e) => setAdj((p) => ({ ...p, saturate: Number(e.target.value) }))} /></label>
            <label>Blur {adj.blurPx}px <input data-testid="images.blur" type="range" min="0" max="16" value={adj.blurPx} onChange={(e) => setAdj((p) => ({ ...p, blurPx: Number(e.target.value) }))} /></label>
          </div>
        </div>
      ) : null}

      {tab === 'background' ? (
        <div className="editor-pane">
          <div className="home-filters-row">
            <label>
              <input type="checkbox" checked={adj.chromaEnabled} onChange={(e) => setAdj((p) => ({ ...p, chromaEnabled: e.target.checked }))} data-testid="images.chroma_toggle" /> Remove Backdrop Color (Transparent PNG)
            </label>
            <input type="color" data-testid="images.chroma_color" value={adj.chromaColor} onChange={(e) => setAdj((p) => ({ ...p, chromaColor: e.target.value }))} aria-label="Key backdrop color" />
            <label>Tolerance {adj.chromaTolerance} <input data-testid="images.chroma_tol" type="range" min="5" max="140" value={adj.chromaTolerance} onChange={(e) => setAdj((p) => ({ ...p, chromaTolerance: Number(e.target.value) }))} /></label>
            {isTauriDesktop() ? (
              <button type="button" className="btn btn-sm" data-testid="images.models_btn" onClick={() => void callApi('images_models_status', {})}>
                Desktop AI Cutout Models
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === 'creative' ? (
        <div className="editor-pane">
          <div className="home-filters-row">
            <label><input type="checkbox" data-testid="images.grayscale" checked={adj.grayscale} onChange={(e) => setAdj((p) => ({ ...p, grayscale: e.target.checked }))} /> Grayscale</label>
            <label><input type="checkbox" data-testid="images.sepia" checked={adj.sepia} onChange={(e) => setAdj((p) => ({ ...p, sepia: e.target.checked }))} /> Sepia</label>
            <label><input type="checkbox" data-testid="images.invert" checked={adj.invert} onChange={(e) => setAdj((p) => ({ ...p, invert: e.target.checked }))} /> Invert</label>
            <input type="text" data-testid="images.watermark" value={adj.watermarkText} onChange={(e) => setAdj((p) => ({ ...p, watermarkText: e.target.value }))} placeholder="Watermark text..." aria-label="Watermark text" className="input input-sm" />
            <button type="button" disabled={!imgEl} className="btn btn-sm" data-testid="images.ascii_btn" onClick={() => imgEl && setAsciiArt(canvasToAsciiArt(imgEl, 86))}>
              Generate ASCII Art
            </button>
          </div>
          {asciiArt ? <textarea readOnly data-testid="images.ascii_output" value={asciiArt} className="foss-textarea" aria-label="ASCII Art Output" /> : null}
        </div>
      ) : null}

      {imgEl ? (
        <div className="editor-pane">
          <canvas ref={canvasRef} className="checker-canvas-bg" />
        </div>
      ) : null}
    </ToolPageTemplate>
  );
}
