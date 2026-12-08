@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\express (
  echo Dependencies are missing. Run setup-windows.bat first.
  pause
  exit /b 1
)
if not exist .env (
  echo .env is missing. Run setup-windows.bat first.
  pause
  exit /b 1
)
npm start
pause
