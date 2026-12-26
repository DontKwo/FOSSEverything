import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { MoreOptionsMenu, NumericField } from '@dontkwo/astryx-ui';
import { FossIcon } from '../../components/FossIcon';
import { ToolPageTemplate, type TemplateTab } from '../../templates';
import {
  analyzeMesh,
  createDefaultBoxMesh,
  exportBinaryStl,
  exportObjText,
  makeWatertightSolid,
  parseMeshBytes,
  simplifyMeshRatio,
  sliceMeshByPlane,
  transformMesh,
  type TriMesh,
} from '../../lib/browser/model3dEngine';
import { VIEWPORT_COLORS } from '../../lib/catalog';
import { callApi, downloadBytes, downloadText, isTauriDesktop } from '../../lib/fossBridge';

interface CutPlaneRow {
  id: number;
  name: string;
  nx: number;
  ny: number;
  nz: number;
  d: number;
}

const TABS: readonly TemplateTab[] = [
  { id: 'inspector', label: 'Inspector & Tools' },
  { id: 'cut_plane', label: 'Cut Plane' },
  { id: 'export', label: 'Export & Convert' },
];

export default function Model3dStudio(): React.ReactElement {
  const [tab, setTab] = useState<string>('inspector');
  const [setupExpanded, setSetupExpanded] = useState<boolean>(true);
  const [baseMesh, setBaseMesh] = useState<TriMesh>(() => createDefaultBoxMesh(20));
  const [meshName, setMeshName] = useState<string>('default_box.stl');
  const [unit, setUnit] = useState<'mm' | 'in'>('mm');
  const [renderMode, setRenderMode] = useState<'shaded' | 'wireframe'>('shaded');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showAxes, setShowAxes] = useState<boolean>(true);
  const [camPreset, setCamPreset] = useState<'iso' | 'top' | 'front' | 'side'>('iso');
  const [scaleUniform, setScaleUniform] = useState<number>(1);
  const [rotDeg, setRotDeg] = useState<[number, number, number]>([0, 0, 0]);
  const [simplifyPct, setSimplifyPct] = useState<number>(100);
  const [measureMode, setMeasureMode] = useState<boolean>(false);
  const [pickedPts, setPickedPts] = useState<[number, number, number][]>([]);
  const [cutPlanes, setCutPlanes] = useState<CutPlaneRow[]>([
    { id: 1, name: 'Horizontal Mid-Z', nx: 0, ny: 0, nz: 1, d: 0 },
  ]);
  const [editingPlaneId, setEditingPlaneId] = useState<number | null>(null);
  const [status, setStatus] = useState<string>('Ready');
  const hostRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const previewMesh = useMemo(() => {
    const transformed = transformMesh(baseMesh, {
      scale: [scaleUniform, scaleUniform, scaleUniform],
      rotateDeg: rotDeg,
    });
    return simplifyMeshRatio(transformed, simplifyPct / 100);
  }, [baseMesh, scaleUniform, rotDeg, simplifyPct]);

  const metrics = useMemo(() => analyzeMesh(previewMesh, meshName.split('.').pop() || 'STL'), [previewMesh, meshName]);
  const unitMult = unit === 'in' ? 1 / 25.4 : 1;

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return undefined;
    const width = Math.max(320, container.clientWidth || 720);
    const height = 400;
    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return undefined;
    }
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 10000);
    scene.add(new THREE.AmbientLight(VIEWPORT_COLORS.lightWhite, 0.65));
    const key = new THREE.DirectionalLight(VIEWPORT_COLORS.lightWhite, 0.9);
    key.position.set(24, 36, 28);
    scene.add(key);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(previewMesh.vertices, 3));
    geom.setIndex(new THREE.BufferAttribute(previewMesh.indices, 1));
    geom.computeVertexNormals();
    geom.computeBoundingBox();

    const mat = new THREE.MeshStandardMaterial({
      color: VIEWPORT_COLORS.loadedMesh,
      metalness: 0.18,
      roughness: 0.45,
      wireframe: renderMode === 'wireframe',
      side: THREE.DoubleSide,
    });
    const meshObj = new THREE.Mesh(geom, mat);
    scene.add(meshObj);

    const box = geom.boundingBox ?? new THREE.Box3(new THREE.Vector3(-10, -10, -10), new THREE.Vector3(10, 10, 10));
    const center = new THREE.Vector3();
    const sz = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(sz);
    const radius = Math.max(12, sz.length() * 1.35);

    if (showGrid) {
      const grid = new THREE.GridHelper(radius * 2, 16, VIEWPORT_COLORS.gridCenter, VIEWPORT_COLORS.gridLines);
      grid.position.set(center.x, box.min.y, center.z);
      scene.add(grid);
    }
    if (showAxes) {
      scene.add(new THREE.AxesHelper(radius * 0.8));
    }

    for (const pt of pickedPts) {
      const pin = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(0.25, radius * 0.015), 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
      );
      pin.position.set(pt[0], pt[1], pt[2]);
      scene.add(pin);
    }
    if (pickedPts.length === 2) {
      const lineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(...pickedPts[0]),
        new THREE.Vector3(...pickedPts[1]),
      ]);
      scene.add(new THREE.Line(lineGeom, new THREE.LineBasicMaterial({ color: 0xf59e0b })));
    }

    let theta = camPreset === 'side' ? Math.PI / 2 : camPreset === 'front' ? 0 : Math.PI / 4;
    let phi = camPreset === 'top' ? 0.08 : camPreset === 'iso' ? Math.PI / 3 : Math.PI / 2;
    let dist = radius * 1.65;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const updateCam = (): void => {
      camera.position.set(
        center.x + dist * Math.sin(phi) * Math.cos(theta),
        center.y + dist * Math.cos(phi),
        center.z + dist * Math.sin(phi) * Math.sin(theta),
      );
      camera.lookAt(center);
      renderer?.render(scene, camera);
    };
    updateCam();

    const raycaster = new THREE.Raycaster();
    const domEl = renderer.domElement;
    const onDown = (ev: PointerEvent): void => {
      if (measureMode) {
        const rect = domEl.getBoundingClientRect();
        const ndc = new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObject(meshObj);
        if (hits[0]) {
          const p = hits[0].point;
          setPickedPts((prev) => (prev.length >= 2 ? [[p.x, p.y, p.z]] : [...prev, [p.x, p.y, p.z]]));
        }
        return;
      }
      dragging = true;
      lastX = ev.clientX;
      lastY = ev.clientY;
    };
    const onMove = (ev: PointerEvent): void => {
      if (!dragging) return;
      theta -= (ev.clientX - lastX) * 0.01;
      phi = Math.max(0.08, Math.min(Math.PI - 0.08, phi - (ev.clientY - lastY) * 0.01));
      lastX = ev.clientX;
      lastY = ev.clientY;
      updateCam();
    };
    const onUp = (): void => { dragging = false; };
    const onWheel = (ev: WheelEvent): void => {
      ev.preventDefault();
      dist = Math.max(2, dist * (ev.deltaY > 0 ? 1.1 : 0.9));
      updateCam();
    };

    domEl.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    domEl.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      domEl.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      domEl.removeEventListener('wheel', onWheel);
      geom.dispose();
      mat.dispose();
      renderer?.dispose();
    };
  }, [previewMesh, renderMode, showGrid, showAxes, camPreset, measureMode, pickedPts]);

  const onMeshFile = async (file: File): Promise<void> => {
    const buf = new Uint8Array(await file.arrayBuffer());
    setMeshName(file.name);
    setBaseMesh(parseMeshBytes(buf, file.name));
    setScaleUniform(1);
    setRotDeg([0, 0, 0]);
    setSimplifyPct(100);
    setPickedPts([]);
    setStatus(`Loaded ${file.name}.`);
  };

  const measureDist =
    pickedPts.length === 2
      ? Math.hypot(
          pickedPts[1][0] - pickedPts[0][0],
          pickedPts[1][1] - pickedPts[0][1],
          pickedPts[1][2] - pickedPts[0][2],
        )
      : null;

  return (
    <ToolPageTemplate
      toolId="model3d"
      tabs={TABS}
      activeTab={tab}
      onTabChange={setTab}
      setupExpanded={setupExpanded}
      onToggleSetup={() => setSetupExpanded((s) => !s)}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".stl,.obj,.ply,.step,.stp,.iges,.igs"
        aria-label="Open 3D model file"
        data-testid="model3d.file_input"
        hidden
        onChange={(ev) => {
          const f = ev.target.files?.[0];
          if (f) void onMeshFile(f);
          ev.target.value = '';
        }}
      />

      {setupExpanded ? (
        <div className="workbench-body">
          <div className="editor-pane-header toolbar-bar">
            <div className="topbar-left">
              <button type="button" className="btn btn-primary btn-sm" data-testid="model3d.open_btn" onClick={() => fileInputRef.current?.click()}>
                <FossIcon name="folder" size={14} />
                <span>Open 3D Model</span>
              </button>
              <span className="tile-desc">{meshName}</span>
            </div>
            <div className="topbar-right">
              <button
                type="button"
                className="btn btn-sm"
                data-testid="model3d.center_btn"
                onClick={() => {
                  setBaseMesh(transformMesh(previewMesh, { center: true, ground: true }));
                  setScaleUniform(1);
                  setRotDeg([0, 0, 0]);
                  setSimplifyPct(100);
                  setStatus('Centered and grounded model on origin.');
                }}
              >
                Center Origin
              </button>
              <button
                type="button"
                className="btn btn-sm"
                data-testid="model3d.watertight_btn"
                onClick={() => {
                  const baked = makeWatertightSolid(previewMesh);
                  setBaseMesh(baked);
                  setScaleUniform(1);
                  setRotDeg([0, 0, 0]);
                  setSimplifyPct(100);
                  setStatus('Repaired vertices and stitched boundary holes (Watertight Solid).');
                }}
              >
                Watertight Solid
              </button>
              <MoreOptionsMenu label="Save Model...">
                <button
                  type="button"
                  className="btn btn-sm"
                  data-testid="model3d.save_stl"
                  onClick={() => downloadBytes(exportBinaryStl(previewMesh), `${meshName.replace(/\.[^.]+$/, '')}_edited.stl`, 'application/octet-stream')}
                >
                  Save Binary STL
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  data-testid="model3d.save_obj"
                  onClick={() => downloadText(exportObjText(previewMesh), `${meshName.replace(/\.[^.]+$/, '')}_edited.obj`, 'text/plain')}
                >
                  Save OBJ
                </button>
                {isTauriDesktop() ? (
                  <button type="button" className="btn btn-sm" data-testid="model3d.cad_status_btn" onClick={() => void callApi('model3d_cad_status', {})}>
                    Check OpenCASCADE BREP
                  </button>
                ) : null}
              </MoreOptionsMenu>
            </div>
          </div>

          {tab === 'inspector' ? (
            <div className="model3d-topbar" data-testid="model3d.inspector_panel">
              <div className="model3d-panel">
                <div className="editor-pane-header">
                  <strong>Geometry</strong>
                  <select value={unit} onChange={(e) => setUnit(e.target.value as 'mm' | 'in')} aria-label="Geometry unit" className="select select-sm" data-testid="model3d.unit_select">
                    <option value="mm">mm</option>
                    <option value="in">in</option>
                  </select>
                </div>
                <span className="tile-desc">Faces: {metrics.faces.toLocaleString()} | WT: {metrics.watertight ? 'Yes' : `Open (${metrics.openBoundaryEdges})`}</span>
                <span className="tile-desc">Area: {metrics.surfaceArea} | Vol: {metrics.signedVolume}</span>
                <span className="tile-desc" data-testid="model3d.size_readout">
                  Size: {(metrics.size[0] * unitMult).toFixed(2)} x {(metrics.size[1] * unitMult).toFixed(2)} x {(metrics.size[2] * unitMult).toFixed(2)} {unit}
                </span>
              </div>

              <div className="model3d-panel">
                <strong>Scale (Live Auto-Apply)</strong>
                <NumericField id="model3d.scale" ariaLabel="Uniform Scale" step={0.1} min={0.05} max={100} value={scaleUniform} onChange={setScaleUniform} />
                <div className="home-filters-row">
                  <button type="button" className="btn btn-ghost btn-sm" data-testid="model3d.scale_in_mm" onClick={() => setScaleUniform((s) => Number((s * 25.4).toFixed(3)))}>In to Mm (x25.4)</button>
                  <button type="button" className="btn btn-ghost btn-sm" data-testid="model3d.scale_mm_in" onClick={() => setScaleUniform((s) => Number((s / 25.4).toFixed(4)))}>Mm to In (/25.4)</button>
                </div>
              </div>

              <div className="model3d-panel">
                <strong>Rotate Model (deg)</strong>
                <div className="home-filters-row">
                  <NumericField id="model3d.rotx" ariaLabel="Rotate X deg" step={15} min={-360} max={360} value={rotDeg[0]} onChange={(v) => setRotDeg([v, rotDeg[1], rotDeg[2]])} />
                  <NumericField id="model3d.roty" ariaLabel="Rotate Y deg" step={15} min={-360} max={360} value={rotDeg[1]} onChange={(v) => setRotDeg([rotDeg[0], v, rotDeg[2]])} />
                  <NumericField id="model3d.rotz" ariaLabel="Rotate Z deg" step={15} min={-360} max={360} value={rotDeg[2]} onChange={(v) => setRotDeg([rotDeg[0], rotDeg[1], v])} />
                </div>
              </div>

              <div className="model3d-panel">
                <strong>Simplify Mesh ({simplifyPct}%)</strong>
                <input type="range" min="10" max="100" step="5" value={simplifyPct} aria-label="Simplify mesh percentage" data-testid="model3d.simplify_slider" onChange={(e) => setSimplifyPct(Number(e.target.value))} />
                <span className="tile-desc">Live target: {metrics.faces.toLocaleString()} faces</span>
              </div>

              <div className="model3d-panel">
                <div className="editor-pane-header">
                  <strong>Measure</strong>
                  <span className="badge">{measureDist !== null ? `${measureDist.toFixed(2)} mm` : `${pickedPts.length}/2 pts`}</span>
                </div>
                <div className="home-filters-row">
                  <button type="button" className={`btn btn-sm${measureMode ? ' btn-primary' : ''}`} data-testid="model3d.measure_btn" onClick={() => setMeasureMode((m) => !m)}>
                    {measureMode ? 'Picking Points...' : 'Measure 2 Pts'}
                  </button>
                  {pickedPts.length > 0 ? (
                    <button type="button" className="btn btn-sm" data-testid="model3d.clear_measure_btn" onClick={() => setPickedPts([])}>
                      Clear Points
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {tab === 'cut_plane' ? (
            <div className="editor-pane">
              <div className="editor-pane-header">
                <strong>Section Cut Planes</strong>
                <span className="tile-desc">{status}</span>
              </div>
              {cutPlanes.map((cp) => (
                <div key={cp.id} className="toolbar-bar" style={{ justifyContent: 'space-between' }}>
                  <span><strong>{cp.name}</strong>: Normal [{cp.nx}, {cp.ny}, {cp.nz}], Offset d={cp.d}</span>
                  <div className="topbar-left">
                    <button type="button" data-testid={`model3d.plane_edit_${cp.id}`} className="btn btn-sm" onClick={() => setEditingPlaneId(editingPlaneId === cp.id ? null : cp.id)}>
                      <FossIcon name="edit" size={13} />
                      <span>{editingPlaneId === cp.id ? 'Done' : 'Edit Plane'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`model3d.plane_slice_${cp.id}`}
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setBaseMesh(sliceMeshByPlane(previewMesh, cp));
                        setScaleUniform(1);
                        setRotDeg([0, 0, 0]);
                        setSimplifyPct(100);
                        setStatus(`Sliced mesh by ${cp.name}.`);
                      }}
                    >
                      Slice
                    </button>
                  </div>
                  {editingPlaneId === cp.id ? (
                    <div className="home-filters-row" style={{ width: '100%' }}>
                      <NumericField id={`cp.nx.${cp.id}`} ariaLabel="Normal X" value={cp.nx} step={0.5} onChange={(v) => setCutPlanes((p) => p.map((r) => (r.id === cp.id ? { ...r, nx: v } : r)))} />
                      <NumericField id={`cp.ny.${cp.id}`} ariaLabel="Normal Y" value={cp.ny} step={0.5} onChange={(v) => setCutPlanes((p) => p.map((r) => (r.id === cp.id ? { ...r, ny: v } : r)))} />
                      <NumericField id={`cp.nz.${cp.id}`} ariaLabel="Normal Z" value={cp.nz} step={0.5} onChange={(v) => setCutPlanes((p) => p.map((r) => (r.id === cp.id ? { ...r, nz: v } : r)))} />
                      <NumericField id={`cp.d.${cp.id}`} ariaLabel="Offset d" value={cp.d} step={1} onChange={(v) => setCutPlanes((p) => p.map((r) => (r.id === cp.id ? { ...r, d: v } : r)))} />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {tab === 'export' ? (
            <div className="editor-pane">
              <strong>Export &amp; CAD Conversion</strong>
              <p className="tile-desc">Export processed mesh to binary STL/OBJ in-browser, or use Desktop OpenCASCADE for STEP/IGES solids.</p>
              <div className="home-filters-row">
                <button type="button" className="btn btn-primary btn-sm" data-testid="model3d.export_stl_btn" onClick={() => downloadBytes(exportBinaryStl(previewMesh), `${meshName.replace(/\.[^.]+$/, '')}_edited.stl`, 'application/octet-stream')}>Download Binary STL</button>
                <button type="button" className="btn btn-sm" data-testid="model3d.export_obj_btn" onClick={() => downloadText(exportObjText(previewMesh), `${meshName.replace(/\.[^.]+$/, '')}_edited.obj`, 'text/plain')}>Download OBJ</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="model3d-viewport-wrapper">
        <div className="model3d-viewport-bar">
          <button type="button" className="btn btn-ghost btn-sm" data-testid="model3d.cam_reset" onClick={() => setCamPreset('iso')}>Iso View</button>
          <button type="button" className="btn btn-ghost btn-sm" data-testid="model3d.cam_top" onClick={() => setCamPreset('top')}>Top</button>
          <button type="button" className="btn btn-ghost btn-sm" data-testid="model3d.cam_front" onClick={() => setCamPreset('front')}>Front</button>
          <button type="button" className="btn btn-ghost btn-sm" data-testid="model3d.cam_side" onClick={() => setCamPreset('side')}>Side</button>
          <button type="button" data-testid="model3d.shaded_btn" className={`btn btn-sm${renderMode === 'shaded' ? ' btn-primary' : ''}`} onClick={() => setRenderMode('shaded')}>Shaded</button>
          <button type="button" data-testid="model3d.wireframe_btn" className={`btn btn-sm${renderMode === 'wireframe' ? ' btn-primary' : ''}`} onClick={() => setRenderMode('wireframe')}>Wireframe</button>
          <label className="topbar-left" style={{ fontSize: '0.78rem' }}>
            <input type="checkbox" data-testid="model3d.axes_chk" checked={showAxes} onChange={(e) => setShowAxes(e.target.checked)} /> Axes
          </label>
          <label className="topbar-left" style={{ fontSize: '0.78rem' }}>
            <input type="checkbox" data-testid="model3d.grid_btn" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} /> Grid
          </label>
          <span className="tile-desc" style={{ marginLeft: 'auto' }}>{status}</span>
        </div>
        <div ref={hostRef} className="model3d-canvas-host" data-testid="model3d.viewport" />
      </div>
    </ToolPageTemplate>
  );
}
