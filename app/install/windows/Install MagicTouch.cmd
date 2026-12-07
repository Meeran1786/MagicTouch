@echo off
rem MagicTouch wall installer for Windows 10 and 11. Double-click it; Windows asks for permission once.
cd /d "%~dp0"
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath \"%~f0\" -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\install\windows\install.ps1" -Package "%~dp0."
echo.
pause
