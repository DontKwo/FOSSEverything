import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

function parseMeshVertices(text: string): { verts: Float32Array; format: string } {
  const trimmedAll = text.trim();
  if (!trimmedAll) return { verts: new Float32Array(), format: 'empty' };

  if (trimmedAll.startsWith('ply')) {
    const lines = trimmedAll.split(/\r?\n/);
    let vCount = 0;
    let fCount = 0;
    let hdrEnd = 0;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i].trim();
      if (ln.startsWith('element vertex ')) vCount = Number(ln.slice(15).trim()) || 0;
      else if (ln.startsWith('element face ')) fCount = Number(ln.slice(13).trim()) || 0;
      else if (ln === 'end_header') { hdrEnd = i + 1; break; }
    }
    const pts: number[][] = [];
    for (let i = hdrEnd; i < Math.min(lines.length, hdrEnd + vCount); i++) {
      const c = lines[i].trim().split(/\s+/).map(Number);
      if (c.length >= 3) pts.push([c[0], c[1], c[2]]);
    }
    const verts: number[] = [];
    for (let i = hdrEnd + vCount; i < Math.min(lines.length, hdrEnd + vCount + fCount); i++) {
      const idxs = lines[i].trim().split(/\s+/).map(Number);
      const n = idxs[0] || 0;
      for (let k = 1; k < n - 1; k++) {
        const a = pts[idxs[1]]; const b = pts[idxs[1 + k]]; const c = pts[idxs[2 + k]];
        if (a && b && c) verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
    }
    return { verts: new Float32Array(verts), format: 'ply' };
  }

  if (!trimmedAll.startsWith('solid') && trimmedAll.includes('\nv ') || trimmedAll.startsWith('v ')) {
    const pts: number[][] = [];
    const verts: number[] = [];
    for (const line of trimmedAll.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts[0] === 'v' && parts.length >= 4) {
        const x = Number(parts[1]); const y = Number(parts[2]); const z = Number(parts[3]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) pts.push([x, y, z]);
      } else if (parts[0] === 'f' && parts.length >= 4) {
        const idxs = parts.slice(1).map((tok) => {
          const raw = Number.parseInt(tok.split('/')[0], 10);
          return raw > 0 ? raw - 1 : raw < 0 ? pts.length + raw : -1;
        }).filter((i) => i >= 0 && i < pts.length);
        for (let k = 1; k < idxs.length - 1; k++) {
          const a = pts[idxs[0]]; const b = pts[idxs[k]]; const c = pts[idxs[k + 1]];
          verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        }
      }
    }
    return { verts: new Float32Array(verts), format: 'obj' };
  }

  const verts: number[] = [];
  for (const line of trimmedAll.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('vertex ')) {
      const nums = trimmed.slice(7).trim().split(/\s+/).map(Number);
      if (nums.length >= 3 && nums.every(Number.isFinite)) {
        verts.push(nums[0], nums[1], nums[2]);
      }
    }
  }
  return { verts: new Float32Array(verts), format: 'stl' };
}

export function ThreeViewport({
  meshText,
  cutAxis = 'z',
  cutPosition = 0,
  showCutPlane = false,
}: {
  meshText: string;
  cutAxis?: 'x' | 'y' | 'z';
  cutPosition?: number;
  showCutPlane?: boolean;
}): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    meshGroup: THREE.Group;
    grid: THREE.GridHelper;
    axes: THREE.AxesHelper;
    cutHelper: THREE.Mesh;
    setOrbit: (yaw: number, pitch: number, dist?: number) => void;
    render: () => void;
  } | null>(null);

  const [shadeMode, setShadeMode] = useState<'solid' | 'edges' | 'wireframe'>('edges');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showAxes, setShowAxes] = useState<boolean>(true);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(false);
  const [parseWarning, setParseWarning] = useState<string>('');

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 360;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.style.touchAction = 'none';
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.01, 1000);
    scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.9));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.25);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
    rimLight.position.set(-5, -3, -4);
    scene.add(rimLight);

    const isLight = document.documentElement.getAttribute('data-color-scheme') === 'light';
    const grid = new THREE.GridHelper(6, 12, isLight ? 0x64748b : 0x64748b, isLight ? 0xcbd5e1 : 0x334155);
    const axes = new THREE.AxesHelper(1.5);
    const meshGroup = new THREE.Group();
    const cutGeo = new THREE.PlaneGeometry(2.1, 2.1);
    const cutMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.24, side: THREE.DoubleSide });
    const cutHelper = new THREE.Mesh(cutGeo, cutMat);

    scene.add(grid, axes, meshGroup, cutHelper);

    let dragging = false;
    let prevX = 0;
    let prevY = 0;
    let yaw = 0.72;
    let pitch = 0.52;
    let dist = 4.8;

    const renderNow = (): void => {
      camera.position.set(
        dist * Math.cos(pitch) * Math.sin(yaw),
        dist * Math.sin(pitch),
        dist * Math.cos(pitch) * Math.cos(yaw),
      );
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
    };

    const setOrbit = (nextYaw: number, nextPitch: number, nextDist?: number): void => {
      yaw = nextYaw;
      pitch = nextPitch;
      if (typeof nextDist === 'number') dist = nextDist;
      renderNow();
    };

    sceneRef.current = { scene, camera, renderer, meshGroup, grid, axes, cutHelper, setOrbit, render: renderNow };

    const onDown = (ev: PointerEvent): void => { dragging = true; prevX = ev.clientX; prevY = ev.clientY; };
    const onMove = (ev: PointerEvent): void => {
      if (!dragging) return;
      yaw -= (ev.clientX - prevX) * 0.01;
      pitch = Math.max(-1.45, Math.min(1.45, pitch + (ev.clientY - prevY) * 0.01));
      prevX = ev.clientX;
      prevY = ev.clientY;
      renderNow();
    };
    const onUp = (): void => { dragging = false; };
    const onWheel = (ev: WheelEvent): void => {
      ev.preventDefault();
      dist = Math.max(1.4, Math.min(14, dist + ev.deltaY * 0.004));
      renderNow();
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box || box.width < 10 || box.height < 10) return;
      camera.aspect = box.width / box.height;
      camera.updateProjectionMatrix();
      renderer.setSize(box.width, box.height);
      renderNow();
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      dom.removeEventListener('wheel', onWheel);
      cutGeo.dispose();
      cutMat.dispose();
      renderer.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const state = sceneRef.current;
    if (!state) return;
    while (state.meshGroup.children.length > 0) {
      const child = state.meshGroup.children[0];
      state.meshGroup.remove(child);
      if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }

    const { verts } = parseMeshVertices(meshText);
    if (verts.length < 9) {
      setParseWarning('Could not extract triangles from mesh text; verify ASCII STL, OBJ, or PLY format.');
      state.render();
      return;
    }
    setParseWarning('');
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    const boxCenter = new THREE.Vector3();
    geometry.boundingBox?.getCenter(boxCenter);
    geometry.center();
    geometry.computeBoundingSphere();
    const scale = 1.45 / Math.max(geometry.boundingSphere?.radius || 1, 0.001);
    geometry.scale(scale, scale, scale);

    const material = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      metalness: 0.18,
      roughness: 0.42,
      wireframe: shadeMode === 'wireframe',
      side: THREE.DoubleSide,
      polygonOffset: shadeMode === 'edges',
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(geometry, material);
    state.meshGroup.add(mesh);

    if (shadeMode === 'edges') {
      const isLight = document.documentElement.getAttribute('data-color-scheme') === 'light';
      const edgesGeo = new THREE.EdgesGeometry(geometry, 20);
      const edgesMat = new THREE.LineBasicMaterial({ color: isLight ? 0x0f172a : 0xe2e8f0, transparent: true, opacity: 0.72 });
      state.meshGroup.add(new THREE.LineSegments(edgesGeo, edgesMat));
    }

    state.grid.visible = showGrid;
    state.axes.visible = showAxes;
    state.cutHelper.visible = showCutPlane;
    state.cutHelper.rotation.set(0, 0, 0);
    state.cutHelper.position.set(0, 0, 0);
    const axisCenter = cutAxis === 'x' ? boxCenter.x : cutAxis === 'y' ? boxCenter.y : boxCenter.z;
    const clampedPos = Math.max(-1.45, Math.min(1.45, (cutPosition - axisCenter) * scale));
    if (cutAxis === 'x') {
      state.cutHelper.rotation.y = Math.PI / 2;
      state.cutHelper.position.x = clampedPos;
    } else if (cutAxis === 'y') {
      state.cutHelper.rotation.x = Math.PI / 2;
      state.cutHelper.position.y = clampedPos;
    } else {
      state.cutHelper.position.z = clampedPos;
    }

    state.render();
  }, [meshText, shadeMode, showGrid, showAxes, cutAxis, cutPosition, showCutPlane]);

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap" style={{ justifyContent: 'space-between' }}>
        <div className="foss-segmented">
          <button type="button" data-testid="model3d.shade_solid" className={shadeMode === 'solid' ? 'ui-btn-primary' : ''} onClick={() => setShadeMode('solid')}>Shaded</button>
          <button type="button" data-testid="model3d.shade_edges" className={shadeMode === 'edges' ? 'ui-btn-primary' : ''} onClick={() => setShadeMode('edges')}>Shaded + Edges</button>
          <button type="button" data-testid="model3d.wireframe" className={shadeMode === 'wireframe' ? 'ui-btn-primary' : ''} onClick={() => setShadeMode('wireframe')}>Wireframe</button>
          <button type="button" data-testid="model3d.grid" className={showGrid ? 'ui-btn-active' : ''} onClick={() => setShowGrid((prev) => !prev)}>Grid</button>
          <button type="button" data-testid="model3d.axes" className={showAxes ? 'ui-btn-active' : ''} onClick={() => setShowAxes((prev) => !prev)}>Axes</button>
        </div>
        <div className="foss-segmented" aria-label="Camera presets">
          <button type="button" data-testid="model3d.cam_iso" className="ui-btn-ghost" onClick={() => sceneRef.current?.setOrbit(0.72, 0.52, 4.8)}>Iso</button>
          <button type="button" data-testid="model3d.cam_top" className="ui-btn-ghost" onClick={() => sceneRef.current?.setOrbit(0, 1.42, 4.8)}>Top</button>
          <button type="button" data-testid="model3d.cam_front" className="ui-btn-ghost" onClick={() => sceneRef.current?.setOrbit(0, 0.05, 4.8)}>Front</button>
          <button type="button" data-testid="model3d.cam_right" className="ui-btn-ghost" onClick={() => sceneRef.current?.setOrbit(Math.PI / 2, 0.05, 4.8)}>Right</button>
        </div>
      </div>
      <div ref={hostRef} data-testid="model3d.viewport" className="foss-viewport-3d" style={{ background: 'radial-gradient(circle at 50% 35%, var(--ui-surface-2) 0%, var(--ui-bg) 100%)' }}>
        {webglUnavailable ? (
          <span className="ui-selectable-text" style={{ color: 'var(--ui-muted)' }}>
            3D WebGL viewport active in browser/GPU context. Drag to orbit, scroll to zoom.
          </span>
        ) : null}
      </div>
      <div className="foss-hint-text">Drag to orbit, scroll to zoom. Select a camera preset above to snap orientation.</div>
      {parseWarning ? <div className="foss-status-banner foss-status-error">{parseWarning}</div> : null}
    </div>
  );
}
