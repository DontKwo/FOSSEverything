import React, { useEffect, useRef, useState } from 'react';
import { ConfirmDialog, MoreOptionsMenu, StyledFilePicker, WheelSafeNumberInput } from '../astryx/MotionPrimitives';
import { ThreeViewport } from '../components/ThreeViewport';
import { callApi, deriveOutputName, downloadBase64File, downloadTextFile, fileToBase64 } from '../lib/bridge';
import { THEME_PRESETS } from '../lib/themes';

export function ImageStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [b64, setB64] = useState<string>('');
  const [width, setWidth] = useState<number>(640);
  const [height, setHeight] = useState<number>(480);
  const [lockAspect, setLockAspect] = useState<boolean>(true);
  const [aspectRatio, setAspectRatio] = useState<number>(4 / 3);
  const [brightness, setBrightness] = useState<number>(0);
  const [contrast, setContrast] = useState<number>(0);
  const [quality, setQuality] = useState<number>(85);
  const [asciiOut, setAsciiOut] = useState<string>('');
  const [confirmCutout, setConfirmCutout] = useState<boolean>(false);

  const pickFile = async (files: File[]): Promise<void> => {
    const file = files[0];
    if (!file) return;
    setFileName(file.name);
    const data = await fileToBase64(file);
    const info = await callApi('images_load_data', { bytes_b64: data });
    setB64(typeof info.bytes_b64 === 'string' ? info.bytes_b64 : data);
    if (typeof info.width === 'number' && typeof info.height === 'number') {
      setWidth(info.width);
      setHeight(info.height);
      setAspectRatio(info.width / Math.max(1, info.height));
    }
    onStatus(`Loaded ${file.name}`);
  };

  const runOp = async (method: string, params: Record<string, unknown>, label: string): Promise<void> => {
    if (!b64) {
      onStatus('Load an image first.', true);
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
      setB64(res.bytes_b64);
      if (typeof res.width === 'number') setWidth(res.width);
      if (typeof res.height === 'number') setHeight(res.height);
    }
    onStatus(`${label} applied`);
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker accept="image/*" label="Drop PNG, JPEG, WebP, BMP, or GIF image" fileName={fileName} onSelectFiles={(files) => void pickFile(files)} />
      <div className="foss-row-wrap">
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
        <WheelSafeNumberInput ariaLabel="Height px" value={height} min={1} max={8192} step={1} onChange={setHeight} />
        <label className="foss-row-wrap">
          <input type="checkbox" data-testid="images.lock_aspect" checked={lockAspect} onChange={(ev) => setLockAspect(ev.target.checked)} />
          <span>Lock aspect</span>
        </label>
        <button type="button" data-testid="images.resize_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void runOp('images_resize', { width, height }, 'Resize')}>Resize</button>
        <button type="button" data-testid="images.rotate_btn" onClick={() => void runOp('images_rotate', { degrees: 90 }, 'Rotate 90')}>Rotate 90</button>
        <button type="button" data-testid="images.flip_btn" onClick={() => void runOp('images_flip', { direction: 'horizontal' }, 'Flip')}>Flip H</button>
        <button type="button" data-testid="images.enhance_btn" onClick={() => void runOp('images_auto_enhance', {}, 'Auto Enhance')}>Auto Enhance</button>
        <MoreOptionsMenu label="More options">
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
            <WheelSafeNumberInput ariaLabel="Brightness" value={brightness} min={-100} max={100} step={5} onChange={setBrightness} />
            <WheelSafeNumberInput ariaLabel="Contrast" value={contrast} min={-100} max={100} step={5} onChange={setContrast} />
            <button type="button" data-testid="images.adjust_btn" onClick={() => void runOp('images_adjust', { brightness, contrast }, 'Adjust')}>Apply Tone</button>
            <WheelSafeNumberInput ariaLabel="JPEG Quality" value={quality} min={10} max={100} step={5} onChange={setQuality} />
            <button type="button" data-testid="images.compress_btn" onClick={() => void runOp('images_compress', { format: 'jpeg', quality }, 'Compress')}>Compress JPEG</button>
          </div>
        </MoreOptionsMenu>
        {b64 ? (
          <button type="button" data-testid="images.export_btn" onClick={() => downloadBase64File(deriveOutputName(fileName, 'edited', 'png'), b64, 'image/png')}>
            Export PNG
          </button>
        ) : null}
      </div>
      {b64 ? (
        <div className="foss-preview-surface">
          <img src={`data:image/png;base64,${b64}`} alt={fileName || 'Edited preview'} style={{ maxWidth: '100%', objectFit: 'contain' }} />
        </div>
      ) : null}
      {asciiOut ? <textarea readOnly data-testid="images.ascii_output" aria-label="ASCII output" className="ui-mono" value={asciiOut} /> : null}
      <ConfirmDialog
        open={confirmCutout}
        title="Run Local AI Background Cutout"
        message="Process image using the local desktop cutout model?"
        confirmLabel="Run Cutout"
        onConfirm={() => {
          setConfirmCutout(false);
          void runOp('images_remove_background', {}, 'AI Cutout');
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
  opacity: number;
  img?: HTMLImageElement;
}

export function CollageStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [layers, setLayers] = useState<LayerItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [canvasBg, setCanvasBg] = useState<string>(THEME_PRESETS[0].tokens.surface);

  const addLayers = async (files: File[]): Promise<void> => {
    const added: LayerItem[] = [];
    for (const file of files) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((res) => {
        img.onload = (): void => res();
        img.onerror = (): void => res();
        img.src = url;
      });
      added.push({
        id: `${Date.now()}-${Math.random()}`,
        label: file.name,
        src: url,
        x: 40 + added.length * 36,
        y: 40 + added.length * 36,
        scale: 0.5,
        opacity: 1,
        img,
      });
    }
    setLayers((prev) => [...prev, ...added]);
    if (added[0]) setSelectedId(added[0].id);
    onStatus(`Added ${added.length} layer(s)`);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = canvasBg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const layer of layers) {
      if (!layer.img) continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      const drawW = layer.img.width * layer.scale;
      const drawH = layer.img.height * layer.scale;
      ctx.drawImage(layer.img, layer.x, layer.y, drawW, drawH);
      ctx.restore();
    }
  }, [layers, canvasBg]);

  const active = layers.find((layer) => layer.id === selectedId);
  const updateActive = (patch: Partial<LayerItem>): void => {
    setLayers((prev) => prev.map((layer) => (layer.id === selectedId ? { ...layer, ...patch } : layer)));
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

  return (
    <div className="foss-col-stack">
      <StyledFilePicker accept="image/*" multiple label="Drop images to place onto the layered canvas" onSelectFiles={(files) => void addLayers(files)} />
      <div className="foss-row-wrap">
        <label className="foss-row-wrap">
          <span>Backdrop</span>
          <input type="color" data-testid="collage.bg_color" value={canvasBg} onChange={(ev) => setCanvasBg(ev.target.value)} />
        </label>
        <button type="button" data-testid="collage.forward_btn" onClick={() => moveLayer(1)} disabled={!active}>Bring Forward</button>
        <button type="button" data-testid="collage.back_btn" onClick={() => moveLayer(-1)} disabled={!active}>Send Back</button>
        <button
          type="button"
          data-testid="collage.export_btn"
          className="ui-btn-primary"
          onClick={() => {
            const url = canvasRef.current?.toDataURL('image/png');
            if (url) {
              const link = document.createElement('a');
              link.href = url;
              link.download = 'collage_composition.png';
              link.click();
              onStatus('Exported layered PNG composition');
            }
          }}
        >
          Export PNG
        </button>
      </div>
      <div className="foss-split-grid">
        <canvas ref={canvasRef} width={720} height={460} className="foss-preview-surface" style={{ width: '100%', height: 'auto' }} />
        <div className="foss-col-stack">
          {layers.map((layer, idx) => (
            <button key={layer.id} type="button" data-testid={`collage.layer.${idx}`} className={layer.id === selectedId ? 'ui-btn-primary' : ''} onClick={() => setSelectedId(layer.id)}>
              {layer.label}
            </button>
          ))}
          {active ? (
            <div className="foss-col-stack">
              <WheelSafeNumberInput ariaLabel="Layer X" value={active.x} step={10} onChange={(posX) => updateActive({ x: posX })} />
              <WheelSafeNumberInput ariaLabel="Layer Y" value={active.y} step={10} onChange={(posY) => updateActive({ y: posY })} />
              <WheelSafeNumberInput ariaLabel="Scale" value={active.scale} min={0.05} max={4} step={0.1} onChange={(scale) => updateActive({ scale })} />
              <WheelSafeNumberInput ariaLabel="Opacity" value={active.opacity} min={0.1} max={1} step={0.1} onChange={(opacity) => updateActive({ opacity })} />
            </div>
          ) : null}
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
    const res = await callApi('palette_extract', { bytes_b64: b64, count: 6 });
    if (res.ok && Array.isArray(res.colors)) {
      setColors(res.colors as Array<{ hex: string; name: string }>);
      onStatus(`Extracted palette from ${file.name}`);
    } else {
      onStatus(String(res.error || 'Palette extraction failed'), true);
    }
  };

  const exportFormat = async (method: string, label: string): Promise<void> => {
    const res = await callApi(method, { colors: colors.map((swatch) => swatch.hex) });
    if (res.ok && typeof res.content === 'string') {
      setExportOut(res.content);
      onStatus(`Generated ${label} palette export`);
    }
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker accept="image/*" label="Drop an image to extract dominant K-means colors" onSelectFiles={(files) => void extractFromFile(files)} />
      <div className="foss-preset-grid">
        {colors.map((swatch, idx) => (
          <div key={`${swatch.hex}-${idx}`} className="foss-card">
            <div style={{ minHeight: 'var(--ctl-min)', borderRadius: 'var(--ui-radius)', backgroundColor: swatch.hex }} />
            <div className="ui-mono ui-selectable-text">{swatch.hex}</div>
            <div className="ui-selectable-text" style={{ color: 'var(--ui-muted)' }}>{swatch.name}</div>
          </div>
        ))}
      </div>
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
      <div className="foss-row-wrap">
        <button type="button" data-testid="palette.export_css" onClick={() => void exportFormat('palette_export_css', 'CSS')}>CSS Variables</button>
        <button type="button" data-testid="palette.export_gpl" onClick={() => void exportFormat('palette_export_gpl', 'GIMP GPL')}>GIMP GPL</button>
        <button type="button" data-testid="palette.export_json" onClick={() => void exportFormat('palette_export_json', 'JSON')}>JSON</button>
        <button type="button" data-testid="palette.export_strip" onClick={() => void exportFormat('palette_export_strip', 'SVG Strip')}>SVG Strip</button>
      </div>
      {exportOut ? <textarea readOnly data-testid="palette.export_output" aria-label="Palette export" className="ui-mono" value={exportOut} /> : null}
    </div>
  );
}

const SAMPLE_STL = `solid tetra
  facet normal 0 0 -1
    outer loop
      vertex 0 0 0
      vertex 1 0 0
      vertex 0 1 0
    endloop
  endfacet
  facet normal 0 -1 0
    outer loop
      vertex 0 0 0
      vertex 0 0 1
      vertex 1 0 0
    endloop
  endfacet
  facet normal -1 0 0
    outer loop
      vertex 0 0 0
      vertex 0 1 0
      vertex 0 0 1
    endloop
  endfacet
  facet normal 1 1 1
    outer loop
      vertex 1 0 0
      vertex 0 0 1
      vertex 0 1 0
    endloop
  endfacet
endsolid tetra`;

export function Model3dStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [meshText, setMeshText] = useState<string>(SAMPLE_STL);
  const [fileName, setFileName] = useState<string>('tetra.stl');
  const [stats, setStats] = useState<Record<string, unknown>>({});
  const [scaleFactor, setScaleFactor] = useState<number>(1.5);
  const [cutPos, setCutPos] = useState<number>(0.25);

  useEffect(() => {
    void callApi('model3d_info', { mesh_text: meshText, format: 'stl' }).then((res) => {
      if (res.ok) setStats(res);
    });
  }, [meshText]);

  const runMeshOp = async (method: string, extra: Record<string, unknown>, label: string): Promise<void> => {
    const res = await callApi(method, { mesh_text: meshText, format: 'stl', ...extra });
    if (!res.ok) {
      onStatus(String(res.error || `${label} failed`), true);
      return;
    }
    if (typeof res.mesh_text === 'string') setMeshText(res.mesh_text);
    onStatus(`${label} completed`);
  };

  return (
    <div className="foss-col-stack">
      <StyledFilePicker
        accept=".stl,.obj"
        label="Drop ASCII STL or OBJ mesh to inspect, slice, repair, scale, and convert"
        fileName={fileName}
        onSelectFiles={async (files: File[]): Promise<void> => {
          const picked = files[0];
          if (!picked) return;
          setFileName(picked.name);
          setMeshText(await picked.text());
          onStatus(`Loaded ${picked.name}`);
        }}
      />
      <ThreeViewport meshText={meshText} />
      <div className="foss-row-wrap ui-tabular">
        <span>Triangles: <strong>{String(stats.triangles ?? 0)}</strong></span>
        <span>Vertices: <strong>{String(stats.vertices ?? 0)}</strong></span>
        <span>Area: <strong>{String(stats.surface_area ?? 0)}</strong></span>
        <span>Volume: <strong>{String(stats.volume ?? 0)}</strong></span>
        <span>Watertight: <strong>{stats.watertight ? 'Yes' : 'No'}</strong></span>
      </div>
      <div className="foss-row-wrap">
        <WheelSafeNumberInput ariaLabel="Scale factor" value={scaleFactor} min={0.1} max={100} step={0.25} onChange={setScaleFactor} />
        <button type="button" data-testid="model3d.scale_btn" className="ui-btn-primary" onClick={() => void runMeshOp('model3d_scale', { factor: scaleFactor }, 'Scale Mesh')}>Scale</button>
        <button type="button" data-testid="model3d.center_btn" onClick={() => void runMeshOp('model3d_center_origin', {}, 'Center Origin')}>Center Origin</button>
        <button type="button" data-testid="model3d.repair_btn" onClick={() => void runMeshOp('model3d_repair', {}, 'Repair Mesh')}>Repair</button>
        <WheelSafeNumberInput ariaLabel="Z Cut Plane" value={cutPos} step={0.1} onChange={setCutPos} />
        <button type="button" data-testid="model3d.cut_btn" onClick={() => void runMeshOp('model3d_cut', { axis: 'z', position: cutPos, keep: 'above' }, 'Plane Cut')}>Z Cut</button>
        <button
          type="button"
          data-testid="model3d.export_obj_btn"
          onClick={async () => {
            const res = await callApi('model3d_export', { mesh_text: meshText, to_format: 'obj' });
            if (res.ok && typeof res.mesh_text === 'string') {
              downloadTextFile(deriveOutputName(fileName, 'converted', 'obj'), res.mesh_text);
              onStatus('Exported OBJ mesh');
            }
          }}
        >
          Export OBJ
        </button>
      </div>
    </div>
  );
}

export function SvgVectorizerStudio({ onStatus }: { onStatus: (msg: string, err?: boolean) => void }): React.ReactElement {
  const [fileName, setFileName] = useState<string>('');
  const [b64, setB64] = useState<string>('');
  const [colors, setColors] = useState<number>(8);
  const [scale, setScale] = useState<number>(4);
  const [svgOut, setSvgOut] = useState<string>('');

  const vectorize = async (srcB64: string = b64): Promise<void> => {
    if (!srcB64) {
      onStatus('Drop a raster image first.', true);
      return;
    }
    const res = await callApi('svg_converter_vectorize', { bytes_b64: srcB64, colors, scale });
    if (res.ok && typeof res.svg === 'string') {
      setSvgOut(res.svg);
      onStatus('Traced vector SVG');
    } else {
      onStatus(String(res.error || 'Vectorize failed'), true);
    }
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
      <div className="foss-row-wrap">
        <WheelSafeNumberInput ariaLabel="Palette Colors" value={colors} min={2} max={16} step={1} onChange={setColors} />
        <WheelSafeNumberInput ariaLabel="Output Scale" value={scale} min={1} max={10} step={1} onChange={setScale} />
        <button type="button" data-testid="svg.trace_btn" className="ui-btn-primary ui-pulse-confirm" onClick={() => void vectorize()}>Trace SVG</button>
        {svgOut ? (
          <button type="button" data-testid="svg.export_btn" onClick={() => downloadTextFile(deriveOutputName(fileName, 'vector', 'svg'), svgOut, 'image/svg+xml')}>
            Download SVG
          </button>
        ) : null}
      </div>
      {svgOut ? (
        <div className="foss-preview-surface">
          <img src={`data:image/svg+xml;utf8,${encodeURIComponent(svgOut)}`} alt="Vectorized SVG" />
        </div>
      ) : null}
    </div>
  );
}
