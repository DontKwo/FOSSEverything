import React, { useEffect, useRef, useState } from 'react';
import * as stylex from '@stylexjs/stylex';
import * as THREE from 'three';
import { VIEWPORT_COLORS } from '../lib/catalog';
import { fossStyles } from '../styles';

export interface ThreeViewportProps {
  meshBytes: Uint8Array | null;
  filename: string;
}

function buildGeometryFromBytes(bytes: Uint8Array, filename: string): THREE.BufferGeometry {
  const lower = filename.toLowerCase();
  const positions: number[] = [];

  if (lower.endsWith('.obj')) {
    const text = new TextDecoder().decode(bytes);
    const verts: number[][] = [];
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.startsWith('v ')) {
        const nums = line.slice(2).trim().split(/\s+/).map(Number);
        if (nums.length >= 3) verts.push(nums);
      } else if (line.startsWith('f ')) {
        const tokens = line.slice(2).trim().split(/\s+/);
        const idxs = tokens.map((tok: string): number => {
          const raw = Number(tok.split('/')[0]);
          return raw > 0 ? raw - 1 : verts.length + raw;
        });
        for (let triCorner = 1; triCorner < idxs.length - 1; triCorner += 1) {
          const vertA = verts[idxs[0]];
          const vertB = verts[idxs[triCorner]];
          const vertC = verts[idxs[triCorner + 1]];
          if (vertA && vertB && vertC) {
            positions.push(vertA[0], vertA[1], vertA[2], vertB[0], vertB[1], vertB[2], vertC[0], vertC[1], vertC[2]);
          }
        }
      }
    }
  } else {
    const textHead = new TextDecoder().decode(bytes.slice(0, 256));
    if (textHead.startsWith('solid') && textHead.includes('facet normal')) {
      const text = new TextDecoder().decode(bytes);
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line.startsWith('vertex')) {
          const nums = line.slice(6).trim().split(/\s+/).map(Number);
          if (nums.length >= 3) positions.push(nums[0], nums[1], nums[2]);
        }
      }
    } else if (bytes.byteLength >= 84) {
      const dataView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const count = dataView.getUint32(80, true);
      const maxCount = Math.min(count, Math.floor((bytes.byteLength - 84) / 50));
      for (let facetIdx = 0; facetIdx < maxCount; facetIdx += 1) {
        const base = 84 + facetIdx * 50;
        for (let vertexIdx = 0; vertexIdx < 3; vertexIdx += 1) {
          const off = base + 12 + vertexIdx * 12;
          positions.push(dataView.getFloat32(off, true), dataView.getFloat32(off + 4, true), dataView.getFloat32(off + 8, true));
        }
      }
    }
  }

  if (positions.length === 0) {
    return new THREE.BoxGeometry(10, 10, 10);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  geom.center();
  return geom;
}

export function ThreeViewport({ meshBytes, filename }: ThreeViewportProps): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showAxes, setShowAxes] = useState<boolean>(true);
  const [showBounds, setShowBounds] = useState<boolean>(false);
  const [viewAngle, setViewAngle] = useState<'iso' | 'top' | 'front' | 'side'>('iso');

  useEffect(() => {
    const container = hostRef.current;
    if (!container) {
      return undefined;
    }

    const width = Math.max(300, container.clientWidth || 640);
    const height = 340;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (glErr) {
      void glErr;
      return undefined;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 10000);

    const ambient = new THREE.AmbientLight(VIEWPORT_COLORS.lightWhite, 0.65);
    const key = new THREE.DirectionalLight(VIEWPORT_COLORS.lightWhite, 0.9);
    key.position.set(24, 36, 28);
    scene.add(ambient, key);

    const geom = meshBytes ? buildGeometryFromBytes(meshBytes, filename) : new THREE.BoxGeometry(10, 10, 10);
    geom.computeBoundingBox();
    const box = geom.boundingBox ?? new THREE.Box3(new THREE.Vector3(-5, -5, -5), new THREE.Vector3(5, 5, 5));
    const sizeVec = new THREE.Vector3();
    box.getSize(sizeVec);
    const radius = Math.max(10, sizeVec.length() * 1.15);

    const mat = new THREE.MeshStandardMaterial({
      color: meshBytes ? VIEWPORT_COLORS.loadedMesh : VIEWPORT_COLORS.defaultMesh,
      metalness: 0.15,
      roughness: 0.45,
      wireframe,
    });
    const mesh = new THREE.Mesh(geom, mat);
    scene.add(mesh);

    if (showGrid) {
      const grid = new THREE.GridHelper(radius * 2, 16, VIEWPORT_COLORS.gridCenter, VIEWPORT_COLORS.gridLines);
      grid.position.y = box.min.y;
      scene.add(grid);
    }
    if (showAxes) {
      scene.add(new THREE.AxesHelper(radius * 0.65));
    }
    if (showBounds) {
      scene.add(new THREE.Box3Helper(box, VIEWPORT_COLORS.boundsHelper));
    }

    const posCamera = (angle: typeof viewAngle): void => {
      if (angle === 'top') camera.position.set(0, radius * 1.5, 0.01);
      else if (angle === 'front') camera.position.set(0, 0, radius * 1.5);
      else if (angle === 'side') camera.position.set(radius * 1.5, 0, 0);
      else camera.position.set(radius, radius * 0.85, radius);
      camera.lookAt(0, 0, 0);
    };
    posCamera(viewAngle);

    let dragging = false;
    let prevX = 0;
    let prevY = 0;
    const dom = renderer.domElement;
    const onDown = (ev: PointerEvent): void => {
      dragging = true;
      prevX = ev.clientX;
      prevY = ev.clientY;
    };
    const onMove = (ev: PointerEvent): void => {
      if (!dragging) return;
      mesh.rotation.y += (ev.clientX - prevX) * 0.01;
      mesh.rotation.x += (ev.clientY - prevY) * 0.01;
      prevX = ev.clientX;
      prevY = ev.clientY;
    };
    const onUp = (): void => {
      dragging = false;
    };
    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    let rafId = 0;
    const renderLoop = (): void => {
      if (!renderer) return;
      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(renderLoop);
    };
    renderLoop();

    return () => {
      window.cancelAnimationFrame(rafId);
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      geom.dispose();
      mat.dispose();
      renderer?.dispose();
    };
  }, [meshBytes, filename, wireframe, showGrid, showAxes, showBounds, viewAngle]);

  return (
    <div {...stylex.props(fossStyles.surfaceCard)} data-testid="model3d.viewport_panel">
      <div {...stylex.props(fossStyles.rowBetween)}>
        <div {...stylex.props(fossStyles.rowWrap)}>
          {(['iso', 'top', 'front', 'side'] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              className="ui-pulse-confirm"
              aria-label={`Set ${preset} camera view`}
              {...stylex.props(fossStyles.btn, viewAngle === preset && fossStyles.btnActive)}
              data-testid={`model3d.view.${preset}`}
              onClick={() => setViewAngle(preset)}
            >
              {preset === 'iso' ? 'Reset' : preset.toUpperCase()}
            </button>
          ))}
          <button
            type="button"
            className="ui-pulse-confirm"
            aria-label="Toggle wireframe rendering"
            {...stylex.props(fossStyles.btn, wireframe && fossStyles.btnActive)}
            data-testid="model3d.wireframe_toggle"
            onClick={() => setWireframe((prevWire) => !prevWire)}
          >
            {wireframe ? 'Wireframe' : 'Shaded'}
          </button>
        </div>

        <div {...stylex.props(fossStyles.rowWrap)}>
          <label>
            <input type="checkbox" aria-label="Show coordinate axes" checked={showAxes} onChange={(ev) => setShowAxes(ev.target.checked)} data-testid="model3d.toggle_axes" /> Axes
          </label>
          <label>
            <input type="checkbox" aria-label="Show reference grid" checked={showGrid} onChange={(ev) => setShowGrid(ev.target.checked)} data-testid="model3d.toggle_grid" /> Grid
          </label>
          <label>
            <input type="checkbox" aria-label="Show bounding box" checked={showBounds} onChange={(ev) => setShowBounds(ev.target.checked)} data-testid="model3d.toggle_bounds" /> Bounds
          </label>
        </div>
      </div>

      <div
        ref={hostRef}
        data-testid="model3d.webgl_host"
        {...stylex.props(fossStyles.webglHost)}
      >
        <div {...stylex.props(fossStyles.webglFallback)} data-testid="model3d.canvas_fallback">
          3D Viewport Ready (Drop STL/OBJ or inspect default prism)
        </div>
      </div>
    </div>
  );
}
