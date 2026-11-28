# PyInstaller hook filtering Google Discovery documents to YouTube v3 only.
from PyInstaller.utils.hooks import collect_data_files, copy_metadata


def _keep_discovery_entry(entry: tuple[str, str]) -> bool:
    src = str(entry[0]).replace("\\", "/")
    if "/discovery_cache/documents/" in src or "\\discovery_cache\\documents\\" in entry[0]:
        return src.endswith("/youtube.v3.json")
    return True


datas = copy_metadata("google_api_python_client")
datas += [
    item
    for item in collect_data_files(
        "googleapiclient.discovery_cache",
        excludes=["*.txt", "**/__pycache__"],
    )
    if _keep_discovery_entry(item)
]
