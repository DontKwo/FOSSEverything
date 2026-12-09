"""OpenCASCADE (OCP) backend for STEP/IGES BREP geometry.

Every OCP import lives inside a function body, never at module scope, so unit
tests that inspect `app.features.model3d.ops` stay fast on startup.
"""
from __future__ import annotations

from typing import Any

import numpy as np


def _as_face(shape: Any) -> Any:
    """Cast TopoDS_Shape to TopoDS_Face across OCP 7.x and 8.x."""
    from OCP.TopoDS import TopoDS  # noqa: 13

    cast_fn = getattr(TopoDS, "Face_s", None) or TopoDS.Face
    return cast_fn(shape)


def _as_shell(shape: Any) -> Any:
    """Cast TopoDS_Shape to TopoDS_Shell across OCP 7.x and 8.x."""
    from OCP.TopoDS import TopoDS  # noqa: 13

    cast_fn = getattr(TopoDS, "Shell_s", None) or TopoDS.Shell
    return cast_fn(shape)


def brep_bbox(shape: Any) -> tuple[float, float, float, float, float, float]:
    """Return (xmin, ymin, zmin, xmax, ymax, zmax) for *shape* safely across OCP 7/8."""
    from OCP.Bnd import Bnd_Box  # noqa: 13
    from OCP.BRepBndLib import BRepBndLib  # noqa: 13

    bbox = Bnd_Box()
    BRepBndLib.Add_s(shape, bbox)
    if bbox.IsVoid():
        return (0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
    cmin = bbox.CornerMin()
    cmax = bbox.CornerMax()
    return (
        float(cmin.X()),
        float(cmin.Y()),
        float(cmin.Z()),
        float(cmax.X()),
        float(cmax.Y()),
        float(cmax.Z()),
    )


def brep_load(path: str) -> Any:
    """Read a STEP or IGES file and return its top-level TopoDS_Shape."""
    from OCP.IFSelect import IFSelect_RetDone  # noqa: 13

    lower = path.lower()
    if lower.endswith(".iges") or lower.endswith(".igs"):
        from OCP.IGESControl import IGESControl_Reader  # noqa: 13
        reader = IGESControl_Reader()
    else:
        from OCP.STEPControl import STEPControl_Reader  # noqa: 13
        reader = STEPControl_Reader()

    status = reader.ReadFile(path)
    if status != IFSelect_RetDone:
        raise ValueError(f"Could not read CAD file: {path}")
    reader.TransferRoots()
    return reader.OneShape()


def brep_cut(shape: Any, plane_point: np.ndarray, plane_normal: np.ndarray, cap: bool = True) -> tuple[Any, Any]:
    """Cut *shape* with an infinite plane, returning (positive_side, negative_side) shapes.

    *cap* only exists for interface symmetry with the mesh backend and is ignored:
    OCCT solids are always topologically closed, so a BREP cut is inherently capped.
    """
    from OCP.gp import gp_Dir, gp_Pln, gp_Pnt  # noqa: 13
    from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeFace  # noqa: 13
    from OCP.BRepPrimAPI import BRepPrimAPI_MakeHalfSpace  # noqa: 13
    from OCP.BRepAlgoAPI import BRepAlgoAPI_Common  # noqa: 13

    xmin, ymin, zmin, xmax, ymax, zmax = brep_bbox(shape)
    diag = float(np.linalg.norm([xmax - xmin, ymax - ymin, zmax - zmin]))
    far = max(diag * 10.0, 1.0)

    plane = gp_Pln(gp_Pnt(*[float(v) for v in plane_point]), gp_Dir(*[float(v) for v in plane_normal]))
    face = BRepBuilderAPI_MakeFace(plane).Face()

    seed_neg = plane_point - plane_normal * far
    seed_pos = plane_point + plane_normal * far
    half_pos = BRepPrimAPI_MakeHalfSpace(face, gp_Pnt(*[float(v) for v in seed_neg])).Solid()
    half_neg = BRepPrimAPI_MakeHalfSpace(face, gp_Pnt(*[float(v) for v in seed_pos])).Solid()

    try:
        piece_a = BRepAlgoAPI_Common(shape, half_pos).Shape()
        piece_b = BRepAlgoAPI_Common(shape, half_neg).Shape()
    except Exception as exc:
        raise RuntimeError(
            "This STEP/IGES geometry could not be cut cleanly at this plane. Try nudging the plane slightly."
        ) from exc
    return piece_a, piece_b


def brep_is_valid(shape: Any) -> bool:
    from OCP.BRepCheck import BRepCheck_Analyzer  # noqa: 13
    return bool(BRepCheck_Analyzer(shape).IsValid())


def brep_is_empty(shape: Any, tol: float = 1e-9) -> bool:
    """True if *shape* has no material left (e.g. a plane missed it entirely)."""
    if shape.IsNull():
        return True
    from OCP.Bnd import Bnd_Box  # noqa: 13
    from OCP.BRepBndLib import BRepBndLib  # noqa: 13

    bbox = Bnd_Box()
    BRepBndLib.Add_s(shape, bbox)
    if bbox.IsVoid():
        return True
    xmin, ymin, zmin, xmax, ymax, zmax = brep_bbox(shape)
    return max(xmax - xmin, ymax - ymin, zmax - zmin) < tol


def brep_shape_kind(shape: Any) -> str:
    """Return 'solid', 'shell', or 'other' describing the shape's top-level topology."""
    from OCP.TopAbs import TopAbs_COMPOUND, TopAbs_SHELL, TopAbs_SOLID  # noqa: 13
    from OCP.TopExp import TopExp_Explorer  # noqa: 13

    kind = shape.ShapeType()
    if kind == TopAbs_SOLID:
        return "solid"
    if kind == TopAbs_SHELL:
        return "shell"
    if kind == TopAbs_COMPOUND:
        explorer = TopExp_Explorer(shape, TopAbs_SOLID)
        return "solid" if explorer.More() else "shell"
    return "other"


def brep_tessellate(shape: Any, linear_deflection: float = 0.5) -> tuple[np.ndarray, np.ndarray]:
    """Tessellate *shape* into (vertices, faces) float32/int32 numpy arrays."""
    from OCP.BRep import BRep_Tool  # noqa: 13
    from OCP.BRepMesh import BRepMesh_IncrementalMesh  # noqa: 13
    from OCP.TopAbs import TopAbs_FACE  # noqa: 13
    from OCP.TopExp import TopExp_Explorer  # noqa: 13
    from OCP.TopLoc import TopLoc_Location  # noqa: 13

    BRepMesh_IncrementalMesh(shape, linear_deflection)
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, int, int]] = []
    explorer = TopExp_Explorer(shape, TopAbs_FACE)
    while explorer.More():
        face = _as_face(explorer.Current())
        loc = TopLoc_Location()
        triangulation = BRep_Tool.Triangulation_s(face, loc)
        if triangulation is not None:
            offset = len(verts)
            trsf = loc.Transformation()
            for i in range(1, triangulation.NbNodes() + 1):
                p = triangulation.Node(i).Transformed(trsf)
                verts.append((p.X(), p.Y(), p.Z()))
            for i in range(1, triangulation.NbTriangles() + 1):
                tri = triangulation.Triangle(i)
                a, b, c = tri.Get()
                faces.append((offset + a - 1, offset + b - 1, offset + c - 1))
        explorer.Next()
    return np.array(verts, dtype=np.float32), np.array(faces, dtype=np.int32)


def brep_export_step(shape: Any, path: str) -> None:
    from OCP.STEPControl import STEPControl_AsIs, STEPControl_Writer  # noqa: 13
    writer = STEPControl_Writer()
    writer.Transfer(shape, STEPControl_AsIs)
    writer.Write(path)


def brep_export_iges(shape: Any, path: str) -> None:
    from OCP.IGESControl import IGESControl_Writer  # noqa: 13
    writer = IGESControl_Writer()
    writer.AddShape(shape)
    writer.Write(path)


def brep_scale(shape: Any, factor: float) -> Any:
    """Uniformly scale *shape* about the origin, returning a new shape."""
    from OCP.gp import gp_Pnt, gp_Trsf  # noqa: 13
    from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform  # noqa: 13

    trsf = gp_Trsf()
    trsf.SetScale(gp_Pnt(0.0, 0.0, 0.0), factor)
    return BRepBuilderAPI_Transform(shape, trsf, True).Shape()


def brep_translate(shape: Any, vec: tuple[float, float, float]) -> Any:
    # Translate shape by vector (dx, dy, dz), returning a new shape.
    from OCP.gp import gp_Trsf, gp_Vec  # noqa: 13
    from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform  # noqa: 13

    trsf = gp_Trsf()
    trsf.SetTranslation(gp_Vec(float(vec[0]), float(vec[1]), float(vec[2])))
    return BRepBuilderAPI_Transform(shape, trsf, True).Shape()


def brep_center(shape: Any) -> Any:
    # Center shape bounding box at (0, 0, 0).
    xmin, ymin, zmin, xmax, ymax, zmax = brep_bbox(shape)
    dx = -float((xmin + xmax) / 2.0)
    dy = -float((ymin + ymax) / 2.0)
    dz = -float((zmin + zmax) / 2.0)
    return brep_translate(shape, (dx, dy, dz))


def brep_rotate(shape: Any, rx_deg: float = 0.0, ry_deg: float = 0.0, rz_deg: float = 0.0) -> Any:
    """Rotate *shape* by Euler X/Y/Z degrees around its bounding-box center."""
    import math  # noqa: 13
    from OCP.gp import gp_Ax1, gp_Dir, gp_Pnt, gp_Trsf  # noqa: 13
    from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform  # noqa: 13

    xmin, ymin, zmin, xmax, ymax, zmax = brep_bbox(shape)
    pivot = gp_Pnt(float((xmin + xmax) / 2.0), float((ymin + ymax) / 2.0), float((zmin + zmax) / 2.0))
    cur = shape
    for deg, axis_dir in (
        (float(rx_deg), (1.0, 0.0, 0.0)),
        (float(ry_deg), (0.0, 1.0, 0.0)),
        (float(rz_deg), (0.0, 0.0, 1.0)),
    ):
        if abs(deg) > 1e-9:
            trsf = gp_Trsf()
            trsf.SetRotation(gp_Ax1(pivot, gp_Dir(*axis_dir)), math.radians(deg))
            cur = BRepBuilderAPI_Transform(cur, trsf, True).Shape()
    return cur


def mesh_to_brep(vertices: np.ndarray, faces: np.ndarray, watertight: bool) -> Any:
    """Build a faceted (planar-triangle) BREP shell/solid from a triangle mesh."""
    from OCP.gp import gp_Pnt  # noqa: 13
    from OCP.BRepBuilderAPI import (  # noqa: 13
        BRepBuilderAPI_MakeFace,
        BRepBuilderAPI_MakePolygon,
        BRepBuilderAPI_MakeSolid,
        BRepBuilderAPI_Sewing,
    )
    from OCP.TopAbs import TopAbs_SHELL  # noqa: 13

    sewing = BRepBuilderAPI_Sewing(1e-6)
    for tri in faces:
        poly = BRepBuilderAPI_MakePolygon()
        for vertex_index in tri:
            x, y, z = vertices[vertex_index]
            poly.Add(gp_Pnt(float(x), float(y), float(z)))
        poly.Close()
        face = BRepBuilderAPI_MakeFace(poly.Wire()).Face()
        sewing.Add(face)
    sewing.Perform()
    shell = sewing.SewedShape()

    if watertight and shell.ShapeType() == TopAbs_SHELL:
        try:
            solid_maker = BRepBuilderAPI_MakeSolid(_as_shell(shell))
            if solid_maker.IsDone():
                return solid_maker.Solid()
        except Exception:  # noqa: 10 (best-effort solid upgrade; the shell fallback below is intentional)
            pass
    return shell
