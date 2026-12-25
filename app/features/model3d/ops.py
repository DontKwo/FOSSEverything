"""Headless domain logic for 3D model geometry: load, cut-plane, repair, scale, export.

Supports STL/OBJ/PLY/GLTF/GLB meshes and built-in STEP/IGES CAD geometry via OCP.
"""
from __future__ import annotations

import importlib.util
import logging
import os
from dataclasses import dataclass, field
from typing import Any, Literal

import numpy as np

from app.core.file_formats import normalized_format
import trimesh
from app.features.model3d import brep_backend

_TRIMESH_CACHE: Any = None


def get_trimesh() -> Any:
    # Lazily import and cache trimesh library on demand.
    global _TRIMESH_CACHE
    if _TRIMESH_CACHE is None:
        import trimesh  # noqa: 13
        _TRIMESH_CACHE = trimesh
    return _TRIMESH_CACHE

MESH_EXTENSIONS = {".stl", ".obj", ".ply", ".gltf", ".glb"}
BREP_EXTENSIONS = {".step", ".stp", ".iges", ".igs"}
MODEL3D_EXTENSIONS = MESH_EXTENSIONS | BREP_EXTENSIONS

CAD_BACKEND_ERROR = "STEP/IGES CAD backend (OCP) could not be initialized in this environment."


@dataclass
class Model3D:
    """A loaded 3D model, backed by either a trimesh mesh or an OCP BREP shape."""

    backend: Literal["mesh", "brep"]
    mesh: Any = None                 # trimesh.Trimesh, when backend == "mesh"
    shape: Any = None                # OCP TopoDS_Shape, when backend == "brep"
    source_path: str | None = None
    source_format: str | None = None
    warnings: list[str] = field(default_factory=list)
    preview_cache: Any = field(default=None, repr=False, compare=False)


def brep_backend_available() -> bool:
    """Probe for the built-in OCP CAD backend; never raises."""
    try:
        return importlib.util.find_spec("OCP") is not None
    except Exception:
        return False


def load(path: str) -> Model3D:
    """Load an STL/OBJ/PLY mesh or a STEP/IGES BREP model from *path*."""
    ext = os.path.splitext(path)[1].lower()
    if ext in BREP_EXTENSIONS:
        if not brep_backend_available():
            raise RuntimeError(CAD_BACKEND_ERROR)
        from app.features.model3d import brep_backend  # noqa: 13  # noqa: 13
        shape = brep_backend.brep_load(path)
        return Model3D(backend="brep", shape=shape, source_path=path, source_format=normalized_format(ext))
    if ext in MESH_EXTENSIONS:
        tr = get_trimesh()
        mesh = tr.load(path, force="mesh")
        return Model3D(backend="mesh", mesh=mesh, source_path=path, source_format=normalized_format(ext))
    raise ValueError(f"Unsupported 3D model format: {ext}")


def info(model: Model3D) -> dict:
    """Return volume/area/watertight/bbox/counts for *model*."""
    if model.backend == "mesh":
        mesh = model.mesh
        return {
            "backend": "mesh",
            "watertight": bool(mesh.is_watertight),
            "volume": float(mesh.volume) if mesh.is_watertight else None,
            "surface_area": float(mesh.area),
            "bbox_min": mesh.bounds[0].tolist(),
            "bbox_max": mesh.bounds[1].tolist(),
            "triangle_count": int(len(mesh.faces)),
            "vertex_count": int(len(mesh.vertices)),
        }

    from app.features.model3d import brep_backend  # noqa: 13  # noqa: 13
    from OCP.BRepGProp import BRepGProp  # noqa: 13
    from OCP.GProp import GProp_GProps  # noqa: 13

    shape = model.shape
    kind = brep_backend.brep_shape_kind(shape)
    volume = None
    if kind == "solid":
        volume_props = GProp_GProps()
        BRepGProp.VolumeProperties_s(shape, volume_props)
        volume = float(volume_props.Mass())
    surface_props = GProp_GProps()
    BRepGProp.SurfaceProperties_s(shape, surface_props)
    xmin, ymin, zmin, xmax, ymax, zmax = brep_backend.brep_bbox(shape)
    return {
        "backend": "brep",
        "watertight": kind == "solid",
        "volume": volume,
        "surface_area": float(surface_props.Mass()),
        "bbox_min": [xmin, ymin, zmin],
        "bbox_max": [xmax, ymax, zmax],
        "triangle_count": None,
        "vertex_count": None,
    }


def tessellated_preview(model: Model3D, linear_deflection: float = 0.5) -> tuple[np.ndarray, np.ndarray]:
    """Return (vertices, faces) float32/int32 numpy arrays for rendering *model*."""
    if model.backend == "mesh":
        return model.mesh.vertices.astype(np.float32), model.mesh.faces.astype(np.int32)
    if model.preview_cache is not None:
        return model.preview_cache
    from app.features.model3d import brep_backend  # noqa: 13
    verts, faces = brep_backend.brep_tessellate(model.shape, linear_deflection)
    model.preview_cache = (verts, faces)
    return verts, faces


def cut(
    model: Model3D,
    plane_point: tuple[float, float, float],
    plane_normal: tuple[float, float, float],
    cap: bool = True,
) -> tuple[Model3D, Model3D]:
    """Cut *model* with a plane, returning the two resulting pieces as new Model3D instances."""
    normal = np.array(plane_normal, dtype=float)
    norm_len = np.linalg.norm(normal)
    if norm_len == 0:
        raise ValueError("Cut plane normal cannot be a zero vector.")
    normal = normal / norm_len
    origin = np.array(plane_point, dtype=float)

    if model.backend == "mesh":
        return _mesh_cut(model, origin, normal, cap)

    from app.features.model3d import brep_backend  # noqa: 13
    piece_a_shape, piece_b_shape = brep_backend.brep_cut(model.shape, origin, normal, cap)
    warnings = list(model.warnings)
    for label, piece in (("first", piece_a_shape), ("second", piece_b_shape)):
        if not brep_backend.brep_is_valid(piece):
            warnings.append(f"The {label} cut piece failed OCCT validity checks; it may have geometric defects.")
    piece_a = Model3D(backend="brep", shape=piece_a_shape, source_format=model.source_format, warnings=warnings)
    piece_b = Model3D(backend="brep", shape=piece_b_shape, source_format=model.source_format, warnings=warnings)
    return piece_a, piece_b


def _is_empty(piece: Model3D) -> bool:
    """True if a cut plane missed *piece* entirely, leaving it with no material."""
    if piece.backend == "mesh":
        return piece.mesh is None or len(piece.mesh.faces) == 0
    if piece.shape is None:
        return True
    from app.features.model3d import brep_backend  # noqa: 13
    return brep_backend.brep_is_empty(piece.shape)


def cut_multi(
    model: Model3D,
    planes: list[tuple[tuple[float, float, float], tuple[float, float, float]]],
    cap: bool = True,
) -> list[Model3D]:
    """Cut *model* with one or more planes, returning every resulting non-empty piece.

    Each additional plane cuts every piece produced so far, so N planes yield up
    to 2**N pieces (fewer whenever a plane misses a given piece entirely).
    """
    if not planes:
        raise ValueError("At least one cutting plane is required.")
    pieces = [model]
    for origin, normal in planes:
        next_pieces = []
        for piece in pieces:
            piece_a, piece_b = cut(piece, origin, normal, cap=cap)
            next_pieces.extend(p for p in (piece_a, piece_b) if not _is_empty(p))
        pieces = next_pieces
    if not pieces:
        raise ValueError("The cutting planes removed the entire model; adjust plane placement.")
    return pieces


def _mesh_cut(model: Model3D, origin: np.ndarray, normal: np.ndarray, cap: bool) -> tuple[Model3D, Model3D]:
    mesh = model.mesh
    warnings = list(model.warnings)
    if cap and not mesh.is_watertight:
        repaired = mesh.copy()
        tr = get_trimesh()
        tr.repair.fill_holes(repaired)
        tr.repair.fix_normals(repaired)
        if repaired.is_watertight:
            mesh = repaired
            warnings.append("Source mesh was not watertight; holes were auto-repaired before capping.")
        else:
            warnings.append("Source mesh is not watertight and could not be auto-repaired; the cap may be incomplete.")

    def _slice(sign: float) -> Any:
        try:
            return mesh.slice_plane(origin, normal * sign, cap=cap)
        except Exception:
            return mesh.slice_plane(origin, normal * sign, cap=False)

    piece_a = _slice(1.0)
    piece_b = _slice(-1.0)
    return (
        Model3D(backend="mesh", mesh=piece_a, source_format=model.source_format, warnings=warnings),
        Model3D(backend="mesh", mesh=piece_b, source_format=model.source_format, warnings=warnings),
    )


def repair(model: Model3D) -> Model3D:
    """Fill holes, remove duplicate/degenerate faces, and fix normals on a mesh model."""
    if model.backend != "mesh":
        raise ValueError("Repair is only available for mesh (STL/OBJ/PLY) models.")
    mesh = model.mesh.copy()
    tr = get_trimesh()
    tr.repair.fill_holes(mesh)
    mesh.update_faces(mesh.unique_faces())
    mesh.update_faces(mesh.nondegenerate_faces())
    tr.repair.fix_normals(mesh)
    return Model3D(backend="mesh", mesh=mesh, source_path=model.source_path, source_format=model.source_format, warnings=list(model.warnings))


def make_watertight(model: Model3D) -> Model3D:
    """Convert and repair a model into a watertight closed solid mesh."""
    tr = get_trimesh()
    warnings = list(model.warnings)
    if model.backend == "brep":
        verts, faces = tessellated_preview(model)
        mesh = tr.Trimesh(vertices=verts, faces=faces, process=True)
        warnings.append("Tessellated BREP solid into triangle mesh for watertight solid conversion.")
    else:
        mesh = model.mesh.copy()

    mesh.merge_vertices()
    mesh.update_faces(mesh.unique_faces())
    mesh.update_faces(mesh.nondegenerate_faces())
    mesh.remove_unreferenced_vertices()
    tr.repair.fill_holes(mesh)
    tr.repair.fix_winding(mesh)
    tr.repair.fix_inversion(mesh)
    tr.repair.fix_normals(mesh)

    if not mesh.is_watertight:
        # Voxel solid remesh fallback closes larger gaps/open shells into a manifold solid.
        try:
            extents = np.maximum(mesh.bounds[1] - mesh.bounds[0], 1e-6)
            pitch = float(np.max(extents)) / 64.0
            vox = mesh.voxelized(pitch=pitch).fill()
            solid = vox.marching_cubes
            if len(solid.faces) > 0:
                solid.apply_transform(vox.transform)
                tr.repair.fix_normals(solid)
                if solid.is_watertight:
                    mesh = solid
                    warnings.append("Closed open shell via solid voxel reconstruction.")
        except Exception as exc:
            logging.getLogger(__name__).debug("Voxel watertight fallback skipped: %s", exc)

    if not mesh.is_watertight:
        # Final manifold hull fallback if shell cannot be closed by hole filling or voxel fill.
        try:
            hull = mesh.convex_hull
            if hull is not None and hull.is_watertight and len(hull.faces) > 0:
                mesh = hull
                warnings.append("Applied watertight convex hull closure on open shell.")
        except Exception as exc:
            logging.getLogger(__name__).debug("Convex hull closure skipped: %s", exc)

    return Model3D(backend="mesh", mesh=mesh, source_path=model.source_path, source_format=model.source_format, warnings=warnings)


def scale(model: Model3D, factor_x: float, factor_y: float | None = None, factor_z: float | None = None) -> Model3D:
    """Scale *model* by the given per-axis factors (uniform if only factor_x is given)."""
    fy = factor_y if factor_y is not None else factor_x
    fz = factor_z if factor_z is not None else factor_x
    if model.backend == "mesh":
        mesh = model.mesh.copy()
        mesh.apply_scale((factor_x, fy, fz))
        return Model3D(backend="mesh", mesh=mesh, source_path=model.source_path, source_format=model.source_format, warnings=list(model.warnings))
    if fy != factor_x or fz != factor_x:
        raise ValueError("Non-uniform scale is only supported for mesh (STL/OBJ/PLY) models.")
    from app.features.model3d import brep_backend  # noqa: 13
    shape = brep_backend.brep_scale(model.shape, factor_x)
    return Model3D(backend="brep", shape=shape, source_path=model.source_path, source_format=model.source_format, warnings=list(model.warnings))


def center_origin(model: Model3D) -> Model3D:
    """Translate *model* so its bounding-box center sits at (0, 0, 0)."""
    if model.backend == "mesh" and model.mesh is not None:
        mesh = model.mesh.copy()
        center = (mesh.bounds[0] + mesh.bounds[1]) / 2.0
        mesh.apply_translation(-center)
        return Model3D(backend="mesh", mesh=mesh, source_path=model.source_path, source_format=model.source_format, warnings=list(model.warnings))
    from app.features.model3d import brep_backend  # noqa: 13
    shape = brep_backend.brep_center(model.shape)
    return Model3D(backend="brep", shape=shape, source_path=model.source_path, source_format=model.source_format, warnings=list(model.warnings))


def rotate(model: Model3D, rx_deg: float = 0.0, ry_deg: float = 0.0, rz_deg: float = 0.0) -> Model3D:
    """Rotate *model* around its bounding-box center by X/Y/Z Euler degrees."""
    rx = float(rx_deg)
    ry = float(ry_deg)
    rz = float(rz_deg)
    if model.backend == "mesh" and model.mesh is not None:
        tr = get_trimesh()
        mesh = model.mesh.copy()
        center = (mesh.bounds[0] + mesh.bounds[1]) / 2.0
        mat = tr.transformations.euler_matrix(
            np.deg2rad(rx), np.deg2rad(ry), np.deg2rad(rz), axes="sxyz"
        )
        mesh.apply_translation(-center)
        mesh.apply_transform(mat)
        mesh.apply_translation(center)
        return Model3D(backend="mesh", mesh=mesh, source_path=model.source_path, source_format=model.source_format, warnings=list(model.warnings))
    from app.features.model3d import brep_backend  # noqa: 13
    shape = brep_backend.brep_rotate(model.shape, rx_deg=rx, ry_deg=ry, rz_deg=rz)
    return Model3D(backend="brep", shape=shape, source_path=model.source_path, source_format=model.source_format, warnings=list(model.warnings))


def _cluster_decimate_mesh(mesh: Any, target_faces: int) -> Any:
    """Reduce triangle count via pure-NumPy adaptive voxel vertex clustering."""
    tr = get_trimesh()
    verts = np.asarray(mesh.vertices, dtype=np.float64)
    faces = np.asarray(mesh.faces, dtype=np.int64)
    if len(faces) <= target_faces or len(verts) < 4:
        return mesh.copy()

    bmin = verts.min(axis=0)
    bmax = verts.max(axis=0)
    ext = np.maximum(bmax - bmin, 1e-9)

    def _run_bins(n_bins: int) -> tuple[np.ndarray, np.ndarray]:
        step = np.max(ext) / max(2, int(n_bins))
        coords = np.floor((verts - bmin) / step).astype(np.int64)
        _, inv, counts = np.unique(coords, axis=0, return_inverse=True, return_counts=True)
        new_verts = np.zeros((len(counts), 3), dtype=np.float64)
        np.add.at(new_verts, inv, verts)
        new_verts /= counts[:, None]
        remapped = inv[faces]
        valid = (remapped[:, 0] != remapped[:, 1]) & (remapped[:, 1] != remapped[:, 2]) & (remapped[:, 2] != remapped[:, 0])
        return new_verts, remapped[valid]

    ratio = max(0.04, min(0.95, target_faces / float(max(1, len(faces)))))
    lo = 2
    hi = max(8, int(round(max(8.0, (len(verts) ** (1.0 / 3.0)) * 2.5))))
    best_v, best_f = _run_bins(max(2, int(round(hi * (ratio ** 0.5)))))
    for _ in range(8):
        if lo > hi:
            break
        mid = (lo + hi) // 2
        cand_v, cand_f = _run_bins(mid)
        if len(cand_f) == 0:
            lo = mid + 1
            continue
        best_v, best_f = cand_v, cand_f
        if len(cand_f) > target_faces:
            hi = mid - 1
        elif len(cand_f) < int(target_faces * 0.72):
            lo = mid + 1
        else:
            break

    if len(best_f) == 0:
        return mesh.copy()
    out = tr.Trimesh(vertices=best_v, faces=best_f, process=True)
    if len(out.faces) > 0:
        try:
            tr.repair.fix_normals(out)
        except Exception as exc:
            logging.getLogger(__name__).debug("Normal repair skipped after clustering: %s", exc)
    return out


def simplify(model: Model3D, ratio: float = 0.5, target_faces: int | None = None) -> Model3D:
    """Reduce triangle face count cleanly on a mesh or tessellated BREP model."""
    tr = get_trimesh()
    if model.backend == "brep":
        verts, faces = tessellated_preview(model)
        mesh = tr.Trimesh(vertices=verts, faces=faces, process=True)
        warnings = list(model.warnings) + ["Converted BREP geometry to triangle mesh during simplification."]
    else:
        mesh = model.mesh.copy()
        warnings = list(model.warnings)

    cur_faces = int(len(mesh.faces))
    if cur_faces <= 4:
        return Model3D(backend="mesh", mesh=mesh, source_path=model.source_path, source_format=model.source_format, warnings=warnings)

    clamped_ratio = max(0.05, min(0.98, float(ratio)))
    desired = max(4, int(target_faces) if target_faces is not None else int(round(cur_faces * clamped_ratio)))
    if desired >= cur_faces:
        return Model3D(backend="mesh", mesh=mesh, source_path=model.source_path, source_format=model.source_format, warnings=warnings)

    decimated = None
    try:
        decimated = mesh.simplify_quadric_decimation(face_count=desired)
    except Exception:
        decimated = None
    if decimated is None or len(decimated.faces) == 0:
        decimated = _cluster_decimate_mesh(mesh, desired)

    return Model3D(backend="mesh", mesh=decimated, source_path=model.source_path, source_format=model.source_format, warnings=warnings)


def apply_operations(model: Model3D, operations: list[dict[str, Any]]) -> Model3D:
    """Apply an ordered list of non-destructive modeling operations to *model*."""
    cur = model
    for step in operations:
        op_name = str(step.get("op", "")).strip().lower()
        if op_name == "center_origin":
            cur = center_origin(cur)
        elif op_name == "repair":
            cur = repair(cur)
        elif op_name == "make_watertight":
            cur = make_watertight(cur)
        elif op_name == "scale":
            factor = float(step.get("factor", 1.0))
            fx = float(step.get("factor_x", factor))
            fy = float(step.get("factor_y", factor))
            fz = float(step.get("factor_z", factor))
            cur = scale(cur, fx, fy, fz)
        elif op_name == "rotate":
            cur = rotate(
                cur,
                rx_deg=float(step.get("rx", 0.0)),
                ry_deg=float(step.get("ry", 0.0)),
                rz_deg=float(step.get("rz", 0.0)),
            )
        elif op_name == "simplify":
            t_faces = step.get("target_faces")
            cur = simplify(
                cur,
                ratio=float(step.get("ratio", 0.5)),
                target_faces=int(t_faces) if t_faces is not None else None,
            )
    return cur


def measure_distance(point_a: tuple[float, float, float], point_b: tuple[float, float, float]) -> float:
    """Straight-line distance between two picked points, in the model's own units."""
    return float(np.linalg.norm(np.array(point_a) - np.array(point_b)))


def export(model: Model3D, path: str, fmt: str | None = None) -> str:
    """Export *model* to *path*, converting between mesh and BREP formats as needed."""
    target = normalized_format(fmt) if fmt else normalized_format(os.path.splitext(path)[1])

    if target in ("STEP", "IGES"):
        if not brep_backend_available():
            raise RuntimeError(CAD_BACKEND_ERROR)
        from app.features.model3d import brep_backend  # noqa: 13  # noqa: 13
        if model.backend == "brep":
            shape = model.shape
        else:
            verts, faces = tessellated_preview(model)
            shape = brep_backend.mesh_to_brep(verts, faces, bool(model.mesh.is_watertight))
        if target == "STEP":
            brep_backend.brep_export_step(shape, path)
        else:
            brep_backend.brep_export_iges(shape, path)
        return path

    if model.backend == "brep":
        from app.features.model3d import brep_backend  # noqa: 13  # noqa: 13
        verts, faces = brep_backend.brep_tessellate(model.shape)
        tr = get_trimesh()
        mesh = tr.Trimesh(vertices=verts, faces=faces)
    else:
        mesh = model.mesh
    mesh.export(path, file_type=target.lower())
    return path
