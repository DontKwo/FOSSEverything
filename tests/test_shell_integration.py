"""Unit tests for shell integration and file routing."""
import os
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch, mock_open, MagicMock
from app.system import shell_integration


class TestShellIntegration(unittest.TestCase):
    def test_extension_classification(self) -> None:
        self.assertIn(".pdf", shell_integration.PDF_EXTENSIONS)
        self.assertIn(".png", shell_integration.IMAGE_EXTENSIONS)
        self.assertIn(".mp4", shell_integration.MEDIA_EXTENSIONS)
        self.assertIn(".json", shell_integration.DATA_EXTENSIONS)
        self.assertIn(".stl", shell_integration.MODEL3D_EXTENSIONS)
        self.assertIn(".step", shell_integration.MODEL3D_EXTENSIONS)

    def test_shell_registration_interface(self) -> None:
        # Function returns a tuple[bool, str] on any platform
        ok, msg = shell_integration.register_shell_context_menu()
        self.assertIsInstance(ok, bool)
        self.assertIsInstance(msg, str)

        ok_un, msg_un = shell_integration.unregister_shell_context_menu()
        self.assertIsInstance(ok_un, bool)
        self.assertIsInstance(msg_un, str)

    @patch("os.path.abspath")
    def test_resolve_windows_command(self, mock_abspath: MagicMock) -> None:
        dummy_exe = os.path.join("dummy", "path.exe")
        mock_abspath.return_value = dummy_exe
        cmd = shell_integration._resolve_windows_command(exe_path=dummy_exe)
        self.assertTrue(cmd.endswith(' "%1"'))
        self.assertTrue(cmd.startswith(f'"{dummy_exe}"'))

    @patch.object(shell_integration.sys, "platform", "linux")
    @patch("os.makedirs")
    @patch("shutil.which")
    @patch("subprocess.run")
    @patch("shutil.copyfile")
    def test_linux_registration_command_args(self, mock_copyfile: MagicMock, mock_run: MagicMock, mock_which: MagicMock, mock_makedirs: MagicMock) -> None:
        mock_which.return_value = None
        with patch("builtins.open", mock_open()) as mocked_file:
            ok, msg = shell_integration._register_linux(exe_path="/usr/bin/dummy")
            self.assertTrue(ok, msg)

            # Get the string written to the file
            write_calls = mocked_file().write.call_args_list
            written_content = "".join(call_arg[0][0] for call_arg in write_calls)

            self.assertIn("Exec=/usr/bin/dummy %F", written_content)
            self.assertIn("Icon=fosseverything", written_content)

    def test_app_png_icon_path(self) -> None:
        png_path = shell_integration.app_png_icon_path()
        self.assertTrue(isinstance(png_path, str))
        self.assertTrue(png_path.endswith("icon.png"))

    @patch("os.makedirs")
    @patch("os.chmod")
    def test_macos_registration_command_args(self, mock_chmod: MagicMock, mock_makedirs: MagicMock) -> None:
        with patch("builtins.open", mock_open()) as mocked_file:
            shell_integration._register_macos(exe_path="/Applications/Dummy.app/Contents/MacOS/Dummy")

            write_calls = mocked_file().write.call_args_list
            written_content = "".join(call_arg[0][0] for call_arg in write_calls)

            self.assertIn('exec /Applications/Dummy.app/Contents/MacOS/Dummy "$@"', written_content)

    def test_unregister_windows_cleans_capabilities_and_progids(self) -> None:
        deleted_keys: list[str] = []
        deleted_values: list[tuple[str, str]] = []

        class _FakeKey:
            def __init__(self, sub_key: str) -> None:
                self.sub_key = sub_key

            def __enter__(self) -> "_FakeKey":
                return self

            def __exit__(self, exc_type: object, exc_val: object, exc_tb: object) -> None:
                return None

        def fake_open_key(root: object, sub_key: str, reserved: int = 0, access: int = 0) -> _FakeKey:
            return _FakeKey(sub_key)

        def fake_enum_key(key: _FakeKey, index: int) -> str:
            raise OSError("no more children")

        def fake_delete_key(root: object, sub_key: str) -> None:
            deleted_keys.append(sub_key)

        def fake_delete_value(key: _FakeKey, value_name: str) -> None:
            deleted_values.append((key.sub_key, value_name))

        fake_winreg = SimpleNamespace(
            HKEY_CURRENT_USER="HKCU",
            KEY_ALL_ACCESS=1,
            KEY_SET_VALUE=2,
            OpenKey=fake_open_key,
            EnumKey=fake_enum_key,
            DeleteKey=fake_delete_key,
            DeleteValue=fake_delete_value,
        )
        fake_shell32 = MagicMock()
        fake_windll = SimpleNamespace(shell32=fake_shell32)

        with patch.object(shell_integration.sys, "platform", "win32"):
            with patch.dict(sys.modules, {"winreg": fake_winreg}):
                with patch.object(shell_integration.ctypes, "windll", fake_windll, create=True):
                    ok, msg = shell_integration._unregister_windows()

        self.assertTrue(ok, msg)
        self.assertIn(r"Software\Classes\*\shell\FOSSEverything", deleted_keys)
        self.assertIn(r"Software\Classes\Directory\shell\FOSSEverything", deleted_keys)
        self.assertIn(r"Software\FOSSEverything", deleted_keys)
        self.assertIn(r"Software\Classes\FOSSEverything.pdf", deleted_keys)
        self.assertIn((r"Software\RegisteredApplications", "FOSSEverything"), deleted_values)
        self.assertIn((r"Software\Classes\.pdf\OpenWithProgids", "FOSSEverything.pdf"), deleted_values)
        fake_shell32.SHChangeNotify.assert_called_once_with(0x08000000, 0x0000, None, None)


if __name__ == "__main__":
    unittest.main()
