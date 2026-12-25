import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import * as THREE from 'three';
import { MoreOptionsMenu, NumericField, StyledDropzone } from '@dontkwo/astryx-ui';
import { ToolWorkspace } from '../../components/ToolWorkspace';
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
import { fossStyles } from '../../styles';

interface CutPlaneRow {
  id: number;
  name: string;
  nx: number;
  ny: number;
  nz: number;
  d: number;
}

export default function Model3dStudio(): React.ReactElement {
  const [baseMesh, setBaseMesh] = useState<TriMesh>(() => createDefaultBoxMesh(20));
  const [meshName, setMeshName] = useState<string>('default_box.stl');
  const [renderMode, setRenderMode] = useState<'shaded' | 'wireframe'>('shaded');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [scaleUniform, setScaleUniform] = useState<number>(1);
  const [rotDeg, setRotDeg] = useState<[number, number, number]>([0, 0, 0]);
  const [simplifyPct, setSimplifyPct] = useState<number>(100);
  const [measureMode, setMeasureMode] = useState<boolean>(false);
  const [pickedPts, setPickedPts] = useState<[number, number, number][]>([]);
  const [cutPlanes, setCutPlanes] = useState<CutPlaneRow[]>([
    { id: 1, name: 'Horizontal Mid-Z', nx: 0, ny: 0, nz: 1, d: 0 },
  ]);
  const [editingPlaneId, setEditingPlaneId] = useState<number | null>(null);
  const [status, setStatus] = useState<string>('Drop STL, OBJ, or PLY mesh to rotate, scale, simplify, repair watertight & measure offline.');
  const hostRef = useRef<HTMLDivElement | null>(null);

  const previewMesh = useMemo(() => {
    const transformed = transformMesh(baseMesh, {
      scale: [scaleUniform, scaleUniform, scaleUniform],
      rotateDeg: rotDeg,
    });
    return simplifyMeshRatio(transformed, simplifyPct / 100);
  }, [baseMesh, scaleUniform, rotDeg, simplifyPct]);

  const metrics = useMemo(() => analyzeMesh(previewMesh, meshName.split('.').pop() || 'STL'), [previewMesh, meshName]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return undefined;
    const width = Math.max(300, container.clientWidth || 640);
    const height = 340;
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

    // Visual 2-point measure pins + dashed/solid line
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

    let theta = Math.PI / 4;
    let phi = Math.PI / 3;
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
      phi = Math.max(0.1, Math.min(Math.PI - 0.1, phi - (ev.clientY - lastY) * 0.01));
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
  }, [previewMesh, renderMode, showGrid, measureMode, pickedPts]);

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
    <ToolWorkspace toolId="model3d">
      <StyledDropzone accept=".stl,.obj,.ply,.step,.stp,.iges,.igs" label="Drop STL, OBJ, or PLY mesh (or STEP/IGES on Desktop)" onSelectFile={(f) => void onMeshFile(f)} />

      <div {...stylex.props(fossStyles.rowWrap)} data-testid="model3d.inspector_panel">
        <span {...stylex.props(fossStyles.badge)}>Faces: {metrics.faces.toLocaleString()}</span>
        <span {...stylex.props(fossStyles.badge)} data-testid="model3d.size_readout">
          Size: {metrics.size[0].toFixed(2)} x {metrics.size[1].toFixed(2)} x {metrics.size[2].toFixed(2)} mm
        </span>
        <span {...stylex.props(fossStyles.badge)}>Area: {metrics.surfaceArea} mm²</span>
        <span {...stylex.props(fossStyles.badge)}>Volume: {metrics.signedVolume} mm³</span>
        <span {...stylex.props(fossStyles.badge, metrics.watertight ? fossStyles.badgeAccent : fossStyles.badgeWarn)}>
          {metrics.watertight ? 'Watertight Solid' : `Open (${metrics.openBoundaryEdges} edges)`}
        </span>
      </div>

      <div {...stylex.props(fossStyles.twoColGrid)}>
        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <NumericField id="model3d.scale" ariaLabel="Uniform Scale" step={0.1} min={0.05} max={100} value={scaleUniform} onChange={setScaleUniform} />
            <NumericField id="model3d.rotx" ariaLabel="Rotate X deg" step={15} min={-360} max={360} value={rotDeg[0]} onChange={(v) => setRotDeg([v, rotDeg[1], rotDeg[2]])} />
            <NumericField id="model3d.roty" ariaLabel="Rotate Y deg" step={15} min={-360} max={360} value={rotDeg[1]} onChange={(v) => setRotDeg([rotDeg[0], v, rotDeg[2]])} />
            <NumericField id="model3d.rotz" ariaLabel="Rotate Z deg" step={15} min={-360} max={360} value={rotDeg[2]} onChange={(v) => setRotDeg([rotDeg[0], rotDeg[1], v])} />
          </div>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <label>
              Simplify Mesh: <strong>{simplifyPct}%</strong> ({metrics.faces.toLocaleString()} faces)
              <input type="range" min="10" max="100" step="5" value={simplifyPct} data-testid="model3d.simplify_slider" onChange={(e) => setSimplifyPct(Number(e.target.value))} />
            </label>
          </div>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <button type="button" {...stylex.props(fossStyles.btn, fossStyles.btnPrimary)} data-testid="model3d.watertight_btn" onClick={() => {
              const baked = makeWatertightSolid(previewMesh);
              setBaseMesh(baked); setScaleUniform(1); setRotDeg([0, 0, 0]); setSimplifyPct(100);
              setStatus('Repaired vertices and stitched boundary holes (Make Watertight Solid).');
            }}>
              Make Watertight Solid
            </button>
            <button type="button" data-testid="model3d.center_btn" {...stylex.props(fossStyles.btn)} onClick={() => { setBaseMesh(transformMesh(previewMesh, { center: true, ground: true })); setScaleUniform(1); setRotDeg([0, 0, 0]); setSimplifyPct(100); }}>
              Center &amp; Ground
            </button>
            <button type="button" {...stylex.props(fossStyles.btn, measureMode && fossStyles.btnActive)} data-testid="model3d.measure_btn" onClick={() => setMeasureMode((m) => !m)}>
              {measureMode ? 'Picking Points...' : 'Measure 2 Pts'}
            </button>
            {pickedPts.length > 0 ? (
              <button type="button" {...stylex.props(fossStyles.btn)} data-testid="model3d.clear_measure_btn" onClick={() => setPickedPts([])}>
                Clear Points
              </button>
            ) : null}
            <MoreOptionsMenu label="Save / Export...">
              <button type="button" {...stylex.props(fossStyles.btn)} data-testid="model3d.save_stl" onClick={() => downloadBytes(exportBinaryStl(previewMesh), `${meshName.replace(/\.[^.]+$/, '')}_edited.stl`, 'application/octet-stream')}>Save Binary STL</button>
              <button type="button" {...stylex.props(fossStyles.btn)} data-testid="model3d.save_obj" onClick={() => downloadText(exportObjText(previewMesh), `${meshName.replace(/\.[^.]+$/, '')}_edited.obj`, 'text/plain')}>Save OBJ</button>
              {isTauriDesktop() ? (
                <button type="button" {...stylex.props(fossStyles.btn)} data-testid="model3d.cad_status_btn" onClick={() => void callApi('model3d_cad_status', {})}>Check OpenCASCADE BREP</button>
              ) : null}
            </MoreOptionsMenu>
          </div>
          {measureDist !== null ? <span {...stylex.props(fossStyles.badge, fossStyles.badgeAccent)}>Measured Distance: {measureDist.toFixed(3)} mm</span> : null}

          <div {...stylex.props(fossStyles.sectionStack)}>
            <strong>Cut Planes</strong>
            {cutPlanes.map((cp) => (
              <div key={cp.id} {...stylex.props(fossStyles.surfaceCard)}>
                <div {...stylex.props(fossStyles.rowBetween)}>
                  <span>{cp.name} (n=[{cp.nx},{cp.ny},{cp.nz}], d={cp.d})</span>
                  <div {...stylex.props(fossStyles.rowWrap)}>
                    <button type="button" data-testid={`model3d.plane_edit_${cp.id}`} {...stylex.props(fossStyles.btn)} onClick={() => setEditingPlaneId(editingPlaneId === cp.id ? null : cp.id)}>
                      {editingPlaneId === cp.id ? 'Done' : 'Edit'}
                    </button>
                    <button type="button" data-testid={`model3d.plane_slice_${cp.id}`} {...stylex.props(fossStyles.btn)} onClick={() => { setBaseMesh(sliceMeshByPlane(previewMesh, cp)); setScaleUniform(1); setRotDeg([0, 0, 0]); setSimplifyPct(100); setStatus(`Sliced mesh by ${cp.name}.`); }}>
                      Slice
                    </button>
                  </div>
                </div>
                {editingPlaneId === cp.id ? (
                  <div {...stylex.props(fossStyles.rowWrap)}>
                    <NumericField id={`cp.nx.${cp.id}`} ariaLabel="nx" value={cp.nx} step={0.5} onChange={(v) => setCutPlanes((p) => p.map((r) => (r.id === cp.id ? { ...r, nx: v } : r)))} />
                    <NumericField id={`cp.ny.${cp.id}`} ariaLabel="ny" value={cp.ny} step={0.5} onChange={(v) => setCutPlanes((p) => p.map((r) => (r.id === cp.id ? { ...r, ny: v } : r)))} />
                    <NumericField id={`cp.nz.${cp.id}`} ariaLabel="nz" value={cp.nz} step={0.5} onChange={(v) => setCutPlanes((p) => p.map((r) => (r.id === cp.id ? { ...r, nz: v } : r)))} />
                    <NumericField id={`cp.d.${cp.id}`} ariaLabel="offset d" value={cp.d} step={1} onChange={(v) => setCutPlanes((p) => p.map((r) => (r.id === cp.id ? { ...r, d: v } : r)))} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <span {...stylex.props(fossStyles.muted)}>{status}</span>
        </div>

        <div {...stylex.props(fossStyles.surfaceCard)}>
          <div {...stylex.props(fossStyles.rowWrap)}>
            <button type="button" data-testid="model3d.shaded_btn" {...stylex.props(fossStyles.btn, renderMode === 'shaded' && fossStyles.btnActive)} onClick={() => setRenderMode('shaded')}>Shaded</button>
            <button type="button" data-testid="model3d.wireframe_btn" {...stylex.props(fossStyles.btn, renderMode === 'wireframe' && fossStyles.btnActive)} onClick={() => setRenderMode('wireframe')}>Wireframe</button>
            <button type="button" data-testid="model3d.grid_btn" {...stylex.props(fossStyles.btn, showGrid && fossStyles.btnActive)} onClick={() => setShowGrid((g) => !g)}>Grid</button>
          </div>
          <div ref={hostRef} {...stylex.props(fossStyles.webglHost)} data-testid="model3d.viewport" />
        </div>
      </div>
    </ToolWorkspace>
  );
}
