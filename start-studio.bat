@echo off
chcp 65001 >nul
setlocal
set "STUDIO_ROOT=%~dp0"
if "%STUDIO_ROOT:~-1%"=="\" set "STUDIO_ROOT=%STUDIO_ROOT:~0,-1%"
set "KARAOKE_STUDIO_ROOT=%STUDIO_ROOT%"
title NicoKara Web Studio (http://127.0.0.1:8765)
cd /d "%STUDIO_ROOT%\web_studio"

set "PY_EXE=%STUDIO_ROOT%\repo\.venv\Scripts\python.exe"
if not exist "%PY_EXE%" (
  echo [Error] Python virtualenv not found: %PY_EXE%
  echo Please run install.ps1 in PowerShell first.
  pause
  exit /b 1
)

if not exist "%STUDIO_ROOT%\web_studio\static_dist\index.html" (
  echo [Error] Frontend bundle not found: web_studio\static_dist\index.html
  echo Please run: cd web_studio\frontend ^&^& npm ci ^&^& npm run build
  pause
  exit /b 1
)

echo Starting NicoKara Web Studio ...
echo URL: http://127.0.0.1:8765
start "" "http://127.0.0.1:8765"
"%PY_EXE%" "%STUDIO_ROOT%\web_studio\server.py"
pause
