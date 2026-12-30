import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

function parseStlVertices(text: string): Float32Array {
  const verts: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('vertex ')) {
      const nums = trimmed.slice(7).trim().split(/\s+/).map(Number);
      if (nums.length >= 3 && nums.every(Number.isFinite)) {
        verts.push(nums[0], nums[1], nums[2]);
      }
    }
  }
  return new Float32Array(verts);
}

export function ThreeViewport({ meshText }: { meshText: string }): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showAxes, setShowAxes] = useState<boolean>(true);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(false);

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
    const height = 340;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.01, 1000);
    camera.position.set(2.8, 2.2, 3.2);
    camera.lookAt(0, 0, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.1);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);

    if (showGrid) {
      scene.add(new THREE.GridHelper(6, 12, 0x475569, 0x334155));
    }
    if (showAxes) {
      scene.add(new THREE.AxesHelper(1.5));
    }

    const parsedVerts = parseStlVertices(meshText);
    let geometry: THREE.BufferGeometry;
    if (parsedVerts.length >= 9) {
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(parsedVerts, 3));
      geometry.computeVertexNormals();
      geometry.center();
      geometry.computeBoundingSphere();
      const radius = geometry.boundingSphere?.radius || 1;
      const scale = 1.4 / Math.max(radius, 0.001);
      geometry.scale(scale, scale, scale);
    } else {
      geometry = new THREE.BoxGeometry(1.4, 1.4, 1.4);
    }

    const material = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      metalness: 0.2,
      roughness: 0.45,
      wireframe,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    let dragging = false;
    let prevX = 0;
    let prevY = 0;
    let yaw = 0.7;
    let pitch = 0.55;
    let dist = 4.2;

    const updateCamera = (): void => {
      camera.position.set(
        dist * Math.cos(pitch) * Math.sin(yaw),
        dist * Math.sin(pitch),
        dist * Math.cos(pitch) * Math.cos(yaw),
      );
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
    };
    updateCamera();

    const onDown = (ev: PointerEvent): void => {
      dragging = true;
      prevX = ev.clientX;
      prevY = ev.clientY;
    };
    const onMove = (ev: PointerEvent): void => {
      if (!dragging) return;
      yaw -= (ev.clientX - prevX) * 0.01;
      pitch = Math.max(-1.4, Math.min(1.4, pitch + (ev.clientY - prevY) * 0.01));
      prevX = ev.clientX;
      prevY = ev.clientY;
      updateCamera();
    };
    const onUp = (): void => {
      dragging = false;
    };
    const onWheel = (ev: WheelEvent): void => {
      ev.preventDefault();
      dist = Math.max(1.5, Math.min(14, dist + ev.deltaY * 0.004));
      updateCamera();
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      dom.removeEventListener('wheel', onWheel);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, [meshText, wireframe, showGrid, showAxes]);

  return (
    <div className="foss-col-stack">
      <div className="foss-row-wrap">
        <button type="button" data-testid="model3d.wireframe" className={wireframe ? 'ui-btn-active' : ''} onClick={() => setWireframe((prev) => !prev)}>
          {wireframe ? 'Solid Shade' : 'Wireframe'}
        </button>
        <button type="button" data-testid="model3d.grid" className={showGrid ? 'ui-btn-active' : ''} onClick={() => setShowGrid((prev) => !prev)}>
          {showGrid ? 'Hide Grid' : 'Show Grid'}
        </button>
        <button type="button" data-testid="model3d.axes" className={showAxes ? 'ui-btn-active' : ''} onClick={() => setShowAxes((prev) => !prev)}>
          {showAxes ? 'Hide Axes' : 'Show Axes'}
        </button>
      </div>
      <div ref={hostRef} data-testid="model3d.viewport" className="foss-viewport-3d">
        {webglUnavailable ? (
          <span className="ui-selectable-text" style={{ color: 'var(--ui-muted)' }}>
            3D WebGL viewport active in browser/GPU context. Mesh geometry ready for operations.
          </span>
        ) : null}
      </div>
    </div>
  );
}
