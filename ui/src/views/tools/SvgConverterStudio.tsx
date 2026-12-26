import React, { useEffect, useState } from 'react';
import { NumericField } from '@dontkwo/astryx-ui';
import { FossIcon } from '../../components/FossIcon';
import { FileDropTemplate, SplitEditorTemplate, ToolPageTemplate } from '../../templates';
import { loadImageElement, vectorizeImageToSvg } from '../../lib/browser/mediaPlaylistPdfSvg';
import { downloadText } from '../../lib/fossBridge';

export default function SvgConverterStudio(): React.ReactElement {
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [origPreviewUrl, setOrigPreviewUrl] = useState<string>('');
  const [fileName, setFileName] = useState<string>('vector');
  const [autoTune, setAutoTune] = useState<boolean>(true);
  const [mode, setMode] = useState<'color' | 'monochrome'>('color');
  const [numColors, setNumColors] = useState<number>(8);
  const [minRegionPx, setMinRegionPx] = useState<number>(4);
  const [ignoreBg, setIgnoreBg] = useState<boolean>(false);
  const [svgOut, setSvgOut] = useState<string>('');
  const [paletteHex, setPaletteHex] = useState<string[]>([]);
  const [resolvedSummary, setResolvedSummary] = useState<string>('Auto-tune picks optimal colors & trace fidelity automatically.');

  useEffect(() => {
    if (!imgEl) return;
    const res = vectorizeImageToSvg(imgEl, {
      autoTune,
      mode,
      numColors,
      smoothness: 1.5,
      minRegionPx,
      ignoreBg,
    });
    setSvgOut(res.svg);
    setPaletteHex(res.paletteHex);
    setResolvedSummary(
      `Vectorized ${res.width}x${res.height} into ${res.paletteHex.length} pure vector color layer(s) (${(res.svg.length / 1024).toFixed(1)} KB SVG).`,
    );
  }, [imgEl, autoTune, mode, numColors, minRegionPx, ignoreBg]);

  const handleFiles = async (files: FileList): Promise<void> => {
    const file = files[0];
    if (!file) return;
    const el = await loadImageElement(file);
    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = el.naturalWidth;
    previewCanvas.height = el.naturalHeight;
    previewCanvas.getContext('2d')?.drawImage(el, 0, 0);
    setOrigPreviewUrl(previewCanvas.toDataURL('image/png'));
    setFileName(file.name.replace(/\.[^.]+$/, ''));
    setImgEl(el);
  };

  return (
    <ToolPageTemplate toolId="svg_converter">
      <div className="editor-pane-header toolbar-bar">
        <div className="topbar-left" style={{ flexWrap: 'wrap' }}>
          <label className="topbar-left" style={{ fontSize: '0.78rem' }}>
            <input type="checkbox" checked={autoTune} onChange={(e) => setAutoTune(e.target.checked)} data-testid="svg.autotune" />
            <span>Auto Settings</span>
          </label>
          <select data-testid="svg.mode_select" value={mode} onChange={(e) => setMode(e.target.value as 'color' | 'monochrome')} aria-label="Vector color mode" className="select select-sm">
            <option value="color">Multi-Color Palette</option>
            <option value="monochrome">Monochrome Silhouette</option>
          </select>
          <label className="topbar-left" style={{ fontSize: '0.78rem' }}>
            <input type="checkbox" data-testid="svg.ignore_bg_chk" checked={ignoreBg} onChange={(e) => setIgnoreBg(e.target.checked)} />
            <span>Remove Backdrop</span>
          </label>
        </div>

        <div className="topbar-right">
          <span className="tile-desc" data-testid="svg.status">{resolvedSummary}</span>
          <button type="button" disabled={!svgOut} className="btn btn-primary btn-sm" data-testid="svg.download_btn" onClick={() => downloadText(svgOut, `${fileName}.svg`, 'image/svg+xml')}>
            <FossIcon name="download" size={14} />
            <span>Download .svg</span>
          </button>
        </div>
      </div>

      <FileDropTemplate
        title={imgEl ? `${fileName} (${imgEl.naturalWidth}x${imgEl.naturalHeight})` : 'Drop PNG, JPEG, WebP, or GIF to auto-vectorize into crisp pure-path SVG'}
        compact={Boolean(imgEl)}
        accept="image/png,image/jpeg,image/webp,image/gif"
        buttonLabel="Open Image..."
        testId="svg.dropzone"
        onFiles={(fl) => void handleFiles(fl)}
      />

      <details className="svg-details-box">
        <summary className="svg-details-summary">Advanced Vector Tuning</summary>
        <div className="home-filters-row mt-10">
          <NumericField id="svg.colors" ariaLabel="Color Count" value={numColors} min={2} max={24} onChange={(v) => { setAutoTune(false); setNumColors(v); }} />
          <NumericField id="svg.min_region" ariaLabel="Min Feature Px" value={minRegionPx} min={1} max={40} onChange={(v) => { setAutoTune(false); setMinRegionPx(v); }} />
          <div className="topbar-left">
            {paletteHex.map((hex) => (
              <span key={hex} className="vector-swatch-chip" style={{ background: hex }} title={hex} />
            ))}
          </div>
        </div>
      </details>

      {svgOut ? (
        <SplitEditorTemplate
          leftLabel={`Original Raster (${imgEl?.naturalWidth}x${imgEl?.naturalHeight})`}
          rightLabel="Vectorized SVG Output"
          leftTestIdPrefix="svg.src"
          rightTestIdPrefix="svg.out"
          leftContent={origPreviewUrl ? <img src={origPreviewUrl} alt="Original raster" className="preview-media-box" /> : <span />}
          rightContent={
            <div className="white-paper-card text-center" data-testid="svg.preview">
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOut)}`}
                alt="Vectorized SVG output"
                className="preview-media-box"
              />
            </div>
          }
        />
      ) : null}
    </ToolPageTemplate>
  );
}
