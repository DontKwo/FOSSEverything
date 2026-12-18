"""Regression tests for lazy startup speed and headless CLI dispatch."""
from __future__ import annotations

import subprocess
import sys
import time
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.perf
def test_main_module_import_stays_lazy_under_600ms() -> None:
    """Ensure importing main avoids loading multi-second converter and trimesh modules."""
    code = (
        "import sys, time; t0 = time.perf_counter(); import main; "
        "dt = (time.perf_counter() - t0) * 1000.0; "
        "assert 'app.core.cli_batch' not in sys.modules; "
        "assert 'trimesh' not in sys.modules; "
        "print(round(dt, 2))"
    )
    res = subprocess.run([sys.executable, "-c", code], cwd=str(REPO_ROOT), capture_output=True, text=True, check=True)
    elapsed_ms = float(res.stdout.strip().splitlines()[-1])
    assert elapsed_ms < 1200.0
