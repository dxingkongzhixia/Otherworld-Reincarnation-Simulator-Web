@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "PY_CMD="
if /i "%ISEKAI_FORCE_EMBEDDED_PYTHON%"=="1" goto :embedded

python -c "import sys, sqlite3; raise SystemExit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 set "PY_CMD=python"
if not defined PY_CMD (
  py -3 -c "import sys, sqlite3; raise SystemExit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
  if not errorlevel 1 set "PY_CMD=py -3"
)

if defined PY_CMD (
  %PY_CMD% "%~dp0tools\serve.py" %*
  set "RC=%errorlevel%"
  if not "%RC%"=="0" pause
  exit /b %RC%
)

:embedded
echo System Python 3.8+ not found; using bundled Python runtime...
set "BUNDLED_PY="
for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\embedded-python.ps1" -Platform win-x64 -PrintPath`) do set "BUNDLED_PY=%%P"
if not defined BUNDLED_PY (
  echo Failed to prepare the bundled Python runtime.
  pause
  exit /b 1
)
"%BUNDLED_PY%" "%~dp0tools\serve.py" %*
set "RC=%errorlevel%"
if not "%RC%"=="0" pause
exit /b %RC%
