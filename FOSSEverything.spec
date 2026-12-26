import os
import sys
from PyInstaller.utils.hooks import collect_all, collect_data_files, collect_dynamic_libs, collect_submodules

ROOT_DIR = SPECPATH

# Collect ffmpeg binaries dynamically
ffmpeg_datas = []
try:
    import imageio_ffmpeg
    ffmpeg_bin_dir = os.path.dirname(imageio_ffmpeg.get_ffmpeg_exe())
    if os.path.exists(ffmpeg_bin_dir):
        ffmpeg_datas.append((ffmpeg_bin_dir, 'imageio_ffmpeg/binaries'))
except Exception:
    pass

assets_dir = os.path.join(ROOT_DIR, 'assets')
assets_datas = [(assets_dir, 'assets')] if os.path.exists(assets_dir) else []
web_dir = os.path.join(ROOT_DIR, 'app', 'web')
web_datas = [(web_dir, 'app/web')] if os.path.exists(web_dir) else []

# Collect pywebview interop libraries for frozen mode
import webview
webview_lib_dir = os.path.join(os.path.dirname(webview.__file__), 'lib')
webview_datas = []
if os.path.exists(webview_lib_dir):
    webview_datas.append((webview_lib_dir, 'webview/lib'))
    webview_datas.append((webview_lib_dir, '.'))

# Collect language_tool_python package data (integrity.toml etc)
lt_datas, lt_binaries, lt_hidden = [], [], []
try:
    lt_datas, lt_binaries, lt_hidden = collect_all('language_tool_python')
except Exception:
    pass

# Collect pint unit definitions
pint_datas, pint_binaries, pint_hidden = [], [], []
try:
    pint_datas, pint_binaries, pint_hidden = collect_all('pint')
except Exception:
    pass

# Built-in CAD backend (cadquery-ocp) ships native binaries PyInstaller's
# static analysis can't discover on its own; always collect it so every
# frozen build supports STEP/IGES out of the box.
ocp_datas, ocp_binaries, ocp_hidden = collect_all('OCP')

sherlock_data = os.path.join(ROOT_DIR, 'app', 'features', 'sherlock', 'data.json')
sherlock_datas = [(sherlock_data, 'app/features/sherlock')] if os.path.isfile(sherlock_data) else []
data_brokers_dir = os.path.join(ROOT_DIR, 'app', 'features', 'data_brokers', 'vendor', 'data')
data_brokers_datas = [(data_brokers_dir, 'app/features/data_brokers/vendor/data')] if os.path.isdir(data_brokers_dir) else []

# Collect dynamic app submodules, package data, and native binaries.
app_hidden = collect_submodules('app') + collect_submodules('rembg')
app_datas = collect_data_files('app.features') + collect_data_files('spellchecker') + collect_data_files('barcode')
app_binaries = collect_dynamic_libs('onnxruntime') + collect_dynamic_libs('pillow_heif') + collect_dynamic_libs('rawpy')
version_txt = os.path.join(ROOT_DIR, 'build', 'app_version.txt')
version_datas = [(version_txt, '.')] if os.path.isfile(version_txt) else []

a = Analysis(
    [os.path.join(ROOT_DIR, 'main.py')],
    pathex=[ROOT_DIR],
    binaries=[] + app_binaries + ocp_binaries + lt_binaries + pint_binaries,
    datas=assets_datas + web_datas + version_datas + app_datas + ffmpeg_datas + ocp_datas + lt_datas + webview_datas + pint_datas + sherlock_datas + data_brokers_datas,
    hiddenimports=['webview', 'pythonnet', 'clr_loader', 'bottle', 'proxy_tools', 'pymupdf', 'fitz', 'PIL', 'PIL.Image', 'imageio_ffmpeg', 'mutagen', 'tinytag', 'yaml', 'cv2', 'trimesh', 'shapely', 'mapbox_earcut', 'psutil', 'matplotlib', 'pint', 'yt_dlp'] + app_hidden + ocp_hidden + lt_hidden + pint_hidden,
    hookspath=[os.path.join(ROOT_DIR, 'scripts', 'pyinstaller_hooks')],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['PyQt6', 'PyQt6.QtCore', 'PyQt6.QtGui', 'PyQt6.QtWidgets', 'PyQt5', 'PySide6', 'PySide2', 'tkinter', 'wx', 'pytest', 'playwright', 'IPython', 'jupyter', 'notebook', 'numpy.testing', 'scipy.tests', 'matplotlib.tests', 'pydoc_data'],
    noarchive=False,
    optimize=0,
)


def _keep_bundle_data(entry: tuple[str, str, str]) -> bool:
    # Drop unused Google Discovery schemas while retaining YouTube v3 schema.
    norm = str(entry[0]).replace('\\', '/')
    if 'googleapiclient/discovery_cache/documents/' in norm:
        return norm.endswith('/youtube.v3.json')
    return True


a.datas = [entry for entry in a.datas if _keep_bundle_data(entry)]
pyz = PYZ(a.pure)

# UPX shrinks the distributable but decompresses every native DLL/pyd at load
# time; with VTK/OpenCV/SciPy's large binary set, that tax outweighs the size win.
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='FOSSEverything',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=(
        os.path.join(assets_dir, 'icon.icns')
        if sys.platform == 'darwin' and os.path.exists(os.path.join(assets_dir, 'icon.icns'))
        else (os.path.join(assets_dir, 'icon.ico') if os.path.exists(os.path.join(assets_dir, 'icon.ico')) else None)
    ),
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name='FOSSEverything',
)

if sys.platform == 'darwin':
    app = BUNDLE(
        coll,
        name='FOSSEverything.app',
        icon=os.path.join(assets_dir, 'icon.icns') if os.path.exists(os.path.join(assets_dir, 'icon.icns')) else None,
        bundle_identifier='com.fosseverything.desktop',
    )
