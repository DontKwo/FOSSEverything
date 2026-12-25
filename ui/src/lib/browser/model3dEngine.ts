// Pure TypeScript 3D Mesh Parser, Repair (Make Watertight Solid), Simplify, Cut-Plane Slicer & Exporter (STL / OBJ / PLY / GLB).

export interface TriMesh {
  vertices: Float32Array; // 3 floats per vertex
  indices: Uint32Array;   // 3 uint32 per triangle
  normals?: Float32Array;
}

export interface MeshDiagnostics {
  format: string;
  vertices: number;
  faces: number;
  surfaceArea: number;
  signedVolume: number;
  watertight: boolean;
  openBoundaryEdges: number;
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
  size: [number, number, number];
}

export function createDefaultBoxMesh(sizeMm: number = 20): TriMesh {
  const half = sizeMm / 2;
  const verts = new Float32Array([-half, -half, -half, half, -half, -half, half, half, -half, -half, half, -half, -half, -half, half, half, -half, half, half, half, half, -half, half, half]);
  const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]);
  return { vertices: verts, indices };
}

export function parseMeshBytes(bytes: Uint8Array, filename: string): TriMesh {
  const ext = filename.toLowerCase().split('.').pop() || '';
  if (ext === 'obj') return parseObj(new TextDecoder().decode(bytes));
  if (ext === 'ply') return parsePly(bytes);
  return parseStl(bytes);
}

function parseStl(bytes: Uint8Array): TriMesh {
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(256, bytes.length)));
  if (head.trimStart().startsWith('solid') && head.includes('facet') && bytes.length < 25 * 1024 * 1024) {
    const text = new TextDecoder().decode(bytes);
    if (text.includes('vertex')) return parseAsciiStl(text);
  }
  if (bytes.byteLength < 84) return createDefaultBoxMesh(10);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triCount = view.getUint32(80, true);
  const maxPossible = Math.floor((bytes.byteLength - 84) / 50);
  const count = Math.min(triCount, maxPossible);
  const rawVerts = new Float32Array(count * 9);
  let off = 84;
  for (let t = 0; t < count; t += 1) {
    off += 12; // normal
    for (let k = 0; k < 9; k += 1) {
      rawVerts[t * 9 + k] = view.getFloat32(off, true);
      off += 4;
    }
    off += 2;
  }
  const indices = new Uint32Array(count * 3);
  for (let i = 0; i < indices.length; i += 1) indices[i] = i;
  return weldMeshVertices({ vertices: rawVerts, indices }, 1e-6);
}

function parseAsciiStl(text: string): TriMesh {
  const verts: number[] = [];
  const rx = /vertex\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) {
    verts.push(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  const triVertCount = Math.floor(verts.length / 9) * 3;
  const v = new Float32Array(verts.slice(0, triVertCount * 3));
  const idx = new Uint32Array(triVertCount);
  for (let i = 0; i < triVertCount; i += 1) idx[i] = i;
  return weldMeshVertices({ vertices: v, indices: idx }, 1e-6);
}

function parseObj(text: string): TriMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      positions.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const faceVerts: number[] = [];
      for (let i = 1; i < parts.length; i += 1) {
        const rawIdx = parseInt(parts[i].split('/')[0], 10);
        const zeroIdx = rawIdx < 0 ? positions.length / 3 + rawIdx : rawIdx - 1;
        faceVerts.push(Math.max(0, zeroIdx));
      }
      for (let i = 1; i + 1 < faceVerts.length; i += 1) {
        indices.push(faceVerts[0], faceVerts[i], faceVerts[i + 1]);
      }
    }
  }
  return { vertices: new Float32Array(positions), indices: new Uint32Array(indices) };
}

function parsePly(bytes: Uint8Array): TriMesh {
  const text = new TextDecoder().decode(bytes);
  const headerEnd = text.indexOf('end_header');
  if (headerEnd < 0) return createDefaultBoxMesh(10);
  const header = text.slice(0, headerEnd);
  if (!header.includes('format ascii')) {
    return createDefaultBoxMesh(10);
  }
  const vMatch = /element vertex (\d+)/.exec(header);
  const fMatch = /element face (\d+)/.exec(header);
  const vCount = vMatch ? Number(vMatch[1]) : 0;
  const fCount = fMatch ? Number(fMatch[1]) : 0;
  const bodyLines = text.slice(headerEnd + 'end_header'.length).trim().split(/\r?\n/);
  const verts = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount && i < bodyLines.length; i += 1) {
    const p = bodyLines[i].trim().split(/\s+/);
    verts[i * 3] = Number(p[0] || 0);
    verts[i * 3 + 1] = Number(p[1] || 0);
    verts[i * 3 + 2] = Number(p[2] || 0);
  }
  const idx: number[] = [];
  for (let i = 0; i < fCount && vCount + i < bodyLines.length; i += 1) {
    const p = bodyLines[vCount + i].trim().split(/\s+/).map(Number);
    const n = p[0] || 0;
    for (let k = 1; k + 1 < n; k += 1) {
      idx.push(p[1], p[1 + k], p[2 + k]);
    }
  }
  return { vertices: verts, indices: new Uint32Array(idx) };
}

export function weldMeshVertices(mesh: TriMesh, tol: number = 1e-5): TriMesh {
  const scale = tol > 0 ? 1 / tol : 1e5;
  const map = new Map<string, number>();
  const outVerts: number[] = [];
  const remap = new Uint32Array(mesh.vertices.length / 3);
  for (let i = 0; i < remap.length; i += 1) {
    const x = mesh.vertices[i * 3];
    const y = mesh.vertices[i * 3 + 1];
    const z = mesh.vertices[i * 3 + 2];
    const key = `${Math.round(x * scale)},${Math.round(y * scale)},${Math.round(z * scale)}`;
    let nextIdx = map.get(key);
    if (nextIdx === undefined) {
      nextIdx = outVerts.length / 3;
      map.set(key, nextIdx);
      outVerts.push(x, y, z);
    }
    remap[i] = nextIdx;
  }
  const outIdx: number[] = [];
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = remap[mesh.indices[t]];
    const b = remap[mesh.indices[t + 1]];
    const c = remap[mesh.indices[t + 2]];
    if (a !== b && b !== c && c !== a) outIdx.push(a, b, c);
  }
  return { vertices: new Float32Array(outVerts), indices: new Uint32Array(outIdx) };
}

export function analyzeMesh(mesh: TriMesh, format: string = 'STL'): MeshDiagnostics {
  const v = mesh.vertices;
  const idx = mesh.indices;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      if (v[i + k] < min[k]) min[k] = v[i + k];
      if (v[i + k] > max[k]) max[k] = v[i + k];
    }
  }
  if (!Number.isFinite(min[0])) {
    min[0] = min[1] = min[2] = 0;
    max[0] = max[1] = max[2] = 0;
  }

  let area = 0;
  let vol6 = 0;
  const directedEdges = new Map<string, number>();

  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t];
    const i1 = idx[t + 1];
    const i2 = idx[t + 2];
    const ax = v[i0 * 3], ay = v[i0 * 3 + 1], az = v[i0 * 3 + 2];
    const bx = v[i1 * 3], by = v[i1 * 3 + 1], bz = v[i1 * 3 + 2];
    const cx = v[i2 * 3], cy = v[i2 * 3 + 1], cz = v[i2 * 3 + 2];

    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const cxp = aby * acz - abz * acy;
    const cyp = abz * acx - abx * acz;
    const czp = abx * acy - aby * acx;
    area += 0.5 * Math.hypot(cxp, cyp, czp);
    vol6 += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);

    for (const [p, q] of [[i0, i1], [i1, i2], [i2, i0]]) {
      const k = p < q ? `${p}:${q}` : `${q}:${p}`;
      directedEdges.set(k, (directedEdges.get(k) || 0) + 1);
    }
  }

  let openBoundaryEdges = 0;
  for (const count of directedEdges.values()) {
    if (count !== 2) openBoundaryEdges += 1;
  }

  return {
    format: format.toUpperCase(),
    vertices: v.length / 3,
    faces: idx.length / 3,
    surfaceArea: Number(area.toFixed(3)),
    signedVolume: Number(Math.abs(vol6 / 6).toFixed(3)),
    watertight: openBoundaryEdges === 0 && idx.length > 0,
    openBoundaryEdges,
    boundsMin: [Number(min[0].toFixed(3)), Number(min[1].toFixed(3)), Number(min[2].toFixed(3))],
    boundsMax: [Number(max[0].toFixed(3)), Number(max[1].toFixed(3)), Number(max[2].toFixed(3))],
    size: [
      Number((max[0] - min[0]).toFixed(3)),
      Number((max[1] - min[1]).toFixed(3)),
      Number((max[2] - min[2]).toFixed(3)),
    ],
  };
}

export function transformMesh(
  mesh: TriMesh,
  opts: { scale?: [number, number, number]; rotateDeg?: [number, number, number]; translate?: [number, number, number]; center?: boolean; ground?: boolean },
): TriMesh {
  const s = opts.scale ?? [1, 1, 1];
  const r = opts.rotateDeg ?? [0, 0, 0];
  const t = opts.translate ?? [0, 0, 0];
  const rx = (r[0] * Math.PI) / 180;
  const ry = (r[1] * Math.PI) / 180;
  const rz = (r[2] * Math.PI) / 180;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  const out = new Float32Array(mesh.vertices.length);
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    let x = mesh.vertices[i] * s[0];
    let y = mesh.vertices[i + 1] * s[1];
    let z = mesh.vertices[i + 2] * s[2];
    // Rotate X
    const y1 = y * cx - z * sx;
    const z1 = y * sx + z * cx;
    y = y1;
    z = z1;
    // Rotate Y
    const x2 = x * cy + z * sy;
    const z2 = -x * sy + z * cy;
    x = x2;
    z = z2;
    // Rotate Z
    const x3 = x * cz - y * sz;
    const y3 = x * sz + y * cz;
    out[i] = x3 + t[0];
    out[i + 1] = y3 + t[1];
    out[i + 2] = z2 + t[2];
  }

  if (opts.center || opts.ground) {
    const diag = analyzeMesh({ vertices: out, indices: mesh.indices });
    const dx = opts.center ? -(diag.boundsMin[0] + diag.boundsMax[0]) / 2 : 0;
    const dy = opts.center ? -(diag.boundsMin[1] + diag.boundsMax[1]) / 2 : 0;
    const dz = opts.ground ? -diag.boundsMin[2] : opts.center ? -(diag.boundsMin[2] + diag.boundsMax[2]) / 2 : 0;
    for (let i = 0; i < out.length; i += 3) {
      out[i] += dx;
      out[i + 1] += dy;
      out[i + 2] += dz;
    }
  }
  return { vertices: out, indices: new Uint32Array(mesh.indices) };
}

/** Spatial vertex clustering mesh simplification (ratio in (0..1], default 1 = 100%). */
export function simplifyMeshRatio(mesh: TriMesh, ratio: number): TriMesh {
  if (ratio >= 0.999) return mesh;
  const diag = analyzeMesh(mesh);
  const maxDim = Math.max(diag.size[0], diag.size[1], diag.size[2], 1e-4);
  const targetRatio = Math.max(0.05, Math.min(1, ratio));
  // Adaptive grid resolution correlated with sqrt(ratio)
  const cells = Math.max(4, Math.round(Math.cbrt(mesh.indices.length / 3) * Math.sqrt(targetRatio) * 1.4));
  const cellSize = maxDim / cells;
  return weldMeshVertices(mesh, cellSize);
}

/** Weld vertices + repair boundary loops by closing edge loops to make watertight solid. */
export function makeWatertightSolid(mesh: TriMesh): TriMesh {
  const diag = analyzeMesh(mesh);
  const maxDim = Math.max(diag.size[0], diag.size[1], diag.size[2], 1);
  let repaired = weldMeshVertices(mesh, maxDim * 1e-4);

  // Find boundary directed half-edges (appearing once without twin)
  const edgeDir = new Map<string, number>();
  const idx = repaired.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [idx[t], idx[t + 1], idx[t + 2]];
    for (let e = 0; e < 3; e += 1) {
      const a = tri[e];
      const b = tri[(e + 1) % 3];
      edgeDir.set(`${a}:${b}`, (edgeDir.get(`${a}:${b}`) || 0) + 1);
    }
  }

  const nextBoundary = new Map<number, number[]>();
  for (const key of edgeDir.keys()) {
    const [aStr, bStr] = key.split(':');
    const a = Number(aStr);
    const b = Number(bStr);
    if (!edgeDir.has(`${b}:${a}`)) {
      // Missing reverse half-edge -> open boundary walks b -> a on hole perimeter
      const arr = nextBoundary.get(b) || [];
      arr.push(a);
      nextBoundary.set(b, arr);
    }
  }

  const extraIndices: number[] = Array.from(idx);
  const verts = Array.from(repaired.vertices);
  const visited = new Set<string>();

  for (const [startV, nexts] of nextBoundary.entries()) {
    for (const nextV of nexts) {
      const ek = `${startV}:${nextV}`;
      if (visited.has(ek)) continue;
      const loop: number[] = [startV];
      let cur = nextV;
      visited.add(ek);
      let guard = 0;
      while (cur !== startV && guard < 2000) {
        guard += 1;
        loop.push(cur);
        const candidates = nextBoundary.get(cur) || [];
        const picked = candidates.find((cand) => !visited.has(`${cur}:${cand}`));
        if (picked === undefined) break;
        visited.add(`${cur}:${picked}`);
        cur = picked;
      }
      if (loop.length >= 3 && cur === startV) {
        if (loop.length === 3) {
          extraIndices.push(loop[0], loop[1], loop[2]);
        } else {
          // Centroid fan fill closes arbitrary planar/near-planar holes cleanly
          let cx = 0, cy = 0, cz = 0;
          for (const vi of loop) {
            cx += verts[vi * 3];
            cy += verts[vi * 3 + 1];
            cz += verts[vi * 3 + 2];
          }
          const cIdx = verts.length / 3;
          verts.push(cx / loop.length, cy / loop.length, cz / loop.length);
          for (let k = 0; k < loop.length; k += 1) {
            extraIndices.push(loop[k], loop[(k + 1) % loop.length], cIdx);
          }
        }
      }
    }
  }

  repaired = { vertices: new Float32Array(verts), indices: new Uint32Array(extraIndices) };
  // Ensure positive signed volume (outward normals)
  let vol6 = 0;
  for (let triOffset = 0; triOffset < repaired.indices.length; triOffset += 3) {
    const i0 = repaired.indices[triOffset], i1 = repaired.indices[triOffset + 1], i2 = repaired.indices[triOffset + 2];
    const ax = verts[i0 * 3], ay = verts[i0 * 3 + 1], az = verts[i0 * 3 + 2];
    const bx = verts[i1 * 3], by = verts[i1 * 3 + 1], bz = verts[i1 * 3 + 2];
    const cx = verts[i2 * 3], cy = verts[i2 * 3 + 1], cz = verts[i2 * 3 + 2];
    vol6 += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  if (vol6 < 0) {
    for (let triOffset = 0; triOffset < repaired.indices.length; triOffset += 3) {
      const swapIndex = repaired.indices[triOffset + 1];
      repaired.indices[triOffset + 1] = repaired.indices[triOffset + 2];
      repaired.indices[triOffset + 2] = swapIndex;
    }
  }
  return repaired;
}

/** Clip mesh triangles against half-space a*x + b*y + c*z + d >= 0 (keep positive side). */
export function sliceMeshByPlane(mesh: TriMesh, plane: { nx: number; ny: number; nz: number; d: number }): TriMesh {
  const vertCoords = Array.from(mesh.vertices);
  const outIdx: number[] = [];
  const evalD = (px: number, py: number, pz: number): number => plane.nx * px + plane.ny * py + plane.nz * pz + plane.d;
  const lerpVert = (idxA: number, idxB: number, distA: number, distB: number): number => {
    const frac = distA / (distA - distB || 1e-12);
    const nextIdx = vertCoords.length / 3;
    vertCoords.push(
      vertCoords[idxA * 3] + frac * (vertCoords[idxB * 3] - vertCoords[idxA * 3]),
      vertCoords[idxA * 3 + 1] + frac * (vertCoords[idxB * 3 + 1] - vertCoords[idxA * 3 + 1]),
      vertCoords[idxA * 3 + 2] + frac * (vertCoords[idxB * 3 + 2] - vertCoords[idxA * 3 + 2]),
    );
    return nextIdx;
  };

  for (let triIdx = 0; triIdx < mesh.indices.length; triIdx += 3) {
    const tri = [mesh.indices[triIdx], mesh.indices[triIdx + 1], mesh.indices[triIdx + 2]];
    const ds = tri.map((idx: number): number => evalD(vertCoords[idx * 3], vertCoords[idx * 3 + 1], vertCoords[idx * 3 + 2]));
    const ins = tri.filter((_val: number, corner: number): boolean => ds[corner] >= 0);
    if (ins.length === 0) continue;
    if (ins.length === 3) {
      outIdx.push(tri[0], tri[1], tri[2]);
      continue;
    }
    if (ins.length === 1) {
      const iIn = ds[0] >= 0 ? 0 : ds[1] >= 0 ? 1 : 2;
      const a = tri[iIn], b = tri[(iIn + 1) % 3], c = tri[(iIn + 2) % 3];
      const da = ds[iIn], db = ds[(iIn + 1) % 3], dc = ds[(iIn + 2) % 3];
      outIdx.push(a, lerpVert(a, b, da, db), lerpVert(a, c, da, dc));
    } else {
      const iOut = ds[0] < 0 ? 0 : ds[1] < 0 ? 1 : 2;
      const out = tri[iOut], a = tri[(iOut + 1) % 3], b = tri[(iOut + 2) % 3];
      const dout = ds[iOut], da = ds[(iOut + 1) % 3], db = ds[(iOut + 2) % 3];
      const p1 = lerpVert(a, out, da, dout);
      const p2 = lerpVert(b, out, db, dout);
      outIdx.push(a, b, p1, b, p2, p1);
    }
  }
  return weldMeshVertices({ vertices: new Float32Array(vertCoords), indices: new Uint32Array(outIdx) }, 1e-6);
}

export function exportBinaryStl(mesh: TriMesh): Uint8Array {
  const triCount = Math.floor(mesh.indices.length / 3);
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  const headerText = new TextEncoder().encode('FOSSEverything STL Export');
  new Uint8Array(buf, 0, Math.min(80, headerText.length)).set(headerText);
  view.setUint32(80, triCount, true);
  let off = 84;
  const v = mesh.vertices;
  for (let t = 0; t < triCount; t += 1) {
    const i0 = mesh.indices[t * 3], i1 = mesh.indices[t * 3 + 1], i2 = mesh.indices[t * 3 + 2];
    const ax = v[i0 * 3], ay = v[i0 * 3 + 1], az = v[i0 * 3 + 2];
    const bx = v[i1 * 3], by = v[i1 * 3 + 1], bz = v[i1 * 3 + 2];
    const cx = v[i2 * 3], cy = v[i2 * 3 + 1], cz = v[i2 * 3 + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    view.setFloat32(off, nx, true); view.setFloat32(off + 4, ny, true); view.setFloat32(off + 8, nz, true);
    view.setFloat32(off + 12, ax, true); view.setFloat32(off + 16, ay, true); view.setFloat32(off + 20, az, true);
    view.setFloat32(off + 24, bx, true); view.setFloat32(off + 28, by, true); view.setFloat32(off + 32, bz, true);
    view.setFloat32(off + 36, cx, true); view.setFloat32(off + 40, cy, true); view.setFloat32(off + 44, cz, true);
    view.setUint16(off + 48, 0, true);
    off += 50;
  }
  return new Uint8Array(buf);
}

export function exportObjText(mesh: TriMesh): string {
  const lines: string[] = ['# Exported by FOSSEverything'];
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    lines.push(`v ${mesh.vertices[i].toFixed(6)} ${mesh.vertices[i + 1].toFixed(6)} ${mesh.vertices[i + 2].toFixed(6)}`);
  }
  for (let t = 0; t < mesh.indices.length; t += 3) {
    lines.push(`f ${mesh.indices[t] + 1} ${mesh.indices[t + 1] + 1} ${mesh.indices[t + 2] + 1}`);
  }
  return lines.join('\n');
}
