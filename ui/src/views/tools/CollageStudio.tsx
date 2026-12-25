import React, { useEffect, useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import { ConfirmDialog, NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
import { loadImageElement } from '../../lib/browser/mediaPlaylistPdfSvg';
import { COLLAGE_CAPTION_FONT } from '../../lib/tokens.stylex';
import { DEFAULT_TOOL_COLORS } from '../../lib/catalog';
import { fossStyles } from '../../styles';

interface CollageLayer {
  id: string;
  name: string;
  img: HTMLImageElement;
  rotateDeg: number;
}

export default function CollageStudio(): React.ReactElement {
  const [layers, setLayers] = useState<CollageLayer[]>([]);
  const [undoLayers, setUndoLayers] = useState<CollageLayer[] | null>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [columns, setColumns] = useState<number>(2);
  const [canvasWidth, setCanvasWidth] = useState<number>(1200);
  const [gapPx, setGapPx] = useState<number>(16);
  const [radiusPx, setRadiusPx] = useState<number>(12);
  const [bgColor, setBgColor] = useState<string>(DEFAULT_TOOL_COLORS.slateText);
  const [transparentBg, setTransparentBg] = useState<boolean>(false);
  const [caption, setCaption] = useState<string>('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const addLayerFile = async (file: File): Promise<void> => {
    const img = await loadImageElement(file);
    setLayers((prev) => [...prev, { id: `${Date.now()}-${Math.random()}`, name: file.name, img, rotateDeg: 0 }]);
  };

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || layers.length === 0) return;
    const cols = Math.max(1, Math.min(5, columns));
    const rows = Math.ceil(layers.length / cols);
    const cellW = Math.floor((canvasWidth - gapPx * (cols + 1)) / cols);
    const cellH = Math.floor(cellW * 0.78);
    const captionH = caption.trim() ? 48 : 0;
    c.width = canvasWidth;
    c.height = rows * cellH + (rows + 1) * gapPx + captionH;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, c.width, c.height);
    if (!transparentBg) {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, c.width, c.height);
    }

    layers.forEach((layer, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = gapPx + col * (cellW + gapPx);
      const y = gapPx + row * (cellH + gapPx);

      ctx.save();
      if (radiusPx > 0) {
        ctx.beginPath();
        ctx.roundRect(x, y, cellW, cellH, radiusPx);
        ctx.clip();
      }
      ctx.translate(x + cellW / 2, y + cellH / 2);
      ctx.rotate((layer.rotateDeg * Math.PI) / 180);
      const scale = Math.max(cellW / layer.img.naturalWidth, cellH / layer.img.naturalHeight);
      const dw = layer.img.naturalWidth * scale;
      const dh = layer.img.naturalHeight * scale;
      ctx.drawImage(layer.img, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    });

    if (caption.trim()) {
      ctx.fillStyle = transparentBg ? DEFAULT_TOOL_COLORS.whitePaper : DEFAULT_TOOL_COLORS.whitePaper;
      ctx.font = COLLAGE_CAPTION_FONT;
      ctx.textAlign = 'center';
      ctx.fillText(caption.trim(), c.width / 2, c.height - 16);
    }
  }, [layers, columns, canvasWidth, gapPx, radiusPx, bgColor, transparentBg, caption]);

  const moveLayer = (idx: number, dir: -1 | 1): void => {
    const next = idx + dir;
    if (next < 0 || next >= layers.length) return;
    setLayers((prev) => {
      const copy = [...prev];
      [copy[idx], copy[next]] = [copy[next], copy[idx]];
      return copy;
    });
  };

  const exportCollage = (mime: 'image/png' | 'image/jpeg' | 'image/webp'): void => {
    if (!canvasRef.current) return;
    const ext = mime.split('/')[1];
    const a = document.createElement('a');
    a.href = canvasRef.current.toDataURL(mime, 0.94);
    a.download = `collage.${ext}`;
    a.click();
  };

  return (
    <ToolWorkspace toolId="collage">
      <StyledDropzone accept="image/*" label="Add images to stack into the grid & layered collage canvas" onSelectFile={(f) => void addLayerFile(f)} />

      <div {...stylex.props(fossStyles.surfaceCard)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <NumericField id="collage.cols" ariaLabel="Columns" value={columns} min={1} max={5} onChange={setColumns} />
          <NumericField id="collage.width" ariaLabel="Canvas Width" value={canvasWidth} min={400} max={3840} step={100} onChange={setCanvasWidth} />
          <NumericField id="collage.gap" ariaLabel="Gap px" value={gapPx} min={0} max={80} onChange={setGapPx} />
          <NumericField id="collage.radius" ariaLabel="Corner Radius px" value={radiusPx} min={0} max={64} onChange={setRadiusPx} />
          <input type="color" data-testid="collage.bg_color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} aria-label="Background color" />
          <label>
            <input type="checkbox" data-testid="collage.transparent_bg" checked={transparentBg} onChange={(e) => setTransparentBg(e.target.checked)} /> Transparent BG
          </label>
          <input type="text" data-testid="collage.caption" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Footer caption..." aria-label="Caption text" {...stylex.props(fossStyles.input)} />
        </div>
        <div {...stylex.props(fossStyles.rowWrap)}>
          <button type="button" disabled={layers.length === 0} {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="collage.export_png" onClick={() => exportCollage('image/png')}>Export PNG</button>
          <button type="button" disabled={layers.length === 0} {...stylex.props(fossStyles.btn)} data-testid="collage.export_webp" onClick={() => exportCollage('image/webp')}>Export WebP</button>
          <button type="button" disabled={layers.length === 0} {...stylex.props(fossStyles.btn)} data-testid="collage.clear_btn" onClick={() => setConfirmClear(true)}>Clear All</button>
          {undoLayers ? <button type="button" {...stylex.props(fossStyles.btn)} data-testid="collage.undo_btn" onClick={() => { setLayers(undoLayers); setUndoLayers(null); }}>Undo Restore</button> : null}
        </div>
      </div>

      {layers.length > 0 ? (
        <div {...stylex.props(fossStyles.twoColGrid)}>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <strong>Layers ({layers.length})</strong>
            {layers.map((l, idx) => (
              <div key={l.id} {...stylex.props(fossStyles.rowBetween)}>
                <span>{idx + 1}. {l.name}</span>
                <div {...stylex.props(fossStyles.rowWrap)}>
                  <button type="button" data-testid={`collage.layer_up_${idx}`} {...stylex.props(fossStyles.btn)} onClick={() => moveLayer(idx, -1)}>Up</button>
                  <button type="button" data-testid={`collage.layer_down_${idx}`} {...stylex.props(fossStyles.btn)} onClick={() => moveLayer(idx, 1)}>Down</button>
                  <button type="button" data-testid={`collage.layer_rotate_${idx}`} {...stylex.props(fossStyles.btn)} onClick={() => setLayers((prev) => prev.map((x, k) => (k === idx ? { ...x, rotateDeg: (x.rotateDeg + 90) % 360 } : x)))}>90 deg</button>
                  <button
                    type="button"
                    data-testid={`collage.layer_remove_${idx}`}
                    {...stylex.props(fossStyles.btn)}
                    onClick={() => {
                      setUndoLayers(layers);
                      setLayers((prev) => prev.filter((_, k) => k !== idx));
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div {...stylex.props(fossStyles.surfaceCard)}>
            <canvas ref={canvasRef} className="canvas-full-box" />
          </div>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirmClear}
        title="Clear Collage Layers"
        message={`Remove all ${layers.length} layer(s) from the collage canvas?`}
        confirmLabel="Clear All"
        onConfirm={() => {
          setUndoLayers(layers);
          setLayers([]);
          setConfirmClear(false);
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </ToolWorkspace>
  );
}
