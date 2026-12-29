@echo off
setlocal
chcp 65001 >nul
set PYTHONUTF8=1
title AItoNovel
cd /d "%~dp0"

python -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
if not errorlevel 1 (
    echo [AItoNovel] Starting with: python
    python "%~dp0server.py"
    goto :after_run
)

py -3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
if not errorlevel 1 (
    echo [AItoNovel] Starting with: py -3
    py -3 "%~dp0server.py"
    goto :after_run
)

python3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
if not errorlevel 1 (
    echo [AItoNovel] Starting with: python3
    python3 "%~dp0server.py"
    goto :after_run
)

for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*" "C:\Python3*" "%ProgramFiles%\Python3*") do (
    if exist "%%~D\python.exe" (
        "%%~D\python.exe" -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
        if not errorlevel 1 (
            echo [AItoNovel] Starting with: %%~D\python.exe
            "%%~D\python.exe" "%~dp0server.py"
            goto :after_run
        )
    )
)

echo ============================================================
echo [ERROR] No working Python 3.10+ found on this PC.
echo (Note: Windows Store python.exe alias is not a real Python.)
echo.
echo Please install Python 3.10+ from https://www.python.org/downloads/
echo and check "Add python.exe to PATH" during installation.
echo ============================================================
pause
exit /b 1

:after_run
if errorlevel 1 (
    echo.
    echo [ERROR] Server exited with error code %errorlevel%.
)
pause
