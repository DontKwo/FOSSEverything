"""OpenCASCADE (OCP) backend for STEP/IGES BREP geometry.

Every OCP import lives inside `_load_ocp`, never at module scope, so unit
tests that inspect `app.features.model3d.ops` stay fast on startup.
"""
from __future__ import annotations

from functools import lru_cache
import math
from types import SimpleNamespace
from typing import Any

import numpy as np


@lru_cache(maxsize=1)
def _load_ocp() -> SimpleNamespace:
    from OCP.Bnd import Bnd_Box  # noqa: 13
    from OCP.BRep import BRep_Tool  # noqa: 13
    from OCP.BRepAlgoAPI import BRepAlgoAPI_Common  # noqa: 13
    from OCP.BRepBndLib import BRepBndLib  # noqa: 13
    from OCP.BRepBuilderAPI import (  # noqa: 13
        BRepBuilderAPI_MakeFace,
        BRepBuilderAPI_MakePolygon,
        BRepBuilderAPI_MakeSolid,
        BRepBuilderAPI_Sewing,
        BRepBuilderAPI_Transform,
    )
    from OCP.BRepCheck import BRepCheck_Analyzer  # noqa: 13
    from OCP.BRepMesh import BRepMesh_IncrementalMesh  # noqa: 13
    from OCP.BRepPrimAPI import BRepPrimAPI_MakeHalfSpace  # noqa: 13
    from OCP.gp import gp_Ax1, gp_Dir, gp_Pln, gp_Pnt, gp_Trsf, gp_Vec  # noqa: 13
    from OCP.IFSelect import IFSelect_RetDone  # noqa: 13
    from OCP.IGESControl import IGESControl_Reader, IGESControl_Writer  # noqa: 13
    from OCP.STEPControl import STEPControl_AsIs, STEPControl_Reader, STEPControl_Writer  # noqa: 13
    from OCP.TopAbs import TopAbs_COMPOUND, TopAbs_FACE, TopAbs_SHELL, TopAbs_SOLID  # noqa: 13
    from OCP.TopExp import TopExp_Explorer  # noqa: 13
    from OCP.TopLoc import TopLoc_Location  # noqa: 13
    from OCP.TopoDS import TopoDS  # noqa: 13

    return SimpleNamespace(
        Bnd_Box=Bnd_Box,
        BRep_Tool=BRep_Tool,
        BRepAlgoAPI_Common=BRepAlgoAPI_Common,
        BRepBndLib=BRepBndLib,
        BRepBuilderAPI_MakeFace=BRepBuilderAPI_MakeFace,
        BRepBuilderAPI_MakePolygon=BRepBuilderAPI_MakePolygon,
        BRepBuilderAPI_MakeSolid=BRepBuilderAPI_MakeSolid,
        BRepBuilderAPI_Sewing=BRepBuilderAPI_Sewing,
        BRepBuilderAPI_Transform=BRepBuilderAPI_Transform,
        BRepCheck_Analyzer=BRepCheck_Analyzer,
        BRepMesh_IncrementalMesh=BRepMesh_IncrementalMesh,
        BRepPrimAPI_MakeHalfSpace=BRepPrimAPI_MakeHalfSpace,
        gp_Ax1=gp_Ax1,
        gp_Dir=gp_Dir,
        gp_Pln=gp_Pln,
        gp_Pnt=gp_Pnt,
        gp_Trsf=gp_Trsf,
        gp_Vec=gp_Vec,
        IFSelect_RetDone=IFSelect_RetDone,
        IGESControl_Reader=IGESControl_Reader,
        IGESControl_Writer=IGESControl_Writer,
        STEPControl_AsIs=STEPControl_AsIs,
        STEPControl_Reader=STEPControl_Reader,
        STEPControl_Writer=STEPControl_Writer,
        TopAbs_COMPOUND=TopAbs_COMPOUND,
        TopAbs_FACE=TopAbs_FACE,
        TopAbs_SHELL=TopAbs_SHELL,
        TopAbs_SOLID=TopAbs_SOLID,
        TopExp_Explorer=TopExp_Explorer,
        TopLoc_Location=TopLoc_Location,
        TopoDS=TopoDS,
    )


def _as_face(shape: Any) -> Any:
    """Cast TopoDS_Shape to TopoDS_Face across OCP 7.x and 8.x."""
    ocp = _load_ocp()
    cast_fn = getattr(ocp.TopoDS, "Face_s", None) or ocp.TopoDS.Face
    return cast_fn(shape)


def _as_shell(shape: Any) -> Any:
    """Cast TopoDS_Shape to TopoDS_Shell across OCP 7.x and 8.x."""
    ocp = _load_ocp()
    cast_fn = getattr(ocp.TopoDS, "Shell_s", None) or ocp.TopoDS.Shell
    return cast_fn(shape)


def brep_bbox(shape: Any) -> tuple[float, float, float, float, float, float]:
    """Return (xmin, ymin, zmin, xmax, ymax, zmax) for *shape* safely across OCP 7/8."""
    ocp = _load_ocp()
    bbox = ocp.Bnd_Box()
    ocp.BRepBndLib.Add_s(shape, bbox)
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
    ocp = _load_ocp()
    lower = path.lower()
    reader = ocp.IGESControl_Reader() if lower.endswith((".iges", ".igs")) else ocp.STEPControl_Reader()
    status = reader.ReadFile(path)
    if status != ocp.IFSelect_RetDone:
        raise ValueError(f"Could not read CAD file: {path}")
    reader.TransferRoots()
    return reader.OneShape()


def brep_cut(shape: Any, plane_point: np.ndarray, plane_normal: np.ndarray, cap: bool = True) -> tuple[Any, Any]:
    """Cut *shape* with an infinite plane, returning (positive_side, negative_side) shapes.

    *cap* only exists for interface symmetry with the mesh backend and is ignored:
    OCCT solids are always topologically closed, so a BREP cut is inherently capped.
    """
    _ = cap
    ocp = _load_ocp()
    xmin, ymin, zmin, xmax, ymax, zmax = brep_bbox(shape)
    diag = float(np.linalg.norm([xmax - xmin, ymax - ymin, zmax - zmin]))
    far = max(diag * 10.0, 1.0)

    plane = ocp.gp_Pln(
        ocp.gp_Pnt(*[float(v) for v in plane_point]),
        ocp.gp_Dir(*[float(v) for v in plane_normal]),
    )
    face = ocp.BRepBuilderAPI_MakeFace(plane).Face()

    seed_neg = plane_point - plane_normal * far
    seed_pos = plane_point + plane_normal * far
    half_pos = ocp.BRepPrimAPI_MakeHalfSpace(face, ocp.gp_Pnt(*[float(v) for v in seed_neg])).Solid()
    half_neg = ocp.BRepPrimAPI_MakeHalfSpace(face, ocp.gp_Pnt(*[float(v) for v in seed_pos])).Solid()

    try:
        piece_a = ocp.BRepAlgoAPI_Common(shape, half_pos).Shape()
        piece_b = ocp.BRepAlgoAPI_Common(shape, half_neg).Shape()
    except (RuntimeError, ValueError, TypeError) as exc:
        raise RuntimeError(
            "This STEP/IGES geometry could not be cut cleanly at this plane. Try nudging the plane slightly."
        ) from exc
    return piece_a, piece_b


def brep_is_valid(shape: Any) -> bool:
    ocp = _load_ocp()
    return bool(ocp.BRepCheck_Analyzer(shape).IsValid())


def brep_is_empty(shape: Any, tol: float = 1e-9) -> bool:
    """True if *shape* has no material left (e.g. a plane missed it entirely)."""
    if shape.IsNull():
        return True
    ocp = _load_ocp()
    bbox = ocp.Bnd_Box()
    ocp.BRepBndLib.Add_s(shape, bbox)
    if bbox.IsVoid():
        return True
    xmin, ymin, zmin, xmax, ymax, zmax = brep_bbox(shape)
    return max(xmax - xmin, ymax - ymin, zmax - zmin) < tol


def brep_shape_kind(shape: Any) -> str:
    """Return 'solid', 'shell', or 'other' describing the shape's top-level topology."""
    ocp = _load_ocp()
    kind = shape.ShapeType()
    if kind == ocp.TopAbs_SOLID:
        return "solid"
    if kind == ocp.TopAbs_SHELL:
        return "shell"
    if kind == ocp.TopAbs_COMPOUND:
        explorer = ocp.TopExp_Explorer(shape, ocp.TopAbs_SOLID)
        return "solid" if explorer.More() else "shell"
    return "other"


def brep_tessellate(shape: Any, linear_deflection: float = 0.5) -> tuple[np.ndarray, np.ndarray]:
    """Tessellate *shape* into (vertices, faces) float32/int32 numpy arrays."""
    ocp = _load_ocp()
    ocp.BRepMesh_IncrementalMesh(shape, linear_deflection)
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, int, int]] = []
    explorer = ocp.TopExp_Explorer(shape, ocp.TopAbs_FACE)
    while explorer.More():
        face = _as_face(explorer.Current())
        loc = ocp.TopLoc_Location()
        triangulation = ocp.BRep_Tool.Triangulation_s(face, loc)
        if triangulation is not None:
            offset = len(verts)
            trsf = loc.Transformation()
            for node_idx in range(1, triangulation.NbNodes() + 1):
                node_pt = triangulation.Node(node_idx).Transformed(trsf)
                verts.append((node_pt.X(), node_pt.Y(), node_pt.Z()))
            for tri_idx in range(1, triangulation.NbTriangles() + 1):
                tri = triangulation.Triangle(tri_idx)
                vert_a, vert_b, vert_c = tri.Get()
                faces.append((offset + vert_a - 1, offset + vert_b - 1, offset + vert_c - 1))
        explorer.Next()
    return np.array(verts, dtype=np.float32), np.array(faces, dtype=np.int32)


def brep_export_step(shape: Any, path: str) -> None:
    ocp = _load_ocp()
    writer = ocp.STEPControl_Writer()
    writer.Transfer(shape, ocp.STEPControl_AsIs)
    writer.Write(path)


def brep_export_iges(shape: Any, path: str) -> None:
    ocp = _load_ocp()
    writer = ocp.IGESControl_Writer()
    writer.AddShape(shape)
    writer.Write(path)


def brep_scale(shape: Any, factor: float) -> Any:
    """Uniformly scale *shape* about the origin, returning a new shape."""
    ocp = _load_ocp()
    trsf = ocp.gp_Trsf()
    trsf.SetScale(ocp.gp_Pnt(0.0, 0.0, 0.0), factor)
    return ocp.BRepBuilderAPI_Transform(shape, trsf, True).Shape()


def brep_translate(shape: Any, vec: tuple[float, float, float]) -> Any:
    # Translate shape by vector (dx, dy, dz), returning a new shape.
    ocp = _load_ocp()
    trsf = ocp.gp_Trsf()
    trsf.SetTranslation(ocp.gp_Vec(float(vec[0]), float(vec[1]), float(vec[2])))
    return ocp.BRepBuilderAPI_Transform(shape, trsf, True).Shape()


def brep_center(shape: Any) -> Any:
    # Center shape bounding box at (0, 0, 0).
    xmin, ymin, zmin, xmax, ymax, zmax = brep_bbox(shape)
    dx = -float((xmin + xmax) / 2.0)
    dy = -float((ymin + ymax) / 2.0)
    dz = -float((zmin + zmax) / 2.0)
    return brep_translate(shape, (dx, dy, dz))


def brep_rotate(shape: Any, rx_deg: float = 0.0, ry_deg: float = 0.0, rz_deg: float = 0.0) -> Any:
    """Rotate *shape* by Euler X/Y/Z degrees around its bounding-box center."""
    ocp = _load_ocp()
    xmin, ymin, zmin, xmax, ymax, zmax = brep_bbox(shape)
    pivot = ocp.gp_Pnt(float((xmin + xmax) / 2.0), float((ymin + ymax) / 2.0), float((zmin + zmax) / 2.0))
    cur = shape
    for deg, axis_dir in (
        (float(rx_deg), (1.0, 0.0, 0.0)),
        (float(ry_deg), (0.0, 1.0, 0.0)),
        (float(rz_deg), (0.0, 0.0, 1.0)),
    ):
        if abs(deg) > 1e-9:
            trsf = ocp.gp_Trsf()
            trsf.SetRotation(ocp.gp_Ax1(pivot, ocp.gp_Dir(*axis_dir)), math.radians(deg))
            cur = ocp.BRepBuilderAPI_Transform(cur, trsf, True).Shape()
    return cur


def mesh_to_brep(vertices: np.ndarray, faces: np.ndarray, watertight: bool) -> Any:
    """Build a faceted (planar-triangle) BREP shell/solid from a triangle mesh."""
    ocp = _load_ocp()
    sewing = ocp.BRepBuilderAPI_Sewing(1e-6)
    for tri in faces:
        poly = ocp.BRepBuilderAPI_MakePolygon()
        for vertex_index in tri:
            coord_x, coord_y, coord_z = vertices[vertex_index]
            poly.Add(ocp.gp_Pnt(float(coord_x), float(coord_y), float(coord_z)))
        poly.Close()
        face = ocp.BRepBuilderAPI_MakeFace(poly.Wire()).Face()
        sewing.Add(face)
    sewing.Perform()
    shell = sewing.SewedShape()

    if watertight and shell.ShapeType() == ocp.TopAbs_SHELL:
        try:
            solid_maker = ocp.BRepBuilderAPI_MakeSolid(_as_shell(shell))
            if solid_maker.IsDone():
                return solid_maker.Solid()
        except (RuntimeError, ValueError, TypeError) as solid_err:
            _ = solid_err
    return shell
