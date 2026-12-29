@echo off
chcp 65001 >nul
set PYTHONUTF8=1
title AItoNovel
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Python 3 not found. Please install Python 3.8+ and check Add to PATH.
    pause
    exit /b 1
)

python "%~dp0server.py"
pause
