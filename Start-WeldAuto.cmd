@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
 .venv\Scripts\python.exe open_workspace.py --existing
 if not errorlevel 1 exit /b 0
)
if not exist ".venv\Scripts\python.exe" python -m venv .venv
if errorlevel 1 goto fail
if not exist ".venv\installed" (
 .venv\Scripts\python.exe -m pip install -r backend\requirements.txt || goto fail
 echo ready>.venv\installed
)
pushd frontend
if not exist node_modules call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto fail
call npm.cmd run build || goto fail
popd
cd backend
..\.venv\Scripts\python.exe -m alembic upgrade head || goto fail
echo Open http://127.0.0.1:8080 and leave this window open.
..\.venv\Scripts\python.exe ..\open_workspace.py
if errorlevel 1 goto fail
exit /b
:fail
echo Startup failed. See messages above.
pause
exit /b 1

