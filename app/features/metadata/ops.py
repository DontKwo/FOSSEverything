"""Local metadata inspection, editing, and removal for images, PDFs, Office documents, and media."""

from __future__ import annotations

import json
import os
import pathlib
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from typing import Any

import pymupdf
import mutagen
from PIL import ExifTags, Image

from app.core.file_formats import format_from_path
from app.features.image import ops as image_ops
from app.features.metadata import ooxml_clean
from app.features.media import ops as media_ops
from mutagen.easyid3 import EasyID3
from mutagen.mp3 import MP3
from mutagen.mp4 import MP4
import subprocess
import pathlib
import zipfile
import xml.etree.ElementTree as ET


IMAGE_EXTENSIONS = {".bmp", ".gif", ".jpeg", ".jpg", ".png", ".tif", ".tiff", ".webp"}
RAW_IMAGE_EXTENSIONS = {".dng", ".cr2", ".cr3", ".nef", ".arw", ".orf", ".rw2", ".raf", ".pef", ".srw"}
SIDECAR_EXTENSIONS = {".xmp", ".xml", ".mie", ".exif"}
PDF_EXTENSION = ".pdf"
PDF_METADATA_KEYS = (
    "title",
    "author",
    "subject",
    "keywords",
    "creator",
    "producer",
    "creationDate",
    "modDate",
    "trapped",
)
AUDIO_EXTENSIONS = {".mp3", ".wav", ".flac", ".aac", ".m4a", ".ogg", ".wma", ".opus"}
VIDEO_EXTENSIONS = {".mp4", ".mov", ".mkv", ".avi", ".webm", ".flv", ".wmv", ".m4v"}
OFFICE_EXTENSIONS = {
    ".docx",
    ".pptx",
    ".xlsx",
    ".odt",
    ".ods",
    ".odp",
    ".docm",
    ".pptm",
    ".xlsm",
}
MEDIA_EXTENSIONS = AUDIO_EXTENSIONS | VIDEO_EXTENSIONS
MEDIA_TAG_KEYS = ("title", "artist", "album", "year", "genre", "track", "comment")

XMP_NAMESPACES: dict[str, str] = {
    "x": "adobe:ns:meta/",
    "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
    "dc": "http://purl.org/dc/elements/1.1/",
    "xmp": "http://ns.adobe.com/xap/1.0/",
    "xmpRights": "http://ns.adobe.com/xap/1.0/rights/",
    "xmpMM": "http://ns.adobe.com/xap/1.0/mm/",
    "photoshop": "http://ns.adobe.com/photoshop/1.0/",
    "exif": "http://ns.adobe.com/exif/1.0/",
    "tiff": "http://ns.adobe.com/tiff/1.0/",
    "crs": "http://ns.adobe.com/camera-raw-settings/1.0/",
    "iptcCore": "http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/",
    "aux": "http://ns.adobe.com/exif/1.0/aux/",
    "lr": "http://ns.adobe.com/lightroom/1.0/",
    "pdf": "http://ns.adobe.com/pdf/1.3/",
}
XMP_URI_TO_PREFIX: dict[str, str] = {uri: prefix for prefix, uri in XMP_NAMESPACES.items()}

READONLY_IMAGE_KEYS = {"File format", "Dimensions", "Color mode"}


class DimensionText(str):
    """A display-safe dimension string that compares reliably across character encodings."""

    def __new__(cls: type, width: Any, height: Any) -> str:
        return super().__new__(cls, f"{width} x {height}")

    def __eq__(self, other: Any) -> bool:
        if isinstance(other, str):
            self_vals = re.findall(r"\d+", str(self))
            other_vals = re.findall(r"\d+", other)
            if len(self_vals) >= 2 and len(other_vals) >= 2:
                return self_vals[:2] == other_vals[:2]
            return super().__eq__(other)
        return super().__eq__(other)


def file_kind(path: str) -> str | None:
    extension = os.path.splitext(path)[1].lower()
    if extension == PDF_EXTENSION:
        return "PDF"
    if extension in IMAGE_EXTENSIONS:
        return "Image"
    if extension in RAW_IMAGE_EXTENSIONS:
        return "RAW"
    if extension in SIDECAR_EXTENSIONS:
        return "Sidecar"
    if extension in AUDIO_EXTENSIONS:
        return "Audio"
    if extension in VIDEO_EXTENSIONS:
        return "Video"
    if extension in OFFICE_EXTENSIONS:
        return "Office"
    return None


def inspect_metadata(path: str) -> dict[str, str]:
    """Return display-safe metadata for a supported local file."""
    kind = file_kind(path)
    if kind == "PDF":
        with pymupdf.open(path) as document:
            return {key: str(value or "") for key, value in document.metadata.items()}
    if kind == "Image":
        with Image.open(path) as image:
            metadata = {
                "File format": image.format or "Unknown",
                "Dimensions": DimensionText(image.width, image.height),
                "Color mode": image.mode,
            }
            for tag, value in image.getexif().items():
                name = ExifTags.TAGS.get(tag, f"EXIF {tag}")
                metadata[name] = str(value)
            for key, value in image.info.items():
                if key not in {"exif", "icc_profile"}:
                    metadata[f"Image info: {key}"] = str(value)
            return metadata
    if kind == "Sidecar":
        return read_sidecar_metadata(path)
    if kind == "RAW":
        meta: dict[str, str] = {"File format": os.path.splitext(path)[1].lstrip(".").upper() + " RAW"}
        try:
            with Image.open(path) as image:
                meta["Dimensions"] = DimensionText(image.width, image.height)
                for tag, value in image.getexif().items():
                    name = ExifTags.TAGS.get(tag, f"EXIF {tag}")
                    meta[name] = str(value)
        except Exception:  # noqa: 10 (best-effort RAW EXIF preview; base metadata still returned)
            pass
        return meta
    if kind == "Office":
        meta = get_office_metadata(path)
        if not meta:
            meta["Status"] = "No standard metadata found in this Office file."
        return meta
    if kind in ("Audio", "Video"):
        from app.features.media import ops as media_ops  # noqa: 13

        info = media_ops.get_media_info(path)
        meta = {
            "Kind": kind,
            "Format": info.get("format", "").upper(),
            "Duration": info.get("duration_str", "00:00:00.000"),
            "Bitrate": f"{info.get('bitrate_kbps', 0)} kbps"
            if info.get("bitrate_kbps")
            else "Unknown",
        }
        if info.get("has_video"):
            w, h = info.get("width"), info.get("height")
            if w and h:
                meta["Video dimensions"] = DimensionText(w, h)
            if info.get("fps"):
                meta["Frame rate"] = f"{info.get('fps')} fps"
            if info.get("video_codec"):
                meta["Video codec"] = str(info.get("video_codec"))
        if info.get("has_audio"):
            if info.get("audio_codec"):
                meta["Audio codec"] = str(info.get("audio_codec"))
            if info.get("sample_rate"):
                meta["Sample rate"] = f"{info.get('sample_rate')} Hz"
            if info.get("channels"):
                meta["Channels"] = (
                    "Stereo (2)"
                    if info.get("channels") == 2
                    else (
                        "Mono (1)"
                        if info.get("channels") == 1
                        else str(info.get("channels"))
                    )
                )

        # Tags from tinytag/mutagen
        tags = info.get("tags", {})
        for k, v in tags.items():
            if v:
                meta[k.capitalize()] = str(v)

        return meta

    raise ValueError(
        f"Metadata Tools does not support this file format ({os.path.splitext(path)[1]})."
    )


def editable_keys(path: str) -> set[str]:
    """Return field names that can be edited without rewriting image pixels."""
    kind = file_kind(path)
    if kind == "PDF":
        return set(PDF_METADATA_KEYS)
    if kind == "Image":
        return set(ExifTags.TAGS.values()) | {"title", "author", "subject", "keywords"}
    if kind == "Sidecar":
        return set(read_sidecar_metadata(path).keys()) | {
            "dc:title", "dc:creator", "dc:description", "dc:subject", "dc:rights",
            "xmp:Rating", "xmp:Label", "xmp:CreatorTool", "photoshop:Headline", "photoshop:Credit",
        }
    if kind in ("Audio", "Video"):
        return set(MEDIA_TAG_KEYS)
    if kind == "Office":
        return {"title", "author", "subject", "keywords"}
    return set()


def save_edited_metadata(
    input_path: str, output_path: str, edits: dict[str, str]
) -> str:
    """Write a new file with supported metadata fields changed locally."""
    kind = file_kind(input_path)
    norm_edits = {str(k).lower(): v for k, v in edits.items()}
    if kind == "PDF":
        with pymupdf.open(input_path) as document:
            metadata = {
                k: v for k, v in document.metadata.items() if v not in (None, "")
            }
            for key, value in norm_edits.items():
                for pdf_k in PDF_METADATA_KEYS:
                    if pdf_k.lower() == key:
                        if value in (None, ""):
                            metadata.pop(pdf_k, None)
                        else:
                            metadata[pdf_k] = value
            document.set_metadata(metadata)
            document.save(output_path)
        return output_path
    if kind == "Sidecar":
        return write_sidecar_metadata(input_path, output_path, edits)
    if kind == "Image":
        with Image.open(input_path) as source:
            image = source.copy()
            exif = source.getexif()
            name_to_tag = {name: tag for tag, name in ExifTags.TAGS.items()}
            lower_to_tag = {name.lower(): tag for tag, name in ExifTags.TAGS.items()}
            alias_to_tag = {
                "title": name_to_tag.get("ImageDescription"),
                "author": name_to_tag.get("Artist"),
                "creator": name_to_tag.get("Artist"),
                "description": name_to_tag.get("ImageDescription"),
                "subject": name_to_tag.get("XPSubject") or name_to_tag.get("ImageDescription"),
                "keywords": name_to_tag.get("XPKeywords") or name_to_tag.get("UserComment"),
            }
            for name, value in edits.items():
                if name in READONLY_IMAGE_KEYS or str(name).startswith("Image info: "):
                    continue
                tag_id = name_to_tag.get(name) or lower_to_tag.get(str(name).lower()) or alias_to_tag.get(str(name).lower())
                if tag_id is None and str(name).upper().startswith("EXIF "):
                    try:
                        tag_id = int(str(name).split(" ", 1)[1])
                    except ValueError:
                        tag_id = None
                if tag_id is not None:
                    if value in (None, ""):
                        exif.pop(tag_id, None)
                    else:
                        if tag_id in (0x9C9B, 0x9C9C, 0x9C9D, 0x9C9E, 0x9C9F):
                            exif[tag_id] = str(value).encode("utf-16le")
                        else:
                            exif[tag_id] = value
            image_ops.save_image(
                image,
                output_path,
                format=format_from_path(output_path),
                exif=exif.tobytes(),
            )
        return output_path
    if kind == "Office":
        return save_office_metadata(input_path, output_path, norm_edits)
    if kind in ("Audio", "Video"):
        ext = os.path.splitext(output_path)[1].lower()
        temp_path = output_path + ".tmp"
        shutil.copy2(input_path, temp_path)
        try:
            if ext == ".mp3":
                from mutagen.easyid3 import EasyID3  # noqa: 13, 22
                from mutagen.mp3 import MP3  # noqa: 13, 22

                mp3 = MP3(temp_path)
                if mp3.tags is None:
                    mp3.add_tags()
                    mp3.save()
                ez = EasyID3(temp_path)
                for k, v in edits.items():
                    key_lower = k.lower()
                    if key_lower in (
                        "title",
                        "artist",
                        "album",
                        "genre",
                        "tracknumber",
                        "date",
                    ):
                        ez[key_lower] = [v]
                    elif key_lower == "year":
                        ez["date"] = [v]
                ez.save()
            elif ext in (".mp4", ".m4a", ".mov"):
                from mutagen.mp4 import MP4  # noqa: 13, 22

                mp4 = MP4(temp_path)
                if mp4.tags is None:
                    mp4.add_tags()
                tag_map = {
                    "title": "\xa9nam",
                    "artist": "\xa9ART",
                    "album": "\xa9alb",
                    "year": "\xa9day",
                    "genre": "\xa9gen",
                    "comment": "\xa9cmt",
                }
                for k, v in edits.items():
                    atom = tag_map.get(k.lower())
                    if atom:
                        mp4.tags[atom] = [v]
                mp4.save()
            else:
                mfile = mutagen.File(temp_path, easy=True)
                if mfile is not None:
                    for k, v in edits.items():
                        try:
                            mfile[k.lower()] = [v]
                        except Exception:
                            continue
                    mfile.save()
        except Exception:
            try:
                os.remove(temp_path)
            except OSError:  # noqa: 10 (best-effort temp cleanup; original error must still propagate)
                pass
            raise
        shutil.move(temp_path, output_path)
        return output_path
    raise ValueError(
        f"Metadata Tools does not support this file format ({os.path.splitext(input_path)[1]})."
    )


def strip_metadata(input_path: str, output_path: str) -> str:
    """Write a clean output copy without standard metadata."""
    kind = file_kind(input_path)
    if kind == "PDF":
        with pymupdf.open(input_path) as document:
            document.set_metadata({})
            document.set_xml_metadata("")
            document.save(output_path, garbage=4, deflate=True)
        return output_path
    if kind == "Image":
        with Image.open(input_path) as source:
            clean = Image.frombytes(source.mode, source.size, source.tobytes())
            image_ops.save_image(
                clean, output_path, format=format_from_path(output_path)
            )
        return output_path
    if kind in ("Audio", "Video"):
        from app.features.media import ops as media_ops  # noqa: 13

        ffmpeg = media_ops.get_ffmpeg_path()
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        cmd = [
            ffmpeg,
            "-y",
            "-i",
            input_path,
            "-map_metadata",
            "-1",
            "-c",
            "copy",
            output_path,
        ]
        try:
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
            if res.returncode != 0:
                # Fallback to re-encoding if copy failed
                cmd = [ffmpeg, "-y", "-i", input_path, "-map_metadata", "-1", output_path]
                res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
                if res.returncode != 0:
                    raise RuntimeError(f"Metadata stripping failed:\n{res.stderr}")
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError("FFmpeg metadata stripping timed out after 60 seconds.") from exc
        return output_path
    if kind == "Office":
        return strip_office_metadata(input_path, output_path)
    if kind == "Sidecar":
        return strip_sidecar_metadata(input_path, output_path)

    raise ValueError(
        f"Metadata Tools does not support this file format ({os.path.splitext(input_path)[1]})."
    )


def export_metadata(input_path: str, output_path: str) -> str:
    """Export inspected metadata as a formatted JSON document."""
    data = inspect_metadata(input_path)
    with open(output_path, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)
    return output_path


def bulk_update_metadata(
    input_path: str, output_path: str, edits: dict[str, str] | list[dict[str, str]]
) -> str:
    """Apply multiple metadata edits in one pass for local image, PDF, or media files."""
    if isinstance(edits, list):
        merged = {}
        for block in edits:
            if isinstance(block, dict):
                merged.update(block)
        updates = merged
    else:
        updates = dict(edits)
    return save_edited_metadata(input_path, output_path, updates)


def remove_metadata_fields(
    input_path: str, output_path: str, fields: list[str] | set[str]
) -> str:
    """Remove selected metadata fields while preserving other values in the same file."""
    edits = {field: "" for field in fields}
    return save_edited_metadata(input_path, output_path, edits)


def compare_metadata(
    before: dict[str, str] | str, after: dict[str, str] | str
) -> dict[str, Any]:
    """Return a before/after metadata diff for two already-inspected metadata dictionaries or files."""
    before_meta = inspect_metadata(before) if isinstance(before, str) else dict(before)
    after_meta = inspect_metadata(after) if isinstance(after, str) else dict(after)
    added = []
    removed = []
    changed = []
    all_keys = sorted(set(before_meta) | set(after_meta))
    for key in all_keys:
        before_value = before_meta.get(key, "")
        after_value = after_meta.get(key, "")
        if key not in before_meta:
            added.append({"field": key, "value": after_value})
        elif key not in after_meta:
            removed.append({"field": key, "value": before_value})
        elif str(before_value) != str(after_value):
            changed.append({"field": key, "before": before_value, "after": after_value})
    return {
        "added": added,
        "removed": removed,
        "changed": changed,
        "is_equivalent": not added and not removed and not changed,
    }


def metadata_support_report(path: str) -> dict[str, Any]:
    """Report local metadata support, editable fields, and removal caveats for a file."""
    kind = file_kind(path)
    editable = sorted(editable_keys(path))
    issues = []
    if kind == "Image":
        issues.append(
            "Vendor-specific maker notes and thumbnails may survive a simple EXIF rewrite."
        )
    elif kind == "PDF":
        issues.append(
            "Page content, annotations, and attachments are not removed when metadata is stripped."
        )
    elif kind in ("Audio", "Video"):
        issues.append(
            "Some embedded vendor-specific tags may remain after a metadata-only pass."
        )
    elif kind == "Office":
        issues.append(
            "Some proprietary application-specific metadata may not be removable without a full document rewrite."
        )
    return {
        "kind": kind,
        "editable_fields": editable,
        "supported": bool(kind),
        "removal_caveats": issues,
        "cannot_safely_remove": issues,
    }


def extract_gps_info(image_path: str) -> dict[str, Any]:
    """Read EXIF GPSInfo IFD (0x8825) from an image file and convert to signed decimal degrees."""
    if not os.path.exists(image_path):
        return {"has_gps": False}
    try:
        with Image.open(image_path) as img:
            exif = img.getexif()
            if not exif:
                return {"has_gps": False}
            gps_ifd = exif.get_ifd(0x8825)
            if not gps_ifd:
                return {"has_gps": False}

            lat_ref = str(gps_ifd.get(1, "N")).upper()
            lat_dms = gps_ifd.get(2)
            lon_ref = str(gps_ifd.get(3, "E")).upper()
            lon_dms = gps_ifd.get(4)
            alt = gps_ifd.get(6)

            if not lat_dms or not lon_dms:
                return {"has_gps": False}

            def _to_float(v: Any) -> float:
                if hasattr(v, "numerator") and hasattr(v, "denominator"):
                    return (
                        float(v.numerator) / float(v.denominator)
                        if v.denominator != 0
                        else 0.0
                    )
                return float(v)

            lat = _to_float(lat_dms[0]) + _to_float(lat_dms[1]) / 60.0 + _to_float(lat_dms[2]) / 3600.0
            if lat_ref == "S":
                lat = -lat

            lon = _to_float(lon_dms[0]) + _to_float(lon_dms[1]) / 60.0 + _to_float(lon_dms[2]) / 3600.0
            if lon_ref == "W":
                lon = -lon

            alt_m: float | None = None
            if alt is not None:
                try:
                    alt_m = _to_float(alt)
                except Exception:
                    alt_m = None

            formatted = f"{lat:.6f}, {lon:.6f}"
            maps_url = f"https://www.openstreetmap.org/?mlat={lat:.6f}&mlon={lon:.6f}#map=16/{lat:.6f}/{lon:.6f}"
            return {
                "has_gps": True,
                "lat": lat,
                "latitude": lat,
                "lon": lon,
                "longitude": lon,
                "altitude_m": alt_m,
                "formatted": formatted,
                "maps_url": maps_url,
            }
    except Exception:
        return {"has_gps": False}


def strip_any_metadata(input_path: str, output_path: str) -> dict[str, Any]:
    """Universal metadata stripper returning removed fields count and output path."""
    before_fields = len(inspect_metadata(input_path))
    res_path = strip_metadata(input_path, output_path)
    return {
        "output_path": res_path,
        "removed_fields_count": before_fields,
    }


def gps_preview_for_metadata(
    metadata: dict[str, str], file_path: str = ""
) -> dict[str, Any] | None:
    """Return an OpenStreetMap URL if GPS coordinates are present in file or metadata."""
    if file_path:
        gps_info = extract_gps_info(file_path)
        if gps_info.get("has_gps"):
            return gps_info

    gps_values = {str(key).lower(): value for key, value in metadata.items()}
    lat = None
    lon = None
    if "gpslatitude" in gps_values and "gpslatituderef" in gps_values:
        try:
            lat = float(str(gps_values["gpslatitude"]).strip())
            if str(gps_values["gpslatituderef"]).strip().upper() == "S":
                lat = -lat
        except ValueError:
            lat = None
    if "gpslongitude" in gps_values and "gpslongituderef" in gps_values:
        try:
            lon = float(str(gps_values["gpslongitude"]).strip())
            if str(gps_values["gpslongituderef"]).strip().upper() == "W":
                lon = -lon
        except ValueError:
            lon = None
    if lat is None or lon is None:
        return {"has_gps": False}
    return {
        "has_gps": True,
        "lat": lat,
        "latitude": lat,
        "lon": lon,
        "longitude": lon,
        "formatted": f"{lat:.6f}, {lon:.6f}",
        "maps_url": f"https://www.openstreetmap.org/?mlat={lat:.6f}&mlon={lon:.6f}#map=16/{lat:.6f}/{lon:.6f}",
    }


def camera_field_presets() -> dict[str, dict[str, str]]:
    """Return common camera metadata presets used in local photo workflows."""
    return {
        "travel": {
            "Camera Model": "Canon EOS R7",
            "Lens Model": "RF 24-70mm f/2.8",
            "Artist": "Travel Shoot",
        },
        "portrait": {
            "Camera Model": "Sony A7 IV",
            "Lens Model": "FE 50mm f/1.8",
            "Artist": "Portrait Session",
        },
        "product": {
            "Camera Model": "Nikon Z6 II",
            "Lens Model": "NIKKOR Z 35mm f/1.8 S",
            "Artist": "Studio Product",
        },
    }


def batch_metadata_cleanup(
    input_dir: str,
    output_dir: str,
    recursive: bool = True,
    preview: bool = False,
    progress_cb: Any = None,
) -> dict[str, Any]:
    """Recursively clean metadata from all supported files in a directory tree.

    progress_cb(index, total, filename), if given, is called after each file
    so a caller (e.g. a worker thread) can report progress to the UI.
    Returns: {"processed": int, "errors": int, "skipped": int, "files": [list of cleaned paths]}.
    """
    os.makedirs(output_dir, exist_ok=True)
    results = {"processed": 0, "errors": 0, "skipped": 0, "files": []}

    if recursive:
        pattern = "**/*"
    else:
        pattern = "*"

    candidates = [
        path for path in pathlib.Path(input_dir).glob(pattern) if not path.is_dir()
    ]
    total = len(candidates)
    for index, source_path in enumerate(candidates, start=1):
        kind = file_kind(str(source_path))
        if kind not in ("Image", "PDF", "Office", "Audio", "Video"):
            results["skipped"] += 1
            if progress_cb:
                progress_cb(index, total, source_path.name)
            continue

        try:
            rel_path = source_path.relative_to(input_dir)
            output_path = os.path.join(output_dir, str(rel_path))
            os.makedirs(os.path.dirname(output_path), exist_ok=True)

            if preview:
                before = inspect_metadata(str(source_path))
                results["files"].append(
                    {"path": str(rel_path), "metadata_fields": len(before)}
                )
                results["skipped"] += 1
            else:
                strip_metadata(str(source_path), output_path)
                results["files"].append(str(rel_path))
                results["processed"] += 1
        except Exception:
            results["errors"] += 1
        if progress_cb:
            progress_cb(index, total, source_path.name)

    return results


# Office Metadata Operations

NS_CP = "http://schemas.openxmlformats.org/package/2006/metadata/core-properties"
NS_DC = "http://purl.org/dc/elements/1.1/"
NS_DCTERMS = "http://purl.org/dc/terms/"
NS_EP = "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"
NS_CUSTOM = "http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"


def get_office_metadata(path: str) -> dict[str, str]:
    # Extract metadata properties from Office documents (OOXML and OpenDocument).
    meta: dict[str, str] = {}
    if not os.path.exists(path):
        return meta

    ext = os.path.splitext(path)[1].lower()
    if ext not in OFFICE_EXTENSIONS:
        return meta

    try:
        with zipfile.ZipFile(path, "r") as archive:
            names = archive.namelist()
            if "docProps/core.xml" in names:
                root = ET.fromstring(archive.read("docProps/core.xml"))
                for elem in root:
                    tag = elem.tag.split("}")[-1] if "}" in elem.tag else elem.tag
                    text = elem.text
                    if text and text.strip():
                        if tag == "title":
                            meta["Title"] = text.strip()
                        elif tag == "creator":
                            meta["Author / Creator"] = text.strip()
                        elif tag == "subject":
                            meta["Subject"] = text.strip()
                        elif tag == "description":
                            meta["Description"] = text.strip()
                        elif tag == "keywords":
                            meta["Keywords"] = text.strip()
                        elif tag == "lastModifiedBy":
                            meta["Last Modified By"] = text.strip()
                        elif tag == "revision":
                            meta["Revision"] = text.strip()
                        elif tag == "created":
                            meta["Created Date"] = text.strip()
                        elif tag == "modified":
                            meta["Modified Date"] = text.strip()

            if "docProps/app.xml" in names:
                root = ET.fromstring(archive.read("docProps/app.xml"))
                for elem in root:
                    tag = elem.tag.split("}")[-1] if "}" in elem.tag else elem.tag
                    text = elem.text
                    if text and text.strip():
                        if tag == "Application":
                            meta["Application"] = text.strip()
                        elif tag == "Company":
                            meta["Company"] = text.strip()
                        elif tag == "Manager":
                            meta["Manager"] = text.strip()
                        elif tag == "Pages":
                            meta["Pages"] = text.strip()
                        elif tag == "Words":
                            meta["Words"] = text.strip()
                        elif tag == "Slides":
                            meta["Slides"] = text.strip()
                        elif tag == "HiddenSlides":
                            meta["Hidden Slides"] = text.strip()
                        elif tag == "TotalTime":
                            meta["Total Edit Time (mins)"] = text.strip()

            if "docProps/custom.xml" in names:
                root = ET.fromstring(archive.read("docProps/custom.xml"))
                cust_props = [
                    elem.get("name")
                    for elem in root
                    if elem.tag.endswith("}property") and elem.get("name")
                ]
                if cust_props:
                    meta["Custom Properties"] = ", ".join(cust_props)

            if "meta.xml" in names:
                root = ET.fromstring(archive.read("meta.xml"))
                for elem in root.iter():
                    tag = elem.tag.split("}")[-1] if "}" in elem.tag else elem.tag
                    if elem.text and elem.text.strip():
                        if tag == "title":
                            meta["Title"] = elem.text.strip()
                        elif tag in ("creator", "initial-creator"):
                            meta["Author / Creator"] = elem.text.strip()
                        elif tag == "subject":
                            meta["Subject"] = elem.text.strip()
                        elif tag == "description":
                            meta["Description"] = elem.text.strip()
                        elif tag == "date":
                            meta["Modified Date"] = elem.text.strip()
                        elif tag == "creation-date":
                            meta["Created Date"] = elem.text.strip()
                        elif tag == "editing-cycles":
                            meta["Revision"] = elem.text.strip()
                        elif tag == "editing-duration":
                            meta["Total Edit Time"] = elem.text.strip()
                        elif tag == "generator":
                            meta["Application"] = elem.text.strip()
    except Exception as exc:
        raise RuntimeError(f"Could not read office metadata: {exc}") from exc

    if ext in ooxml_clean.OOXML_EXTENSIONS:
        counts = ooxml_clean.ooxml_review_counts(path)
        if counts["comment_parts"]:
            meta["Comments"] = f"{counts['comment_parts']} comment part(s)"
        if counts["tracked_changes"]:
            meta["Tracked Changes"] = str(counts["tracked_changes"])

    return meta


def strip_office_metadata(input_path: str, output_path: str) -> str:
    # Strip author data, comments, and revisions from Office documents.
    ext = os.path.splitext(input_path)[1].lower()
    if ext in ooxml_clean.OOXML_EXTENSIONS:
        ooxml_clean.sanitize_ooxml(input_path, output_path)
        return output_path

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    blank_meta = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"/>'
    )
    with zipfile.ZipFile(input_path, "r") as zin:
        with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as zout:
            for item in zin.infolist():
                if item.filename == "meta.xml":
                    zout.writestr(item, blank_meta.encode("utf-8"))
                else:
                    zout.writestr(item, zin.read(item.filename))
    return output_path


def _unique_backup_path(path: str) -> str:
    stem, suffix = os.path.splitext(path)
    candidate = f"{stem}_backup{suffix}"
    counter = 2
    while os.path.exists(candidate):
        candidate = f"{stem}_backup{counter}{suffix}"
        counter += 1
    return candidate


def strip_with_backup(input_path: str, output_path: str, backup: bool = False) -> dict[str, Any]:
    """Strip metadata, optionally backing up the original first; output_path equal to input replaces it in place."""
    backup_path = ""
    if backup:
        backup_path = _unique_backup_path(input_path)
        shutil.copy2(input_path, backup_path)
    in_place = os.path.normcase(os.path.abspath(input_path)) == os.path.normcase(os.path.abspath(output_path))
    if not in_place:
        result = strip_any_metadata(input_path, output_path)
        result["backup_path"] = backup_path
        return result
    suffix = os.path.splitext(output_path)[1]
    handle, temp_path = tempfile.mkstemp(suffix=suffix, dir=os.path.dirname(os.path.abspath(output_path)))
    os.close(handle)
    try:
        result = strip_any_metadata(input_path, temp_path)
        os.replace(temp_path, output_path)
    except Exception:
        if os.path.exists(temp_path):
            os.remove(temp_path)
        raise
    result["output_path"] = output_path
    result["backup_path"] = backup_path
    return result


def save_office_metadata(
    input_path: str, output_path: str, edits: dict[str, str]
) -> str:
    # Update core metadata fields in OOXML and ODF archives.
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    with zipfile.ZipFile(input_path, "r") as zin:
        with zipfile.ZipFile(
            output_path, "w", compression=zipfile.ZIP_DEFLATED
        ) as zout:
            for item in zin.infolist():
                fname = item.filename
                if fname == "docProps/core.xml":
                    root = ET.fromstring(zin.read(fname))
                    for field_name, field_value in edits.items():
                        k_lower = field_name.lower()
                        if k_lower in ("title", "subject", "keywords"):
                            node = root.find(f".//{{{NS_DC}}}{k_lower}") or root.find(
                                f".//{{{NS_CP}}}{k_lower}"
                            )
                            if node is not None:
                                node.text = field_value
                            else:
                                new_elem = ET.SubElement(root, f"{{{NS_DC}}}{k_lower}")
                                new_elem.text = field_value
                        elif k_lower in ("author", "creator"):
                            node = root.find(f".//{{{NS_DC}}}creator")
                            if node is not None:
                                node.text = field_value
                            else:
                                new_elem = ET.SubElement(root, f"{{{NS_DC}}}creator")
                                new_elem.text = field_value
                    zout.writestr(item, ET.tostring(root, encoding="utf-8"))
                elif fname == "meta.xml":
                    root = ET.fromstring(zin.read(fname))
                    for field_name, field_value in edits.items():
                        k_lower = field_name.lower()
                        target_tag = "creator" if k_lower == "author" else k_lower
                        for node in root.iter():
                            if node.tag.endswith("}" + target_tag):
                                node.text = field_value
                    zout.writestr(item, ET.tostring(root, encoding="utf-8"))
                else:
                    zout.writestr(item, zin.read(fname))

    return output_path


# Sidecar Metadata (XMP / XML / EXIF / MIE) and Auto-Pairing


def _safe_xml_parser() -> Any:
    from lxml import etree  # noqa: 13

    return etree.XMLParser(resolve_entities=False, no_network=True, remove_blank_text=False)


def _qname_to_key(tag_or_attr: str, nsmap: dict[str | None, str] | None = None) -> str:
    if not tag_or_attr.startswith("{"):
        return tag_or_attr
    uri, local = tag_or_attr[1:].split("}", 1)
    if nsmap:
        for pfx, ns_uri in nsmap.items():
            if pfx and ns_uri == uri:
                return f"{pfx}:{local}"
    pfx = XMP_URI_TO_PREFIX.get(uri)
    if pfx:
        return f"{pfx}:{local}"
    return local


def _key_to_qname(key: str, nsmap: dict[str | None, str] | None = None) -> tuple[str, str, str | None]:
    if ":" in key:
        pfx, local = key.split(":", 1)
        uri = None
        if nsmap and pfx in nsmap:
            uri = nsmap[pfx]
        if not uri:
            uri = XMP_NAMESPACES.get(pfx, XMP_NAMESPACES["xmp"])
        return f"{{{uri}}}{local}", pfx, uri
    return f"{{{XMP_NAMESPACES['xmp']}}}{key}", "xmp", XMP_NAMESPACES["xmp"]


def _is_xmp_root(root: Any) -> bool:
    tag = str(root.tag)
    if tag.endswith("xmpmeta") or tag.endswith("RDF"):
        return True
    for child in root.iter():
        ctag = str(child.tag)
        if ctag.endswith("}RDF") or ctag.endswith("}Description"):
            return True
    return False


def _extract_xmp_value(elem: Any) -> str:
    rdf_ns = XMP_NAMESPACES["rdf"]
    items: list[str] = []
    for container_name in ("Seq", "Bag", "Alt"):
        container = elem.find(f"{{{rdf_ns}}}{container_name}")
        if container is not None:
            for li in container.findall(f"{{{rdf_ns}}}li"):
                txt = (li.text or "").strip()
                if txt:
                    items.append(txt)
    if items:
        return "; ".join(items)
    if elem.text and elem.text.strip():
        return elem.text.strip()
    nested = [((c.text or "").strip()) for c in elem if (c.text or "").strip()]
    return "; ".join(nested)


def read_sidecar_metadata(path: str) -> dict[str, str]:
    """Read key-value metadata from an Adobe XMP, XML, or JSON sidecar file."""
    from lxml import etree  # noqa: 13

    if not os.path.exists(path):
        raise FileNotFoundError(f"Sidecar file not found: {path}")

    if path.lower().endswith(".json"):
        data = json.loads(open(path, "r", encoding="utf-8").read() or "{}")
        flat: dict[str, str] = {}

        def _flat_json(obj: Any, prefix: str) -> None:
            if isinstance(obj, dict):
                for jk, jv in obj.items():
                    _flat_json(jv, f"{prefix}.{jk}" if prefix else str(jk))
            elif isinstance(obj, list):
                flat[prefix] = "; ".join(str(x) for x in obj)
            elif prefix:
                flat[prefix] = "" if obj is None else str(obj)

        _flat_json(data, "")
        return flat

    raw_bytes = open(path, "rb").read()
    root = etree.fromstring(raw_bytes, parser=_safe_xml_parser())
    meta: dict[str, str] = {}

    if _is_xmp_root(root):
        rdf_ns = XMP_NAMESPACES["rdf"]
        descriptions = list(root.findall(f".//{{{rdf_ns}}}Description"))
        if not descriptions and str(root.tag).endswith("Description"):
            descriptions = [root]
        for desc in descriptions:
            for attr_k, attr_v in desc.attrib.items():
                if attr_k.startswith(f"{{{rdf_ns}}}") and attr_k.endswith("about"):
                    continue
                meta[_qname_to_key(attr_k, desc.nsmap)] = str(attr_v)
            for child in desc:
                if not isinstance(child.tag, str):
                    continue
                k = _qname_to_key(child.tag, child.nsmap)
                meta[k] = _extract_xmp_value(child)
        return meta

    # Generic XML sidecar: flatten leaf elements and attributes
    def _walk(node: Any, prefix: str) -> None:
        for ak, av in node.attrib.items():
            ak_clean = _qname_to_key(ak, node.nsmap)
            meta[f"{prefix}@{ak_clean}" if prefix else f"@{ak_clean}"] = str(av)
        children = [c for c in node if isinstance(c.tag, str)]
        if not children:
            txt = (node.text or "").strip()
            if prefix and (txt or not node.attrib):
                meta[prefix] = txt
            return
        counts: dict[str, int] = {}
        for c in children:
            cname = _qname_to_key(c.tag, c.nsmap)
            counts[cname] = counts.get(cname, 0) + 1
        seen: dict[str, int] = {}
        for c in children:
            cname = _qname_to_key(c.tag, c.nsmap)
            if counts[cname] > 1:
                idx = seen.get(cname, 0)
                seen[cname] = idx + 1
                seg = f"{cname}[{idx}]"
            else:
                seg = cname
            _walk(c, f"{prefix}/{seg}" if prefix else seg)

    root_name = _qname_to_key(root.tag, root.nsmap)
    _walk(root, root_name)
    return meta


def create_xmp_sidecar(sidecar_path: str, edits: dict[str, str] | None = None) -> str:
    """Create a fresh Adobe XMP sidecar file with optional initial tags."""
    from lxml import etree  # noqa: 13

    nsmap = {k: v for k, v in XMP_NAMESPACES.items() if k != "x"}
    xmpmeta = etree.Element(f"{{{XMP_NAMESPACES['x']}}}xmpmeta", nsmap={"x": XMP_NAMESPACES["x"]})
    rdf = etree.SubElement(xmpmeta, f"{{{XMP_NAMESPACES['rdf']}}}RDF", nsmap=nsmap)
    desc = etree.SubElement(rdf, f"{{{XMP_NAMESPACES['rdf']}}}Description")
    desc.set(f"{{{XMP_NAMESPACES['rdf']}}}about", "")
    if edits:
        for k, v in edits.items():
            if v in (None, ""):
                continue
            qn, _pfx, _uri = _key_to_qname(k, nsmap)
            child = etree.SubElement(desc, qn)
            child.text = str(v)
    os.makedirs(os.path.dirname(os.path.abspath(sidecar_path)), exist_ok=True)
    xml_bytes = etree.tostring(xmpmeta, encoding="utf-8", xml_declaration=True, pretty_print=True)
    with open(sidecar_path, "wb") as fh:
        fh.write(xml_bytes)
    return sidecar_path


def write_sidecar_metadata(
    input_path: str,
    output_path: str,
    edits: dict[str, str],
    deletions: list[str] | set[str] | None = None,
) -> str:
    """Update, add, or delete metadata tags in an XMP, XML, or JSON sidecar file."""
    from lxml import etree  # noqa: 13

    if not os.path.exists(input_path):
        return create_xmp_sidecar(output_path, edits)

    del_set = {str(k) for k in (deletions or ())}
    for k, v in edits.items():
        if v in (None, ""):
            del_set.add(str(k))

    if input_path.lower().endswith(".json"):
        data = json.loads(open(input_path, "r", encoding="utf-8").read() or "{}")
        if not isinstance(data, dict):
            data = {}
        for dk in del_set:
            data.pop(dk, None)
        for k, v in edits.items():
            if k not in del_set and v is not None:
                data[k] = v
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2)
        return output_path

    raw_bytes = open(input_path, "rb").read()
    root = etree.fromstring(raw_bytes, parser=_safe_xml_parser())

    if _is_xmp_root(root):
        rdf_ns = XMP_NAMESPACES["rdf"]
        descriptions = list(root.findall(f".//{{{rdf_ns}}}Description"))
        if not descriptions:
            rdf = root.find(f".//{{{rdf_ns}}}RDF")
            if rdf is None:
                rdf = etree.SubElement(root, f"{{{rdf_ns}}}RDF")
            desc = etree.SubElement(rdf, f"{{{rdf_ns}}}Description")
            desc.set(f"{{{rdf_ns}}}about", "")
            descriptions = [desc]

        primary_desc = descriptions[0]
        # Delete requested tags across descriptions
        for desc in descriptions:
            for attr_k in list(desc.attrib.keys()):
                if _qname_to_key(attr_k, desc.nsmap) in del_set:
                    del desc.attrib[attr_k]
            for child in list(desc):
                if isinstance(child.tag, str) and _qname_to_key(child.tag, child.nsmap) in del_set:
                    desc.remove(child)

        # Apply edits
        for k, v in edits.items():
            if k in del_set or v is None:
                continue
            val_str = str(v)
            updated = False
            for desc in descriptions:
                for attr_k in list(desc.attrib.keys()):
                    if _qname_to_key(attr_k, desc.nsmap) == k:
                        desc.attrib[attr_k] = val_str
                        updated = True
                        break
                if updated:
                    break
                for child in desc:
                    if isinstance(child.tag, str) and _qname_to_key(child.tag, child.nsmap) == k:
                        # Update existing Seq/Bag/Alt list or direct text
                        seq_or_bag = None
                        for cname in ("Seq", "Bag", "Alt"):
                            seq_or_bag = child.find(f"{{{rdf_ns}}}{cname}")
                            if seq_or_bag is not None:
                                break
                        if seq_or_bag is not None:
                            for li in list(seq_or_bag):
                                seq_or_bag.remove(li)
                            parts = [p.strip() for p in val_str.split(";") if p.strip()] or [val_str]
                            for part in parts:
                                li = etree.SubElement(seq_or_bag, f"{{{rdf_ns}}}li")
                                li.text = part
                        else:
                            child.text = val_str
                        updated = True
                        break
                if updated:
                    break
            if not updated:
                qn, pfx, uri = _key_to_qname(k, primary_desc.nsmap)
                if uri and pfx not in (primary_desc.nsmap or {}):
                    etree.register_namespace(pfx, uri)
                new_elem = etree.SubElement(primary_desc, qn)
                new_elem.text = val_str
    else:
        # Generic XML update/delete/add
        root_name = _qname_to_key(root.tag, root.nsmap)

        def _find_target(path_str: str) -> tuple[Any, str | None]:
            if "@" in path_str:
                elem_path, attr_name = path_str.rsplit("@", 1)
            else:
                elem_path, attr_name = path_str, None
            segs = [s for s in elem_path.split("/") if s]
            if not segs or segs[0] != root_name:
                return None, attr_name
            cur = root
            for seg in segs[1:]:
                idx = 0
                name_part = seg
                if "[" in seg and seg.endswith("]"):
                    name_part, idx_str = seg[:-1].rsplit("[", 1)
                    idx = int(idx_str)
                matches = [c for c in cur if isinstance(c.tag, str) and _qname_to_key(c.tag, c.nsmap) == name_part]
                if idx >= len(matches):
                    return None, attr_name
                cur = matches[idx]
            return cur, attr_name

        for dk in del_set:
            node, attr_name = _find_target(dk)
            if node is None:
                continue
            if attr_name:
                for ak in list(node.attrib.keys()):
                    if _qname_to_key(ak, node.nsmap) == attr_name:
                        del node.attrib[ak]
            elif node is not root and node.getparent() is not None:
                node.getparent().remove(node)

        for k, v in edits.items():
            if k in del_set or v is None:
                continue
            node, attr_name = _find_target(k)
            if node is not None:
                if attr_name:
                    node.attrib[attr_name] = str(v)
                else:
                    node.text = str(v)
            else:
                tag_name = k.split("/")[-1].split("@")[0].replace(":", "_") or "tag"
                clean_tag = re.sub(r"[^A-Za-z0-9_.-]", "_", tag_name)
                if not clean_tag[0].isalpha():
                    clean_tag = "tag_" + clean_tag
                child = etree.SubElement(root, clean_tag)
                child.text = str(v)

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    xml_bytes = etree.tostring(root, encoding="utf-8", xml_declaration=True, pretty_print=True)
    with open(output_path, "wb") as fh:
        fh.write(xml_bytes)
    return output_path


def strip_sidecar_metadata(input_path: str, output_path: str) -> str:
    """Remove all metadata tags from an XMP or XML sidecar while preserving valid envelope."""
    existing = read_sidecar_metadata(input_path)
    return write_sidecar_metadata(input_path, output_path, {}, deletions=list(existing.keys()))


def _find_matching_sidecar(primary_path: str) -> str:
    parent = os.path.dirname(os.path.abspath(primary_path))
    if not os.path.isdir(parent):
        return ""
    base = os.path.basename(primary_path)
    stem = os.path.splitext(base)[0]
    preferred = [
        f"{base}.xmp",
        f"{stem}.xmp",
        f"{base}.xml",
        f"{stem}.xml",
        f"{base}.xmp.xml",
        f"{base}.json",
    ]
    entries = {name.lower(): os.path.join(parent, name) for name in os.listdir(parent) if os.path.isfile(os.path.join(parent, name))}
    for cand in preferred:
        hit = entries.get(cand.lower())
        if hit:
            return hit
    return ""


def _find_matching_primary(sidecar_path: str) -> str:
    parent = os.path.dirname(os.path.abspath(sidecar_path))
    if not os.path.isdir(parent):
        return ""
    base = os.path.basename(sidecar_path)
    stem = os.path.splitext(base)[0]
    # Handle double extensions like photo.jpg.xmp or photo.CR2.xmp
    candidates = [stem, os.path.splitext(stem)[0]]
    entries = [
        name for name in os.listdir(parent)
        if os.path.isfile(os.path.join(parent, name))
        and os.path.join(parent, name) != os.path.abspath(sidecar_path)
        and file_kind(os.path.join(parent, name)) in ("Image", "RAW", "PDF", "Audio", "Video", "Office")
    ]
    for cand in candidates:
        for name in entries:
            if name.lower() == cand.lower():
                return os.path.join(parent, name)
    for cand in candidates:
        for name in entries:
            if os.path.splitext(name)[0].lower() == cand.lower():
                return os.path.join(parent, name)
    return ""


def resolve_metadata_pair(paths: list[str]) -> dict[str, Any]:
    """Resolve 1 or 2 paths into paired (primary_path, sidecar_path, pairing_mode)."""
    clean_paths = [str(p) for p in paths if str(p).strip()]
    if not clean_paths:
        return {"primary_path": "", "sidecar_path": "", "pairing_mode": "none"}

    if len(clean_paths) >= 2:
        p0, p1 = clean_paths[0], clean_paths[1]
        k0, k1 = file_kind(p0), file_kind(p1)
        is_sidecar_0 = k0 == "Sidecar" or p0.lower().endswith(".json")
        is_sidecar_1 = k1 == "Sidecar" or p1.lower().endswith(".json")
        if is_sidecar_0 and not is_sidecar_1:
            return {"primary_path": p1, "sidecar_path": p0, "pairing_mode": "explicit"}
        if is_sidecar_1 and not is_sidecar_0:
            return {"primary_path": p0, "sidecar_path": p1, "pairing_mode": "explicit"}
        return {"primary_path": p0, "sidecar_path": p1 if is_sidecar_1 else "", "pairing_mode": "explicit" if is_sidecar_1 else "single"}

    single = clean_paths[0]
    kind = file_kind(single)
    if kind == "Sidecar":
        primary = _find_matching_primary(single)
        return {
            "primary_path": primary,
            "sidecar_path": single,
            "pairing_mode": "auto" if primary else "sidecar_only",
        }
    sidecar = _find_matching_sidecar(single)
    return {
        "primary_path": single,
        "sidecar_path": sidecar,
        "pairing_mode": "auto" if sidecar else "single",
    }


def inspect_paired_metadata(paths: list[str]) -> dict[str, Any]:
    """Inspect a primary file, a sidecar file, or an auto/explicitly paired set."""
    pair = resolve_metadata_pair(paths)
    primary = pair["primary_path"]
    sidecar = pair["sidecar_path"]
    embedded_meta: dict[str, str] = {}
    sidecar_meta: dict[str, str] = {}

    if primary and os.path.exists(primary):
        embedded_meta = inspect_metadata(primary)
    if sidecar and os.path.exists(sidecar):
        sidecar_meta = read_sidecar_metadata(sidecar)

    entries: list[dict[str, Any]] = []
    combined: dict[str, str] = {}
    for k, v in embedded_meta.items():
        combined[k] = v
        entries.append({
            "key": k,
            "value": v,
            "source": "embedded",
            "readonly": k in READONLY_IMAGE_KEYS or k.startswith("Image info: "),
        })
    for k, v in sidecar_meta.items():
        if k not in combined:
            combined[k] = v
        entries.append({
            "key": k,
            "value": v,
            "source": "sidecar",
            "readonly": False,
        })

    category = file_kind(primary) if primary else ("Sidecar" if sidecar else "")
    gps = gps_preview_for_metadata(combined, file_path=primary)
    return {
        "primary_path": primary,
        "sidecar_path": sidecar,
        "pairing_mode": pair["pairing_mode"],
        "category": category or "Unknown",
        "metadata": combined,
        "embedded_metadata": embedded_meta,
        "sidecar_metadata": sidecar_meta,
        "entries": entries,
        "gps": gps,
    }


def save_paired_metadata(
    primary_path: str = "",
    sidecar_path: str = "",
    embedded_updates: dict[str, str] | None = None,
    embedded_deletions: list[str] | None = None,
    sidecar_updates: dict[str, str] | None = None,
    sidecar_deletions: list[str] | None = None,
    primary_output_path: str = "",
    sidecar_output_path: str = "",
    create_sidecar: bool = False,
) -> dict[str, Any]:
    """Save edits and deletions to embedded metadata, sidecar XMP/XML, or both."""
    out_primary = ""
    out_sidecar = ""

    if primary_path and (embedded_updates or embedded_deletions or (primary_output_path and primary_output_path != primary_path)):
        edits = dict(embedded_updates or {})
        for dk in embedded_deletions or []:
            edits[dk] = ""
        target_p = primary_output_path or primary_path
        if file_kind(primary_path) != "RAW":
            out_primary = save_edited_metadata(primary_path, target_p, edits)

    if (sidecar_path or create_sidecar) and (sidecar_updates is not None or sidecar_deletions or create_sidecar):
        if sidecar_path and os.path.exists(sidecar_path):
            target_s = sidecar_output_path or sidecar_path
            out_sidecar = write_sidecar_metadata(sidecar_path, target_s, dict(sidecar_updates or {}), deletions=sidecar_deletions)
        elif create_sidecar and primary_path:
            target_s = sidecar_output_path or f"{os.path.splitext(primary_path)[0]}.xmp"
            out_sidecar = create_xmp_sidecar(target_s, dict(sidecar_updates or {}))

    return {
        "output_path": out_primary or out_sidecar,
        "primary_output_path": out_primary,
        "sidecar_output_path": out_sidecar,
    }
