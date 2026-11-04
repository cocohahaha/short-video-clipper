@echo off
rem Double-click to install the YouTube helper. Run "install-windows.cmd uninstall" to remove it.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-windows.ps1" %*
pause
