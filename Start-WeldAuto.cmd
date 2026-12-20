@echo off
setlocal
title WeldAuto - Local workspace
echo Starting WeldAuto...
echo Workspace: http://127.0.0.1:8080/
pushd "%~dp0" || goto fail

if exist ".venv\Scripts\python.exe" goto checkserver
echo Creating Python environment...
python -m venv .venv || goto fail
goto dependencies

:checkserver
.venv\Scripts\python.exe open_workspace.py --existing
if errorlevel 2 goto fail
if errorlevel 1 goto dependencies
echo WeldAuto is already running. You can close this window.
pause
exit /b 0

:dependencies
if exist ".venv\installed" goto frontend
echo Installing Python dependencies...
.venv\Scripts\python.exe -m pip install -r backend\requirements.txt || goto fail
echo ready>.venv\installed

:frontend
echo Preparing the interface...
pushd frontend || goto fail
if exist "node_modules\.bin\vite.cmd" goto build
call npm.cmd ci --no-audit --no-fund || goto fail
:build
call npm.cmd run build || goto fail
popd
cd backend || goto fail
echo Checking the local database...
..\.venv\Scripts\python.exe -m alembic upgrade head || goto fail
echo Keep this window open while using WeldAuto. Press Ctrl+C to stop.
..\.venv\Scripts\python.exe ..\open_workspace.py || goto fail
exit /b 0

:fail
echo.
echo WeldAuto could not start. Check the error above.
pause
exit /b 1
