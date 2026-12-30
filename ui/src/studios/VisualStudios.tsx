import React, { useEffect, useRef, useState } from 'react';
import { ConfirmDialog, LabeledField, MoreOptionsMenu, StyledFilePicker, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { ThreeViewport } from '../components/ThreeViewport';
import { ActionGlyph } from '../components/ToolIcons';
import { callApi, copyTextSafe, deriveOutputName, downloadBase64File, downloadTextFile, fileToBase64 } from '../lib/bridge';
import { THEME_PRESETS } from '../lib/themes';

export function ImageStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [b64, setB64] = useState<string>('');
  const [undoStack, setUndoStack] = useState<Array<{ b64: string; width: number; height: number }>>([]);
  const [width, setWidth] = useState<number>(640);
  const [height, setHeight] = useState<number>(480);
  const [cropX, setCropX] = useState<number>(0);
  const [cropY, setCropY] = useState<number>(0);
  const [cropW, setCropW] = useState<number>(320);
  const [cropH, setCropH] = useState<number>(240);
  const [lockAspect, setLockAspect] = useState<boolean>(true);
  const [aspectRatio, setAspectRatio] = useState<number>(4 / 3);
  const [brightness, setBrightness] = useState<number>(0);
  const [contrast, setContrast] = useState<number>(0);
  const [quality, setQuality] = useState<number>(85);
  const [exportFmt, setExportFmt] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [asciiOut, setAsciiOut] = useState<string>('');
  const [confirmCutout, setConfirmCutout] = useState<boolean>(false);

  const loadSampleImage = async (): Promise<void> => {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 240, 160);
      grad.addColorStop(0, THEME_PRESETS[1].tokens.accent);
      grad.addColorStop(1, THEME_PRESETS[0].tokens.success);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 240, 160);
      ctx.fillStyle = THEME_PRESETS[1].tokens.surface;
      ctx.fillRect(48, 36, 144, 88);
    }
    const raw = canvas.toDataURL('image/png').split(',')[1] || '';
    setFileName('sample_frame.png');
    setB64(raw);
    setUndoStack([]);
    setWidth(240);
    setHeight(160);
    setCropW(180);
    setCropH(120);
    setAspectRatio(1.5);
    onStatus('Loaded sample 240x160 image');
  };

  const pickFile = async (files: File[]): Promise<void> => {
    const file = files[0];
    if (!file) return;
    setFileName(file.name);
    const data = await fileToBase64(file);
    const info = await callApi('images_load_data', { bytes_b64: data });
    setB64(typeof info.bytes_b64 === 'string' ? info.bytes_b64 : data);
    setUndoStack([]);
    if (typeof info.width === 'number' && typeof info.height === 'number') {
      setWidth(info.width);
      setHeight(info.height);
      setCropW(info.width);
      setCropH(info.height);
      setAspectRatio(info.width / Math.max(1, info.height));
    }
    onStatus(`Loaded ${file.name}`);
  };

  const runOp = async (method: string, params: Record<string, unknown>, label: string): Promise<void> => {
    if (!b64) {
      onStatus('Load or generate an image first.', true);
      return;
    }
    const res = await callApi(method, { bytes_b64: b64, ...params });
    if (!res.ok) {
      onStatus(String(res.error || `${label} failed`), true);
      return;
    }
    if (typeof res.ascii === 'string') {
      setAsciiOut(res.ascii);
    } else if (typeof res.bytes_b64 === 'string') {
      setUndoStack((prev) => [...prev.slice(-9), { b64, width, height }]);
      setB64(res.bytes_b64);
      const nextW = typeof res.width === 'number' ? res.width : width;
      const nextH = typeof res.height === 'number' ? res.height : height;
      setWidth(nextW);
      setHeight(nextH);
      setCropW(nextW);
      setCropH(nextH);
      setAspectRatio(nextW / Math.max(1, nextH));
    }
    onStatus(`${label} applied`);
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
        <span style={{ color: 'var(--ui-muted)', fontSize: '0.88rem' }}>
          {b64 ? `${width} x ${height} px (${undoStack.length} undo steps)` : 'Stage PNG, JPEG, WebP, BMP, or GIF locally'}
        </span>
        <div className="foss-row-wrap">
          {undoStack.length > 0 ? (
            <button type="button" data-testid="images.undo_btn" onClick={() => {
              const prev = undoStack[undoStack.length - 1];
              setUndoStack((s) => s.slice(0, -1));
              setB64(prev.b64);
              setWidth(prev.width);
              setHeight(prev.height);
              setAspectRatio(prev.width / Math.max(1, prev.height));
              onStatus('Reverted last image edit');
            }}>Undo</button>
          ) : null}
          <button type="button" data-testid="images.sample_btn" onClick={() => void loadSampleImage()}>
            <ActionGlyph name="sample" size={14} /><span>Load Sample</span>
          </button>
        </div>
      </div>

      <StyledFilePicker accept="image/*" label="Drop PNG, JPEG, WebP, BMP, or GIF image" fileName={fileName} onSelectFiles={(files) => void pickFile(files)} />

      <div className={b64 ? 'foss-split-grid' : 'foss-col-stack'} style={{ alignItems: 'start' }}>
        <div className="foss-col-stack">
          <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
            <LabeledField label="Width (px)">
              <WheelSafeNumberInput
                ariaLabel="Width px"
                value={width}
                min={1}
                max={8192}
                step={1}
                onChange={(nextW) => {
                  setWidth(nextW);
                  if (lockAspect && nextW > 0) setHeight(Math.max(1, Math.round(nextW / aspectRatio)));
                }}
              />
            </LabeledField>
            <LabeledField label="Height (px)">
              <WheelSafeNumberInput
                ariaLabel="Height px"
                value={height}
                min={1}
                max={8192}
                step={1}
                onChange={(nextH) => {
                  setHeight(nextH);
                  if (lockAspect && nextH > 0) setWidth(Math.max(1, Math.round(nextH * aspectRatio)));
                }}
              />
            </LabeledField>
            <label className="foss-row-wrap" style={{ minHeight: 'var(--ctl-min)' }}>
              <input type="checkbox" data-testid="images.lock_aspect" checked={lockAspect} onChange={(ev) => setLockAspect(ev.target.checked)} />
              <span>Lock aspect</span>
            </label>
          </div>

          <div className="foss-row-wrap">
            <button type="button" data-testid="images.resize_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void runOp('images_resize', { width, height }, 'Resize')}>Resize</button>
            <button type="button" data-testid="images.rotate_btn" onClick={() => void runOp('images_rotate', { degrees: 90 }, 'Rotate 90')}>Rotate 90</button>
            <button type="button" data-testid="images.flip_btn" onClick={() => void runOp('images_flip', { direction: 'horizontal' }, 'Flip H')}>Flip H</button>
            <button type="button" data-testid="images.enhance_btn" onClick={() => void runOp('images_auto_enhance', {}, 'Auto Enhance')}>Auto Enhance</button>
            {b64 ? (
              <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
                <LabeledField label="Export Format">
                  <select aria-label="Export image format" data-testid="images.export_fmt" value={exportFmt} onChange={(ev) => setExportFmt(ev.target.value as 'png' | 'jpeg' | 'webp')}>
                    <option value="png">PNG</option>
                    <option value="jpeg">JPEG</option>
                    <option value="webp">WebP</option>
                  </select>
                </LabeledField>
                <button
                  type="button"
                  data-testid="images.export_btn"
                  onClick={async () => {
                    const conv = await callApi('images_compress', { bytes_b64: b64, format: exportFmt, quality });
                    if (conv.ok && typeof conv.bytes_b64 === 'string') {
                      downloadBase64File(deriveOutputName(fileName, 'edited', exportFmt), conv.bytes_b64);
                      onStatus(`Exported ${exportFmt.toUpperCase()}`);
                    } else {
                      onStatus(String(conv.error || 'Image export failed'), true);
                    }
                  }}
                >
                  Export {exportFmt.toUpperCase()}
                </button>
              </div>
            ) : null}
          </div>

          <MoreOptionsMenu label="More options">
            <div className="foss-col-stack">
              <div className="foss-panel-section">
                <span className="foss-section-title">Crop Region</span>
                <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
                  <LabeledField label="Crop X"><WheelSafeNumberInput ariaLabel="Crop X" value={cropX} min={0} onChange={setCropX} /></LabeledField>
                  <LabeledField label="Crop Y"><WheelSafeNumberInput ariaLabel="Crop Y" value={cropY} min={0} onChange={setCropY} /></LabeledField>
                  <LabeledField label="Crop W"><WheelSafeNumberInput ariaLabel="Crop W" value={cropW} min={1} onChange={setCropW} /></LabeledField>
                  <LabeledField label="Crop H"><WheelSafeNumberInput ariaLabel="Crop H" value={cropH} min={1} onChange={setCropH} /></LabeledField>
                  <button type="button" data-testid="images.crop_btn" onClick={() => void runOp('images_crop', { x: cropX, y: cropY, width: cropW, height: cropH }, 'Crop')}>Apply Crop</button>
                </div>
              </div>
              <div className="foss-panel-section">
                <span className="foss-section-title">Filters & Effects</span>
                <div className="foss-row-wrap">
                  <button type="button" data-testid="images.circle_btn" onClick={() => void runOp('images_circle_crop', {}, 'Circle Crop')}>Circle Crop</button>
                  <button type="button" data-testid="images.gray_btn" onClick={() => void runOp('images_apply_filter', { preset: 'grayscale' }, 'Grayscale')}>Grayscale</button>
                  <button type="button" data-testid="images.sepia_btn" onClick={() => void runOp('images_apply_filter', { preset: 'sepia' }, 'Sepia')}>Sepia</button>
                  <button type="button" data-testid="images.invert_btn" onClick={() => void runOp('images_apply_filter', { preset: 'invert' }, 'Invert')}>Invert</button>
                  <button type="button" data-testid="images.border_btn" onClick={() => void runOp('images_add_border', { border_px: 20 }, 'Border')}>Add Border</button>
                  <button type="button" data-testid="images.blur_btn" onClick={() => void runOp('images_blur_region', { sigma: 4 }, 'Blur')}>Blur</button>
                  <button type="button" data-testid="images.pixelate_btn" onClick={() => void runOp('images_pixelate_region', { block_size: 12 }, 'Pixelate')}>Pixelate</button>
                  <button type="button" data-testid="images.ascii_btn" onClick={() => void runOp('images_to_ascii', { width: 72 }, 'ASCII Art')}>ASCII Art</button>
                  <button type="button" data-testid="images.rembg_btn" onClick={() => setConfirmCutout(true)}>AI Cutout (Desktop)</button>
                </div>
              </div>
              <div className="foss-panel-section">
                <span className="foss-section-title">Tone & Compression</span>
                <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
                  <LabeledField label="Brightness"><WheelSafeNumberInput ariaLabel="Brightness" value={brightness} min={-100} max={100} step={5} onChange={setBrightness} /></LabeledField>
                  <LabeledField label="Contrast"><WheelSafeNumberInput ariaLabel="Contrast" value={contrast} min={-100} max={100} step={5} onChange={setContrast} /></LabeledField>
                  <button type="button" data-testid="images.adjust_btn" onClick={() => void runOp('images_adjust', { brightness, contrast }, 'Adjust')}>Apply Tone</button>
                  <LabeledField label="JPEG Quality"><WheelSafeNumberInput ariaLabel="JPEG Quality" value={quality} min={10} max={100} step={5} onChange={setQuality} /></LabeledField>
                  <button type="button" data-testid="images.compress_btn" onClick={() => void runOp('images_compress', { format: 'jpeg', quality }, 'Compress')}>Compress JPEG</button>
                </div>
              </div>
            </div>
          </MoreOptionsMenu>
        </div>

        {b64 ? (
          <div className="foss-col-stack">
            <div className="foss-preview-surface ui-checkerboard">
              <img src={`data:image/png;base64,${b64}`} alt={fileName || 'Edited preview'} style={{ maxWidth: '100%', maxHeight: 420, objectFit: 'contain' }} />
            </div>
            {asciiOut ? (
              <div className="foss-col-stack">
                <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
                  <span className="foss-section-title">ASCII Output</span>
                  <button type="button" data-testid="images.copy_ascii_btn" onClick={() => { void copyTextSafe(asciiOut); onStatus('Copied ASCII art'); }}>
                    <ActionGlyph name="copy" size={14} /><span>Copy ASCII</span>
                  </button>
                </div>
                <textarea readOnly data-testid="images.ascii_output" aria-label="ASCII output" className="ui-mono foss-ascii-output" value={asciiOut} />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirmCutout}
        title="Run Local AI Background Cutout"
        message="Process image using the local desktop cutout model?"
        confirmLabel="Run Cutout"
        onConfirm={() => {
          setConfirmCutout(false);
          void runOp('images_remove_background', { filename: fileName || 'image.png', output_ext: 'png' }, 'AI Cutout');
        }}
        onCancel={() => setConfirmCutout(false)}
      />
    </div>
  );
}

interface LayerItem {
  id: string;
  label: string;
  src: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  img?: HTMLImageElement;
}

export function CollageStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [layers, setLayers] = useState<LayerItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [canvasW, setCanvasW] = useState<number>(720);
  const [canvasH, setCanvasH] = useState<number>(460);
  const [canvasBg, setCanvasBg] = useState<string>(THEME_PRESETS[0].tokens.surface);

  const layersRef = useRef<LayerItem[]>([]);
  layersRef.current = layers;

  useEffect(() => {
    return () => {
      layersRef.current.forEach((layer) => URL.revokeObjectURL(layer.src));
    };
  }, []);

  const addLayers = async (files: File[]): Promise<void> => {
    const added: LayerItem[] = [];
    let skipped = 0;
    for (const file of files) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      const loaded = await new Promise<boolean>((res) => {
        img.onload = (): void => res(true);
        img.onerror = (): void => res(false);
        img.src = url;
      });
      if (!loaded || img.naturalWidth === 0) {
        URL.revokeObjectURL(url);
        skipped++;
        continue;
      }
      added.push({
        id: `${Date.now()}-${Math.random()}`,
        label: file.name,
        src: url,
        x: 40 + added.length * 42,
        y: 40 + added.length * 36,
        scale: 0.5,
        rotation: 0,
        opacity: 1,
        img,
      });
    }
    setLayers((prev) => [...prev, ...added]);
    if (added[0]) setSelectedId(added[0].id);
    onStatus(skipped > 0 ? `Added ${added.length} layer(s); skipped ${skipped} invalid file(s)` : `Added ${added.length} layer(s)`);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = canvasBg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const layer of layers) {
      if (!layer.img || !layer.img.complete || layer.img.naturalWidth === 0) continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      const drawW = layer.img.width * layer.scale;
      const drawH = layer.img.height * layer.scale;
      ctx.translate(layer.x + drawW * 0.5, layer.y + drawH * 0.5);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.drawImage(layer.img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      ctx.restore();
    }
  }, [layers, canvasBg, canvasW, canvasH]);

  const active = layers.find((layer) => layer.id === selectedId);
  const updateActive = (patch: Partial<LayerItem>): void => {
    setLayers((prev) => prev.map((layer) => (layer.id === selectedId ? { ...layer, ...patch } : layer)));
  };

  const applyGridLayout = (cols: number): void => {
    if (layers.length === 0) return;
    const cellW = canvasW / cols;
    const rows = Math.max(1, Math.ceil(layers.length / cols));
    const cellH = canvasH / rows;
    setLayers((prev) =>
      prev.map((layer, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const natW = Math.max(1, layer.img?.width || 200);
        const natH = Math.max(1, layer.img?.height || 200);
        const fit = Math.min((cellW - 24) / natW, (cellH - 24) / natH);
        return {
          ...layer,
          scale: Math.max(0.05, Number(fit.toFixed(2))),
          rotation: 0,
          x: Math.round(col * cellW + 12),
          y: Math.round(row * cellH + 12),
        };
      }),
    );
    onStatus(`Arranged layers into ${cols}-column collage grid`);
  };

  const moveLayer = (delta: number): void => {
    const idx = layers.findIndex((layer) => layer.id === selectedId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= layers.length) return;
    const copy = [...layers];
    const [picked] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, picked);
    setLayers(copy);
  };

  const removeActiveLayer = (): void => {
    if (!active) return;
    URL.revokeObjectURL(active.src);
    setLayers((prev) => prev.filter((l) => l.id !== active.id));
    setSelectedId('');
    onStatus(`Removed layer ${active.label}`);
  };

  const loadSampleLayers = async (): Promise<void> => {
    const makeLayer = async (label: string, color: string, x: number, y: number): Promise<LayerItem> => {
      const canvas = document.createElement('canvas');
      canvas.width = 220;
      canvas.height = 140;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 220, 140);
        ctx.fillStyle = THEME_PRESETS[1].tokens.surface;
        ctx.font = 'bold 1.25rem sans-serif';
        ctx.fillText(label, 24, 78);
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      const url = blob ? URL.createObjectURL(blob) : '';
      const img = new Image();
      if (url) {
        await new Promise<void>((resolve) => {
          img.onload = (): void => resolve();
          img.onerror = (): void => resolve();
          img.src = url;
        });
      }
      return { id: `${Date.now()}-${label}`, label: `${label}.png`, src: url, x, y, scale: 0.9, rotation: 0, opacity: 1, img };
    };
    const l1 = await makeLayer('Layer A', THEME_PRESETS[0].tokens.accent, 36, 40);
    const l2 = await makeLayer('Layer B', THEME_PRESETS[0].tokens.success, 240, 130);
    setLayers((prev) => {
      prev.forEach((layer) => URL.revokeObjectURL(layer.src));
      return [l1, l2];
    });
    setSelectedId(l1.id);
    onStatus('Loaded 2 sample canvas layers');
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
        <span className="foss-hint-text" style={{ margin: 0 }}>Arrange layers, apply grid presets, or export a composite PNG.</span>
        <button type="button" data-testid="collage.sample_btn" onClick={() => void loadSampleLayers()}>
          <ActionGlyph name="sample" size={14} /><span>Load Sample Layers</span>
        </button>
      </div>
      <StyledFilePicker accept="image/*" multiple label="Drop images to place onto the layered collage canvas" onSelectFiles={(files) => void addLayers(files)} />
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <LabeledField label="Width"><WheelSafeNumberInput ariaLabel="Canvas Width" value={canvasW} min={200} max={2400} step={20} onChange={setCanvasW} /></LabeledField>
        <LabeledField label="Height"><WheelSafeNumberInput ariaLabel="Canvas Height" value={canvasH} min={200} max={2400} step={20} onChange={setCanvasH} /></LabeledField>
        <LabeledField label="Backdrop"><input type="color" aria-label="Canvas backdrop color" data-testid="collage.bg_color" value={canvasBg} onChange={(ev) => setCanvasBg(ev.target.value)} /></LabeledField>
        <button type="button" data-testid="collage.grid2_btn" disabled={layers.length === 0} onClick={() => applyGridLayout(2)}>2-Col Grid</button>
        <button type="button" data-testid="collage.grid3_btn" disabled={layers.length === 0} onClick={() => applyGridLayout(3)}>3-Col Grid</button>
        <button type="button" data-testid="collage.forward_btn" onClick={() => moveLayer(1)} disabled={!active}>Bring Forward</button>
        <button type="button" data-testid="collage.back_btn" onClick={() => moveLayer(-1)} disabled={!active}>Send Back</button>
        <button type="button" data-testid="collage.delete_btn" className="ui-btn-danger" onClick={removeActiveLayer} disabled={!active}>Remove Selected Layer</button> {/* noqa: 67 */}
        <button
          type="button"
          data-testid="collage.export_btn"
          className="ui-btn-primary"
          disabled={layers.length === 0}
          onClick={() => {
            const url = canvasRef.current?.toDataURL('image/png');
            const b64Png = url?.split(',')[1];
            if (b64Png) {
              downloadBase64File('collage_composition.png', b64Png, 'image/png');
              onStatus('Exported layered PNG composition');
            }
          }}
        >
          Export PNG
        </button>
      </div>
      <div className="foss-split-grid">
        <canvas ref={canvasRef} width={canvasW} height={canvasH} className="foss-preview-surface" style={{ width: '100%', height: 'auto' }} />
        <div className="foss-col-stack">
          {layers.map((layer, idx) => (
            <button key={layer.id} type="button" data-testid={`collage.layer.${idx}`} className={layer.id === selectedId ? 'ui-btn-primary' : ''} onClick={() => setSelectedId(layer.id)}>
              {layer.label}
            </button>
          ))}
          {active ? (
            <div className="foss-form-grid">
              <LabeledField label="Layer X"><WheelSafeNumberInput ariaLabel="Layer X" value={active.x} step={10} onChange={(posX) => updateActive({ x: posX })} /></LabeledField>
              <LabeledField label="Layer Y"><WheelSafeNumberInput ariaLabel="Layer Y" value={active.y} step={10} onChange={(posY) => updateActive({ y: posY })} /></LabeledField>
              <LabeledField label="Scale"><WheelSafeNumberInput ariaLabel="Scale" value={active.scale} min={0.05} max={4} step={0.1} onChange={(scale) => updateActive({ scale })} /></LabeledField>
              <LabeledField label="Rotate (deg)"><WheelSafeNumberInput ariaLabel="Rotation" value={active.rotation} min={-180} max={180} step={15} onChange={(rotation) => updateActive({ rotation })} /></LabeledField>
              <LabeledField label="Opacity"><WheelSafeNumberInput ariaLabel="Opacity" value={active.opacity} min={0.1} max={1} step={0.1} onChange={(opacity) => updateActive({ opacity })} /></LabeledField>
            </div>
          ) : (
            <div className="foss-preview-surface">Add images to edit layer coordinates, scale, rotation, and stacking order.</div>
          )}
        </div>
      </div>
    </div>
  );
}

export function PaletteStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const darkTokens = THEME_PRESETS[0].tokens;
  const lightTokens = THEME_PRESETS[1].tokens;
  const [colors, setColors] = useState<Array<{ hex: string; name: string }>>([
    { hex: lightTokens.accent, name: 'Cobalt' },
    { hex: lightTokens.text, name: 'Charcoal' },
    { hex: darkTokens.success, name: 'Emerald' },
    { hex: darkTokens.warning, name: 'Amber' },
  ]);
  const [harmonies, setHarmonies] = useState<Record<string, string[]>>({});
  const [swatchCount, setSwatchCount] = useState<number>(6);
  const [imgB64, setImgB64] = useState<string>('');
  const [fg, setFg] = useState<string>(darkTokens.text);
  const [bg, setBg] = useState<string>(darkTokens.bg);
  const [contrast, setContrast] = useState<{ ratio?: number; aa_normal?: boolean; aaa_normal?: boolean }>({});
  const [exportOut, setExportOut] = useState<string>('');

  useEffect(() => {
    void callApi('palette_contrast', { foreground: fg, background: bg }).then((res) => {
      if (res.ok) setContrast({ ratio: Number(res.ratio), aa_normal: Boolean(res.aa_normal), aaa_normal: Boolean(res.aaa_normal) });
    });
  }, [fg, bg]);

  const extractFromFile = async (files: File[]): Promise<void> => {
    const file = files[0];
    if (!file) return;
    const b64 = await fileToBase64(file);
    setImgB64(b64);
    const res = await callApi('palette_extract', { bytes_b64: b64, count: swatchCount });
    if (res.ok && Array.isArray(res.colors)) {
      setColors(res.colors as Array<{ hex: string; name: string }>);
      if (res.harmonies && typeof res.harmonies === 'object') setHarmonies(res.harmonies as Record<string, string[]>);
      onStatus(`Extracted ${res.colors.length} dominant colors from ${file.name}`);
    } else {
      onStatus(String(res.error || 'Palette extraction failed'), true);
    }
  };

  const sampleClick = async (ev: React.MouseEvent<HTMLImageElement>): Promise<void> => {
    if (!imgB64) return;
    const rect = ev.currentTarget.getBoundingClientRect();
    const x = Math.round(((ev.clientX - rect.left) / Math.max(1, rect.width)) * ev.currentTarget.naturalWidth);
    const y = Math.round(((ev.clientY - rect.top) / Math.max(1, rect.height)) * ev.currentTarget.naturalHeight);
    const res = await callApi('palette_sample_pixel', { bytes_b64: imgB64, x, y });
    if (res.ok && typeof res.hex === 'string') {
      const entry = { hex: res.hex, name: String(res.name || 'Sampled') };
      setColors((prev) => [entry, ...prev.filter((c) => c.hex !== entry.hex)].slice(0, 12));
      setFg(res.hex);
      onStatus(`Sampled pixel ${res.hex} (${entry.name}) at (${x}, ${y})`);
    }
  };

  const exportFormat = async (method: string, label: string, ext: string): Promise<void> => {
    const res = await callApi(method, { colors: colors.map((swatch) => swatch.hex) });
    if (!res.ok) {
      onStatus(String(res.error || `${label} export failed`), true);
      return;
    }
    if (typeof res.bytes_b64 === 'string') {
      downloadBase64File(`palette.${ext}`, res.bytes_b64);
      onStatus(`Downloaded Adobe ${label} binary swatch file`);
    } else if (typeof res.content === 'string') {
      setExportOut(res.content);
      onStatus(`Generated ${label} palette export`);
    }
  };

  const loadSamplePaletteImg = async (): Promise<void> => {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 120;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const stops = [THEME_PRESETS[0].tokens.accent, THEME_PRESETS[0].tokens.success, THEME_PRESETS[0].tokens.warning, THEME_PRESETS[0].tokens.danger];
      stops.forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.fillRect(i * 60, 0, 60, 120);
      });
    }
    const raw = canvas.toDataURL('image/png').split(',')[1] || '';
    setImgB64(raw);
    const res = await callApi('palette_extract', { bytes_b64: raw, count: swatchCount });
    if (res.ok && Array.isArray(res.colors)) {
      setColors(res.colors as Array<{ hex: string; name: string }>);
      if (res.harmonies && typeof res.harmonies === 'object') setHarmonies(res.harmonies as Record<string, string[]>);
      onStatus('Extracted sample palette and harmonies');
    }
  };

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
        <LabeledField label="Palette Colors">
          <WheelSafeNumberInput ariaLabel="Swatch count" value={swatchCount} min={2} max={12} step={1} onChange={setSwatchCount} />
        </LabeledField>
        <div className="foss-input-grow">
          <StyledFilePicker accept="image/*" label="Drop an image to extract K-means palette & sample pixels" onSelectFiles={(files) => void extractFromFile(files)} />
        </div>
        <button type="button" data-testid="palette.sample_btn" onClick={() => void loadSamplePaletteImg()}>
          <ActionGlyph name="sample" size={14} /><span>Load Sample</span>
        </button>
      </div>

      {imgB64 ? (
        <div className="foss-preview-surface">
          <div className="foss-hint-text">Click anywhere on the image to sample exact pixel color</div>
          <img src={`data:image/png;base64,${imgB64}`} alt="Eyedropper target" data-testid="palette.eyedropper" style={{ maxWidth: '100%', maxHeight: 240, cursor: 'crosshair' }} onClick={(ev) => void sampleClick(ev)} />
        </div>
      ) : null}

      <div className="foss-preset-grid">
        {colors.map((swatch, idx) => (
          <button
            key={`${swatch.hex}-${idx}`}
            type="button"
            data-testid={`palette.swatch.${idx}`}
            className="ui-pulse-confirm foss-swatch-btn"
            onClick={() => {
              void copyTextSafe(swatch.hex);
              onStatus(`Copied ${swatch.hex} (${swatch.name})`);
            }}
          >
            <div style={{ minHeight: 'var(--ctl-min)', borderRadius: 'var(--ui-radius)', backgroundColor: swatch.hex, width: '100%' }} />
            <div className="ui-mono">{swatch.hex}</div>
            <div className="foss-thumb-label" style={{ color: 'var(--ui-muted)' }}>{swatch.name}</div>
          </button>
        ))}
      </div>

      {Object.keys(harmonies).length > 0 ? (
        <div className="foss-row-wrap">
          {Object.entries(harmonies).map(([mode, list]) => (
            <div key={mode} className="foss-badge foss-row-wrap">
              <span>{mode}:</span>
              {list.map((hx) => (
                <span key={hx} className="foss-harmony-dot" style={{ backgroundColor: hx }} title={hx} />
              ))}
            </div>
          ))}
        </div>
      ) : null}

      <div className="foss-panel-section">
        <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
          <div className="foss-row-wrap">
            <label className="foss-row-wrap">
              <span>Foreground</span>
              <input type="color" data-testid="palette.fg_color" value={fg} onChange={(ev) => setFg(ev.target.value)} />
            </label>
            <label className="foss-row-wrap">
              <span>Background</span>
              <input type="color" data-testid="palette.bg_color" value={bg} onChange={(ev) => setBg(ev.target.value)} />
            </label>
            <span className="ui-tabular ui-selectable-text">
              WCAG Ratio: <strong>{contrast.ratio ?? '--'}:1</strong> ({contrast.aaa_normal ? 'AAA' : contrast.aa_normal ? 'AA' : 'Fail'})
            </span>
          </div>
          <div className="foss-contrast-sample" style={{ backgroundColor: bg, color: fg }}>
            Sample body text contrast preview
          </div>
        </div>
      </div>
      <div className="foss-row-wrap">
        <button type="button" data-testid="palette.export_css" onClick={() => void exportFormat('palette_export_css', 'CSS', 'css')}>CSS Variables</button>
        <button type="button" data-testid="palette.export_gpl" onClick={() => void exportFormat('palette_export_gpl', 'GIMP GPL', 'gpl')}>GIMP GPL</button>
        <button type="button" data-testid="palette.export_json" onClick={() => void exportFormat('palette_export_json', 'JSON', 'json')}>JSON</button>
        <button type="button" data-testid="palette.export_strip" onClick={() => void exportFormat('palette_export_strip', 'SVG Strip', 'svg')}>SVG Strip</button>
        <button type="button" data-testid="palette.export_ase" onClick={() => void exportFormat('palette_export_ase', 'ASE', 'ase')}>Adobe ASE</button>
        <button type="button" data-testid="palette.export_aco" onClick={() => void exportFormat('palette_export_aco', 'ACO', 'aco')}>Adobe ACO</button>
      </div>
      {exportOut ? <textarea readOnly data-testid="palette.export_output" aria-label="Palette export" className="ui-mono" value={exportOut} /> : null}
    </div>
  );
}

const SAMPLE_STL = `solid cube
  facet normal 0 0 -1
    outer loop
      vertex -1 -1 -1
      vertex 1 1 -1
      vertex 1 -1 -1
    endloop
  endfacet
  facet normal 0 0 -1
    outer loop
      vertex -1 -1 -1
      vertex -1 1 -1
      vertex 1 1 -1
    endloop
  endfacet
  facet normal 0 0 1
    outer loop
      vertex -1 -1 1
      vertex 1 -1 1
      vertex 1 1 1
    endloop
  endfacet
  facet normal 0 0 1
    outer loop
      vertex -1 -1 1
      vertex 1 1 1
      vertex -1 1 1
    endloop
  endfacet
  facet normal 0 -1 0
    outer loop
      vertex -1 -1 -1
      vertex 1 -1 -1
      vertex 1 -1 1
    endloop
  endfacet
  facet normal 0 -1 0
    outer loop
      vertex -1 -1 -1
      vertex 1 -1 1
      vertex -1 -1 1
    endloop
  endfacet
  facet normal 0 1 0
    outer loop
      vertex -1 1 -1
      vertex 1 1 1
      vertex 1 1 -1
    endloop
  endfacet
  facet normal 0 1 0
    outer loop
      vertex -1 1 -1
      vertex -1 1 1
      vertex 1 1 1
    endloop
  endfacet
  facet normal -1 0 0
    outer loop
      vertex -1 -1 -1
      vertex -1 -1 1
      vertex -1 1 1
    endloop
  endfacet
  facet normal -1 0 0
    outer loop
      vertex -1 -1 -1
      vertex -1 1 1
      vertex -1 1 -1
    endloop
  endfacet
  facet normal 1 0 0
    outer loop
      vertex 1 -1 -1
      vertex 1 1 1
      vertex 1 -1 1
    endloop
  endfacet
  facet normal 1 0 0
    outer loop
      vertex 1 -1 -1
      vertex 1 1 -1
      vertex 1 1 1
    endloop
  endfacet
endsolid cube`;

export function Model3dStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [meshText, setMeshText] = useState<string>(SAMPLE_STL);
  const [meshFmt, setMeshFmt] = useState<'stl' | 'obj' | 'ply'>('stl');
  const [fileName, setFileName] = useState<string>('cube_unit.stl');
  const [stats, setStats] = useState<Record<string, unknown>>({});
  const [scaleFactor, setScaleFactor] = useState<number>(1.5);
  const [cutAxis, setCutAxis] = useState<'x' | 'y' | 'z'>('z');
  const [cutPos, setCutPos] = useState<number>(0.0);
  const [cutKeep, setCutKeep] = useState<'above' | 'below'>('below');
  const [showPlane, setShowPlane] = useState<boolean>(true);
  const [targetExport, setTargetExport] = useState<'obj' | 'stl' | 'ply'>('obj');
  const [measureDist, setMeasureDist] = useState<string>('');

  useEffect(() => {
    void callApi('model3d_info', { mesh_text: meshText, format: meshFmt }).then((res) => {
      if (res.ok) setStats(res);
    });
  }, [meshText, meshFmt]);

  const runMeshOp = async (method: string, extra: Record<string, unknown>, label: string): Promise<void> => {
    const res = await callApi(method, { mesh_text: meshText, format: meshFmt, ...extra });
    if (!res.ok) {
      onStatus(String(res.error || `${label} failed`), true);
      return;
    }
    if (typeof res.mesh_text === 'string') {
      setMeshText(res.mesh_text);
      setMeshFmt('stl');
    }
    onStatus(`${label} completed`);
  };

  const dims = Array.isArray(stats.dimensions) ? (stats.dimensions as number[]).map((n) => n.toFixed(2)).join(' x ') : '0 x 0 x 0';

  return (
    <div className="foss-col-stack">
      <StyledFilePicker
        accept=".stl,.obj,.ply"
        label="Drop ASCII/Binary STL, OBJ, or PLY mesh to inspect, slice cleanly, repair, scale, and export"
        fileName={fileName}
        onSelectFiles={async (files: File[]): Promise<void> => {
          const picked = files[0];
          if (!picked) return;
          setFileName(picked.name);
          const ext = picked.name.split('.').pop()?.toLowerCase();
          if (ext === 'obj' || ext === 'ply') {
            const rawText = await picked.text();
            const info = await callApi('model3d_info', { mesh_text: rawText, format: ext });
            if (info.ok) {
              setMeshFmt(ext);
              setMeshText(rawText);
              onStatus(`Loaded ${picked.name} (${String(info.triangles)} triangles)`);
            } else {
              onStatus(String(info.error || 'Could not parse mesh'), true);
            }
            return;
          }
          const b64 = await fileToBase64(picked);
          const loaded = await callApi('model3d_info', { bytes_b64: b64, format: 'stl' });
          if (loaded.ok && typeof loaded.mesh_text === 'string') {
            setMeshFmt('stl');
            setMeshText(loaded.mesh_text);
            onStatus(`Loaded ${picked.name} (${String(loaded.triangles)} triangles)`);
          } else {
            onStatus(String(loaded.error || 'Could not parse mesh'), true);
          }
        }}
      />
      <div className="foss-split-grid">
        <ThreeViewport meshText={meshText} cutAxis={cutAxis} cutPosition={cutPos} showCutPlane={showPlane} />
        <div className="foss-col-stack">
          <div className="foss-panel-section">
            <span className="foss-section-title">Mesh Telemetry</span>
            <div className="foss-metric-grid ui-tabular">
              <div className="foss-metric-cell"><span className="foss-metric-label">Triangles</span><span className="foss-metric-value">{String(stats.triangles ?? 0)}</span></div>
              <div className="foss-metric-cell"><span className="foss-metric-label">Vertices</span><span className="foss-metric-value">{String(stats.vertices ?? 0)}</span></div>
              <div className="foss-metric-cell"><span className="foss-metric-label">Dimensions</span><span className="foss-metric-value">{dims}</span></div>
              <div className="foss-metric-cell"><span className="foss-metric-label">Volume</span><span className="foss-metric-value">{String(stats.volume ?? 0)}</span></div>
              <div className="foss-metric-cell"><span className="foss-metric-label">Surface Area</span><span className="foss-metric-value">{String(stats.surface_area ?? 0)}</span></div>
              <div className="foss-metric-cell"><span className="foss-metric-label">Manifold</span><span className="foss-metric-value">{stats.watertight ? 'Watertight' : `${String(stats.boundary_edges ?? 0)} open`}</span></div>
              {measureDist ? <div className="foss-metric-cell"><span className="foss-metric-label">Bounds</span><span className="foss-metric-value">{measureDist}</span></div> : null}
            </div>
          </div>

          <div className="foss-panel-section">
            <span className="foss-section-title">Transform & Repair</span>
            <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
              <LabeledField label="Scale Factor">
                <WheelSafeNumberInput ariaLabel="Scale factor" value={scaleFactor} min={0.1} max={100} step={0.25} onChange={setScaleFactor} />
              </LabeledField>
              <button type="button" data-testid="model3d.scale_btn" className="ui-btn-primary" onClick={() => void runMeshOp('model3d_scale', { factor: scaleFactor }, 'Scale Mesh')}>Scale</button>
              <button type="button" data-testid="model3d.center_btn" onClick={() => void runMeshOp('model3d_center_origin', {}, 'Center Origin')}>Center</button>
              <button type="button" data-testid="model3d.repair_btn" onClick={() => void runMeshOp('model3d_make_watertight', {}, 'Watertight Repair')}>Repair</button>
              <button
                type="button"
                data-testid="model3d.measure_btn"
                onClick={async () => {
                  const minP = Array.isArray(stats.bounds_min) ? stats.bounds_min : [0, 0, 0];
                  const maxP = Array.isArray(stats.bounds_max) ? stats.bounds_max : [1, 1, 1];
                  const res = await callApi('model3d_measure', { point_a: minP, point_b: maxP });
                  if (res.ok) {
                    setMeasureDist(`Diagonal: ${Number(res.distance).toFixed(3)}`);
                    onStatus(`Measured bounding diagonal: ${Number(res.distance).toFixed(3)}`);
                  } else {
                    onStatus(String(res.error || 'Measure failed'), true);
                  }
                }}
              >
                Measure Bounds
              </button>
            </div>
          </div>

          <div className="foss-panel-section">
            <span className="foss-section-title">Plane Slice & Cap</span>
            <div className="foss-form-grid">
              <LabeledField label="Cut Axis">
                <select aria-label="Cut Axis" data-testid="model3d.cut_axis" value={cutAxis} onChange={(ev) => setCutAxis(ev.target.value as 'x' | 'y' | 'z')}>
                  <option value="z">Z Axis</option>
                  <option value="y">Y Axis</option>
                  <option value="x">X Axis</option>
                </select>
              </LabeledField>
              <LabeledField label="Cut Plane">
                <WheelSafeNumberInput ariaLabel="Cut plane coordinate" value={cutPos} step={0.1} onChange={setCutPos} />
              </LabeledField>
              <LabeledField label="Keep Side">
                <select aria-label="Keep Side" data-testid="model3d.cut_keep" value={cutKeep} onChange={(ev) => setCutKeep(ev.target.value as 'above' | 'below')}>
                  <option value="below">Below Plane</option>
                  <option value="above">Above Plane</option>
                </select>
              </LabeledField>
            </div>
            <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
              <label className="foss-row-wrap" style={{ minHeight: 'var(--ctl-min)' }}>
                <input type="checkbox" data-testid="model3d.show_plane" checked={showPlane} onChange={(ev) => setShowPlane(ev.target.checked)} />
                <span>Show Plane</span>
              </label>
              <button type="button" data-testid="model3d.cut_btn" onClick={() => void runMeshOp('model3d_cut', { axis: cutAxis, position: cutPos, keep: cutKeep, cap: true }, 'Plane Slice')}>Slice & Cap</button>
            </div>
          </div>

          <div className="foss-panel-section">
            <span className="foss-section-title">Export Mesh</span>
            <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
              <LabeledField label="Export Format">
                <select aria-label="Export mesh format" data-testid="model3d.export_fmt" value={targetExport} onChange={(ev) => setTargetExport(ev.target.value as 'obj' | 'stl' | 'ply')}>
                  <option value="obj">OBJ</option>
                  <option value="stl">STL</option>
                  <option value="ply">PLY</option>
                </select>
              </LabeledField>
              <button
                type="button"
                data-testid="model3d.export_obj_btn"
                onClick={async () => {
                  const res = await callApi('model3d_export', { mesh_text: meshText, format: meshFmt, from_format: meshFmt, to_format: targetExport });
                  if (res.ok && typeof res.mesh_text === 'string') {
                    downloadTextFile(deriveOutputName(fileName, targetExport, targetExport), res.mesh_text);
                    onStatus(`Exported ${targetExport.toUpperCase()} mesh`);
                  } else {
                    onStatus(String(res.error || 'Mesh export failed'), true);
                  }
                }}
              >
                Export Mesh
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SvgVectorizerStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [b64, setB64] = useState<string>('');
  const [colors, setColors] = useState<number>(8);
  const [scale, setScale] = useState<number>(4);
  const [dims, setDims] = useState<string>('');
  const [svgOut, setSvgOut] = useState<string>('');

  const vectorize = async (srcB64: string = b64): Promise<void> => {
    if (!srcB64) {
      onStatus('Drop a raster image first.', true);
      return;
    }
    const info = await callApi('svg_converter_analyze', { bytes_b64: srcB64 });
    if (info.ok) setDims(`${String(info.width)} x ${String(info.height)} px`);
    const res = await callApi('svg_converter_vectorize', { bytes_b64: srcB64, colors, scale });
    if (res.ok && typeof res.svg === 'string') {
      setSvgOut(res.svg);
      onStatus('Traced vector SVG');
    } else {
      onStatus(String(res.error || 'Vectorize failed'), true);
    }
  };

  const loadSampleGraphic = async (): Promise<void> => {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = THEME_PRESETS[0].tokens.bg;
      ctx.fillRect(0, 0, 96, 96);
      ctx.fillStyle = THEME_PRESETS[0].tokens.accent;
      ctx.fillRect(14, 14, 68, 68);
      ctx.fillStyle = THEME_PRESETS[0].tokens.success;
      ctx.beginPath();
      ctx.arc(48, 48, 22, 0, Math.PI * 2);
      ctx.fill();
    }
    const raw = canvas.toDataURL('image/png').split(',')[1] || '';
    setFileName('sample_icon.png');
    setB64(raw);
    await vectorize(raw);
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker
        accept="image/*"
        label="Drop PNG, JPEG, or WebP raster image to trace into crisp SVG vectors"
        fileName={fileName}
        onSelectFiles={async (files: File[]): Promise<void> => {
          const picked = files[0];
          if (!picked) return;
          setFileName(picked.name);
          const data = await fileToBase64(picked);
          setB64(data);
          await vectorize(data);
        }}
      />
      <div className="foss-row-wrap" style={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div className="foss-row-wrap" style={{ alignItems: 'flex-end' }}>
          <LabeledField label="Palette Colors"><WheelSafeNumberInput ariaLabel="Palette Colors" value={colors} min={2} max={16} step={1} onChange={setColors} /></LabeledField>
          <LabeledField label="Output Scale"><WheelSafeNumberInput ariaLabel="Output Scale" value={scale} min={1} max={10} step={1} onChange={setScale} /></LabeledField>
          <button type="button" data-testid="svg.trace_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void vectorize()}>Trace SVG</button>
          {dims ? <span className="foss-badge ui-tabular">{dims}</span> : null}
          {svgOut ? (
            <>
              <button type="button" data-testid="svg.copy_btn" onClick={() => { void copyTextSafe(svgOut); onStatus('Copied SVG markup'); }}>Copy SVG</button>
              <button type="button" data-testid="svg.export_btn" onClick={() => downloadTextFile(deriveOutputName(fileName, 'vector', 'svg'), svgOut, 'image/svg+xml')}>Download SVG</button>
            </>
          ) : null}
        </div>
        <button type="button" data-testid="svg.sample_btn" onClick={() => void loadSampleGraphic()}>
          <ActionGlyph name="sample" size={14} /><span>Load Sample</span>
        </button>
      </div>
      {svgOut && b64 ? (
        <div className="foss-split-grid">
          <div className="foss-preview-surface">
            <div className="foss-hint-text">Original Raster</div>
            <img src={`data:image/png;base64,${b64}`} alt="Original raster" style={{ maxWidth: '100%' }} />
          </div>
          <div className="foss-preview-surface">
            <div className="foss-hint-text">Traced Vector SVG ({svgOut.length} bytes)</div>
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(svgOut)}`} alt="Vectorized SVG" style={{ maxWidth: '100%' }} />
          </div>
        </div>
      ) : (
        <div className="foss-empty-state">Drop a PNG/JPEG image or click Load Sample to trace crisp SVG paths.</div>
      )}
    </div>
  );
}
