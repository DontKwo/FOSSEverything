import React, { useEffect, useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { loadImageElement } from '../../lib/browser/mediaPlaylistPdfSvg';
import { DEFAULT_PALETTE_COLORS, DEFAULT_TOOL_COLORS } from '../../lib/catalog';
import { callApi, downloadText } from '../../lib/fossBridge';
import { fossStyles } from '../../styles';

function wcagContrast(fgHex: string, bgHex: string): number {
  const lum = (hex: string): number => {
    const c = hex.replace('#', '');
    const rgb = [0, 2, 4].map((i) => {
      const s = parseInt(c.slice(i, i + 2) || '00', 16) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    const lumR = 0.2126 * rgb[0];
    const lumG = 0.7152 * rgb[1];
    const lumB = 0.0722 * rgb[2];
    return lumR + lumG + lumB;
  };
  const l1 = lum(fgHex);
  const l2 = lum(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function rgbToHexStr(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

export default function PaletteStudio(): React.ReactElement {
  const [fg, setFg] = useState<string>(DEFAULT_PALETTE_COLORS.foreground);
  const [bg, setBg] = useState<string>(DEFAULT_PALETTE_COLORS.background);
  const [kCount, setKCount] = useState<number>(6);
  const [swatches, setSwatches] = useState<string[]>([
    DEFAULT_TOOL_COLORS.accentBlue,
    DEFAULT_TOOL_COLORS.successGreen,
    DEFAULT_TOOL_COLORS.amberGold,
    DEFAULT_TOOL_COLORS.crimsonRed,
    DEFAULT_TOOL_COLORS.violetPurple,
    DEFAULT_TOOL_COLORS.cyanTeal,
  ]);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [pickedHex, setPickedHex] = useState<string>('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ratio = wcagContrast(fg, bg);

  const extractSwatches = (img: HTMLImageElement, k: number): string[] => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(img, 0, 0, 64, 64);
    const d = ctx.getImageData(0, 0, 64, 64).data;
    const buckets = new Map<string, { r: number; g: number; b: number; n: number }>();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 60) continue;
      const qr = d[i] >> 5;
      const qg = d[i + 1] >> 5;
      const qb = d[i + 2] >> 5;
      const key = `${qr},${qg},${qb}`;
      const cur = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
      cur.r += d[i]; cur.g += d[i + 1]; cur.b += d[i + 2]; cur.n += 1;
      buckets.set(key, cur);
    }
    return Array.from(buckets.values())
      .sort((a, b) => b.n - a.n)
      .slice(0, k)
      .map((b) => rgbToHexStr(b.r / b.n, b.g / b.n, b.b / b.n));
  };

  useEffect(() => {
    if (!imgEl || !canvasRef.current) return;
    const c = canvasRef.current;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    c.width = 640;
    c.height = 360;
    ctx.clearRect(0, 0, c.width, c.height);
    const baseScale = Math.min(c.width / imgEl.naturalWidth, c.height / imgEl.naturalHeight);
    const s = baseScale * zoom;
    const dw = imgEl.naturalWidth * s;
    const dh = imgEl.naturalHeight * s;
    ctx.drawImage(imgEl, (c.width - dw) / 2 + pan.x, (c.height - dh) / 2 + pan.y, dw, dh);
  }, [imgEl, zoom, pan]);

  const onPickPixel = (ev: React.MouseEvent<HTMLCanvasElement>): void => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const rect = c.getBoundingClientRect();
    const x = Math.floor(((ev.clientX - rect.left) / rect.width) * c.width);
    const y = Math.floor(((ev.clientY - rect.top) / rect.height) * c.height);
    const p = ctx.getImageData(x, y, 1, 1).data;
    if (p[3] > 0) {
      const hex = rgbToHexStr(p[0], p[1], p[2]);
      setPickedHex(hex);
      setFg(hex);
    }
  };

  const cssVars = swatches.map((s, i) => `  --swatch-${i + 1}: ${s};`).join('\n');

  return (
    <ToolWorkspace toolId="palette">
      <div {...stylex.props(fossStyles.surfaceCard)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <input type="color" value={fg} aria-label="Foreground color" onChange={(e) => setFg(e.target.value)} data-testid="palette.fg_input" />
          <input type="color" value={bg} aria-label="Background color" onChange={(e) => setBg(e.target.value)} data-testid="palette.bg_input" />
          <span {...stylex.props(fossStyles.badge)} data-testid="palette.contrast_result">
            WCAG Ratio: {ratio.toFixed(2)}:1 | AA {ratio >= 4.5 ? 'Pass' : 'Fail'} | AAA {ratio >= 7 ? 'Pass' : 'Fail'}
          </span>
          <NumericField id="palette.k" ariaLabel="Swatches count" value={kCount} min={3} max={12} onChange={(k) => { setKCount(k); if (imgEl) setSwatches(extractSwatches(imgEl, k)); }} />
          <button type="button" data-testid="palette.export_css" {...stylex.props(fossStyles.btn)} onClick={() => downloadText(`:root {\n${cssVars}\n}`, 'palette.css', 'text/css')}>
            Export CSS
          </button>
          <button type="button" data-testid="palette.export_json" {...stylex.props(fossStyles.btn)} onClick={() => downloadText(JSON.stringify(swatches, null, 2), 'palette.json', 'application/json')}>
            Export JSON
          </button>
        </div>
      </div>

      <StyledDropzone
        accept="image/*"
        label="Drop PNG or JPEG to extract dominant palette swatches & sample zoomed pixels with Eyedropper"
        onSelectFile={async (file) => {
          const el = await loadImageElement(file);
          setImgEl(el);
          setZoom(1);
          setPan({ x: 0, y: 0 });
          setSwatches(extractSwatches(el, kCount));
        }}
      />

      {imgEl ? (
        <div {...stylex.props(fossStyles.surfaceCard)} data-testid="palette.zoom_panel">
          <div {...stylex.props(fossStyles.rowBetween)}>
            <div {...stylex.props(fossStyles.rowWrap)}>
              <button type="button" {...stylex.props(fossStyles.btn)} data-testid="palette.zoom_out" onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}>-</button>
              <button type="button" {...stylex.props(fossStyles.btn)} data-testid="palette.zoom_in" onClick={() => setZoom((z) => Math.min(8, Number((z + 0.25).toFixed(2))))}>+</button>
              <button type="button" {...stylex.props(fossStyles.btn)} data-testid="palette.zoom_100" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Fit / 100%</button>
              <span {...stylex.props(fossStyles.badge)}>Zoom: {Math.round(zoom * 100)}%</span>
            </div>
            {pickedHex ? (
              <button type="button" data-testid="palette.copy_picked" {...stylex.props(fossStyles.btn)} onClick={() => void callApi('copy_to_clipboard', { text: pickedHex })}>
                Sampled Pixel: {pickedHex} (Copy)
              </button>
            ) : (
              <span {...stylex.props(fossStyles.muted)}>Click image to sample exact pixel; scroll wheel to zoom.</span>
            )}
          </div>
          <canvas
            ref={canvasRef}
            className="dark-canvas-bg crosshair-cursor"
            onClick={onPickPixel}
            onWheel={(ev) => {
              ev.preventDefault();
              setZoom((z) => Math.max(0.5, Math.min(8, z + (ev.deltaY < 0 ? 0.25 : -0.25))));
            }}
          />
        </div>
      ) : null}

      <div {...stylex.props(fossStyles.rowWrap)} data-testid="palette.swatches">
        {swatches.map((hex, i) => (
          <div key={`${hex}-${i}`} {...stylex.props(fossStyles.surfaceCard, fossStyles.swatchCard)}>
            <div style={{ background: hex }} {...stylex.props(fossStyles.swatchBox)} />
            <div {...stylex.props(fossStyles.rowBetween)}>
              <span {...stylex.props(fossStyles.mono)}>{hex.toUpperCase()}</span>
              <button type="button" data-testid={`palette.copy_${i}`} {...stylex.props(fossStyles.btn)} onClick={() => { setFg(hex); void callApi('copy_to_clipboard', { text: hex }); }}>
                Copy
              </button>
            </div>
          </div>
        ))}
      </div>
    </ToolWorkspace>
  );
}
