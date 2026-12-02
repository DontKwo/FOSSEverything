"""Application version resolution and SemVer comparison helpers."""
from __future__ import annotations

from pathlib import Path
import re
import sys

from app.system.settings import calc_app_base_dir

GITHUB_REPO: str = "DontKwo/FOSSEverything"
FALLBACK_VERSION: str = "0.1.0"
VERSION_FILENAME: str = "app_version.txt"

_PYPROJECT_VERSION_RE = re.compile(r'^\s*version\s*=\s*"([^"]+)"', re.MULTILINE)


def normalize_version(raw: str) -> str:
    """Strip whitespace and leading 'v' prefix from a version string."""
    cleaned = str(raw).strip()
    if cleaned[:1] in ("v", "V"):
        cleaned = cleaned[1:]
    return cleaned.strip()


def parse_semver(raw: str) -> tuple[int, int, int]:
    """Parse a X.Y.Z semantic version string into a 3-integer tuple."""
    cleaned = normalize_version(raw)
    if not cleaned:
        raise ValueError("Version string cannot be empty.")
    core = cleaned.split("+", 1)[0].split("-", 1)[0]
    parts = core.split(".")
    if len(parts) != 3 or any(not p.isdigit() for p in parts):
        raise ValueError(f"Invalid semantic version: '{raw}'.")
    return (int(parts[0]), int(parts[1]), int(parts[2]))


def compare_versions(current: str, latest: str) -> int:
    """Compare two semantic versions: -1 if current < latest, 0 if equal, 1 if greater."""
    cur_tuple = parse_semver(current)
    lat_tuple = parse_semver(latest)
    if cur_tuple < lat_tuple:
        return -1
    if cur_tuple > lat_tuple:
        return 1
    return 0


def _read_version_file(path: Path) -> str:
    if not path.is_file():
        return ""
    try:
        return normalize_version(path.read_text(encoding="utf-8").splitlines()[0])
    except (OSError, IndexError):
        return ""


def get_app_version() -> str:
    """Resolve the running application version from bundled metadata or pyproject.toml."""
    base_dir = calc_app_base_dir()
    candidates = [base_dir / VERSION_FILENAME]
    if getattr(sys, "frozen", False):
        candidates.append(Path(sys.executable).resolve().parent / VERSION_FILENAME)
    for candidate in candidates:
        ver = _read_version_file(candidate)
        if ver:
            return ver
    pyproject_path = base_dir / "pyproject.toml"
    if pyproject_path.is_file():
        try:
            match = _PYPROJECT_VERSION_RE.search(pyproject_path.read_text(encoding="utf-8"))
            if match:
                ver = normalize_version(match.group(1))
                if ver:
                    return ver
        except OSError:
            return FALLBACK_VERSION
    return FALLBACK_VERSION
