# PyInstaller hook ensuring all dynamic WebApi mixins and feature modules/data are bundled.
from PyInstaller.utils.hooks import collect_data_files, collect_submodules

hiddenimports = (
    collect_submodules("app.web.api")
    + collect_submodules("app.features")
    + collect_submodules("app.core")
    + collect_submodules("app.system")
)
datas = collect_data_files("app.features")
