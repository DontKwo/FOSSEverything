"""Real-geometry STEP and IGES tests proving OCP CAD support works out of the box."""
from __future__ import annotations

from pathlib import Path

from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox
from OCP.IGESControl import IGESControl_Writer
from OCP.STEPControl import STEPControl_AsIs, STEPControl_Writer

from app.features.model3d import brep_backend, ops


def _make_sample_step_and_iges(tmp_path: Path) -> tuple[Path, Path]:

    shape = BRepPrimAPI_MakeBox(20.0, 12.0, 8.0).Shape()

    step_path = tmp_path / "box.step"
    step_writer = STEPControl_Writer()
    step_writer.Transfer(shape, STEPControl_AsIs)
    step_writer.Write(str(step_path))

    iges_path = tmp_path / "box.iges"
    iges_writer = IGESControl_Writer()
    iges_writer.AddShape(shape)
    iges_writer.ComputeModel()
    iges_writer.Write(str(iges_path))
    return step_path, iges_path


def test_ocp_step_and_iges_real_load_bbox_and_tessellate(tmp_path: Path) -> None:
    """Loading, bounding-box inspection, and tessellation work cleanly on OCP 7.9+."""
    assert ops.brep_backend_available() is True

    step_path, iges_path = _make_sample_step_and_iges(tmp_path)
    for cad_path in (step_path, iges_path):
        shape = brep_backend.brep_load(str(cad_path))
        xmin, ymin, zmin, xmax, ymax, zmax = brep_backend.brep_bbox(shape)
        assert xmax - xmin > 19.0
        assert ymax - ymin > 11.0
        assert zmax - zmin > 7.0

        model = ops.load(str(cad_path))
        info = ops.info(model)
        assert info["backend"] == "brep"
        assert info["surface_area"] > 0
        assert len(info["bbox_min"]) == 3
        assert len(info["bbox_max"]) == 3

        verts, faces = ops.tessellated_preview(model)
        assert len(verts) > 0
        assert len(faces) > 0
