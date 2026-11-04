@echo off
rem Chrome starts this; it runs host.ps1 in Windows PowerShell on the same input and output.
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0host.ps1"
