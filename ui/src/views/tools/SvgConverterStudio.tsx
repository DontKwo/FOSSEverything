import React, { useEffect, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { loadImageElement, vectorizeImageToSvg } from '../../lib/browser/mediaPlaylistPdfSvg';
import { downloadText } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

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
  const [resolvedSummary, setResolvedSummary] = useState<string>('Auto-tune chooses optimal palette & edge cleanup automatically.');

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

  return (
    <ToolWorkspace toolId="svg_converter">
      <StyledDropzone
        accept="image/png,image/jpeg,image/webp,image/gif"
        label="Drop raster logo, icon, or illustration to auto-vectorize into crisp pure-path SVG"
        onSelectFile={async (file) => {
          const el = await loadImageElement(file);
          const previewCanvas = document.createElement('canvas');
          previewCanvas.width = el.naturalWidth;
          previewCanvas.height = el.naturalHeight;
          previewCanvas.getContext('2d')?.drawImage(el, 0, 0);
          setOrigPreviewUrl(previewCanvas.toDataURL('image/png'));
          setFileName(file.name.replace(/\.[^.]+$/, ''));
          setImgEl(el);
        }}
      />

      <div {...stylex.props(fossStyles.rowBetween)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <label>
            <input type="checkbox" checked={autoTune} onChange={(e) => setAutoTune(e.target.checked)} data-testid="svg.autotune" /> Auto Settings (Recommended)
          </label>
          <select data-testid="svg.mode_select" value={mode} onChange={(e) => setMode(e.target.value as 'color' | 'monochrome')} aria-label="Vector color mode" {...stylex.props(fossStyles.input)}>
            <option value="color">Multi-Color Palette</option>
            <option value="monochrome">Monochrome Silhouette</option>
          </select>
          <label>
            <input type="checkbox" data-testid="svg.ignore_bg_chk" checked={ignoreBg} onChange={(e) => setIgnoreBg(e.target.checked)} /> Remove Backdrop
          </label>
        </div>
        <button type="button" disabled={!svgOut} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="svg.download_btn" onClick={() => downloadText(svgOut, `${fileName}.svg`, 'image/svg+xml')}>
          Download Clean .svg
        </button>
      </div>

      <details className="svg-details-box">
        <summary className="svg-details-summary">Fine-tune Vector Settings</summary>
        <div {...stylex.props(fossStyles.rowWrap)} className="mt-10">
          <NumericField id="svg.colors" ariaLabel="Color Count" value={numColors} min={2} max={24} onChange={(v) => { setAutoTune(false); setNumColors(v); }} />
          <NumericField id="svg.min_region" ariaLabel="Min Feature Px" value={minRegionPx} min={1} max={40} onChange={(v) => { setAutoTune(false); setMinRegionPx(v); }} />
        </div>
      </details>

      <div {...stylex.props(fossStyles.rowBetween)}>
        <span {...stylex.props(fossStyles.muted)} data-testid="svg.status">{resolvedSummary}</span>
        <div {...stylex.props(fossStyles.rowWrap)}>
          {paletteHex.map((hex) => (
            <span key={hex} className="vector-swatch-chip" style={{ background: hex }} title={hex} />
          ))}
        </div>
      </div>

      {svgOut ? (
        <div {...stylex.props(fossStyles.twoColGrid)}>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <strong>Original Raster ({imgEl?.naturalWidth}x{imgEl?.naturalHeight})</strong>
            {origPreviewUrl ? <img src={origPreviewUrl} alt="Original raster" className="preview-media-box" /> : null}
          </div>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <strong>Vectorized SVG Output</strong>
            <div className="white-paper-card text-center" data-testid="svg.preview">
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOut)}`}
                alt="Vectorized SVG output"
                className="preview-media-box"
              />
            </div>
          </div>
        </div>
      ) : null}
    </ToolWorkspace>
  );
}
